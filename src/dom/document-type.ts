import { DOM_ATTRIBUTE_NODE, DOM_ELEMENT_NODE } from '../constants';
import { htmlEntityDecode } from './html-entity-decoder';
import { XNode } from './xnode';

/**
 * The document type declaration (`<!DOCTYPE ...>`) of a document.
 *
 * It is not a node of the tree: the XPath data model has no such node. Only the
 * internal subset is read. External subsets are never fetched.
 */
export interface XDocumentType {
    /** The name of the document element, as declared. */
    name: string;
    publicId: string;
    systemId: string;
    /** What is written between `[` and `]`. */
    internalSubset: string;
    /** The name of the attribute of type ID of each element, by element name. */
    idAttributes: Map<string, string>;
    /** The names of the attributes of type IDREF or IDREFS of each element, by element name. */
    idrefAttributes: Map<string, Set<string>>;
    /** The system identifier of each unparsed entity, by entity name. */
    unparsedEntities: Map<string, string>;
    /** The replacement text of each internal entity, by entity name. */
    entities: Map<string, string>;
    /** The default attribute values of each element, by element name and attribute name. */
    attributeDefaults: Map<string, Map<string, string>>;
}

const LITERAL = `"[^"]*"|'[^']*'`;
const DECLARATION = new RegExp(
    `<!--[\\s\\S]*?-->|<\\?[\\s\\S]*?\\?>|<!(ATTLIST|ENTITY|ELEMENT|NOTATION)\\s+((?:${LITERAL}|[^"'>])*)>`,
    'g'
);
const EXTERNAL_ID = new RegExp(`^(?:SYSTEM|PUBLIC\\s*(${LITERAL}))\\s*(${LITERAL})?`);
const UNPARSED_ENTITY = new RegExp(
    `^([^\\s%]+)\\s+(?:SYSTEM|PUBLIC\\s+(?:${LITERAL}))\\s+(${LITERAL})\\s+NDATA\\s+\\S+\\s*$`
);
const INTERNAL_ENTITY = new RegExp(`^([^\\s%]+)\\s+(${LITERAL})\\s*$`);
const ATTRIBUTE_DEFINITION = new RegExp(
    `([^\\s"'()]+)\\s+((?:NOTATION\\s*)?\\([^)]*\\)|[A-Z]+)\\s*(?:#REQUIRED|#IMPLIED|(?:#FIXED\\s+)?(${LITERAL}))`,
    'g'
);

/** These always have the same meaning, even if they are declared (XML 1.0 section 4.6). */
const PREDEFINED_ENTITIES = ['amp', 'apos', 'gt', 'lt', 'quot'];

/** The parts of a document where references are not recognized, tags, and references. */
const MARKUP_OR_REFERENCE =
    /<!--[\s\S]*?-->|<!\[CDATA\[[\s\S]*?]]>|<\?[\s\S]*?\?>|<(?:"[^"]*"|'[^']*'|[^"'<>])*>|&([^\s&;#<>"']+);/g;
const REFERENCE = /&([^\s&;#<>"']+);/g;

/**
 * The size a document may reach by expanding its entities. A small document can declare
 * entities that use each other to become too large for the memory ("billion laughs").
 */
const MAXIMUM_EXPANDED_LENGTH = 10000000;

function unquote(literal: string | undefined): string {
    return literal ? literal.slice(1, -1) : '';
}

/**
 * Finds the `>` that ends a document type declaration. The internal subset has
 * its own declarations, literals and comments, which may contain `>` and `]`.
 * @param text The document.
 * @param start The position right after `<!DOCTYPE`.
 * @returns The position of the `>`, or -1 if the declaration is not closed.
 */
export function findDocumentTypeEnd(text: string, start: number): number {
    let inSubset = false;
    for (let i = start; i < text.length; i++) {
        const char = text.charAt(i);
        let closing = '';
        if (char === '"' || char === "'") {
            closing = char;
        } else if (inSubset && text.startsWith('<!--', i)) {
            closing = '-->';
            i += 3;
        } else if (inSubset && text.startsWith('<?', i)) {
            closing = '?>';
            i += 1;
        }

        if (closing) {
            const end = text.indexOf(closing, i + 1);
            if (end < 0) {
                return -1;
            }
            i = end + closing.length - 1;
        } else if (char === '[') {
            inSubset = true;
        } else if (char === ']') {
            inSubset = false;
        } else if (char === '>' && !inSubset) {
            return i;
        }
    }
    return -1;
}

/**
 * Creates a document type, reading the declarations of its internal subset.
 */
export function createDocumentType(
    name: string,
    publicId: string = '',
    systemId: string = '',
    internalSubset: string = ''
): XDocumentType {
    const idAttributes = new Map<string, string>();
    const idrefAttributes = new Map<string, Set<string>>();
    const unparsedEntities = new Map<string, string>();
    const entities = new Map<string, string>();
    const attributeDeclarations = new Map<string, Map<string, { type: string; value?: string }>>();

    for (const [, keyword, content] of matchAll(DECLARATION, internalSubset)) {
        if (keyword === 'ATTLIST') {
            const elementName = /^\S+/.exec(content)?.[0] ?? '';
            if (!attributeDeclarations.has(elementName)) {
                attributeDeclarations.set(elementName, new Map());
            }
            const declarations = attributeDeclarations.get(elementName)!;
            for (const [, attributeName, type, value] of matchAll(ATTRIBUTE_DEFINITION, content.slice(elementName.length))) {
                // When something is declared twice, the first declaration is binding.
                if (type === 'ID' && !idAttributes.has(elementName)) {
                    idAttributes.set(elementName, attributeName);
                }
                if (!declarations.has(attributeName)) {
                    declarations.set(attributeName, { type, value });
                    if (type === 'IDREF' || type === 'IDREFS') {
                        idrefAttributes.set(elementName, (idrefAttributes.get(elementName) ?? new Set()).add(attributeName));
                    }
                }
            }
        } else if (keyword === 'ENTITY') {
            const unparsedEntity = UNPARSED_ENTITY.exec(content);
            const entity = unparsedEntity ?? INTERNAL_ENTITY.exec(content);
            if (entity && !unparsedEntities.has(entity[1]) && !entities.has(entity[1])) {
                if (unparsedEntity) {
                    unparsedEntities.set(entity[1], unquote(entity[2]));
                } else if (!PREDEFINED_ENTITIES.includes(entity[1])) {
                    // Character references are replaced in the declaration, and entity
                    // references only where the entity is used (XML 1.0 section 4.5).
                    entities.set(entity[1], unquote(entity[2]).replace(/&#\w+;/g, htmlEntityDecode));
                }
            }
        }
    }

    const attributeDefaults = new Map<string, Map<string, string>>();
    attributeDeclarations.forEach((declarations, elementName) => {
        const defaults = new Map<string, string>();
        declarations.forEach(({ type, value }, attributeName) => {
            if (value !== undefined) {
                const text = htmlEntityDecode(expandReferences(unquote(value), entities, true));
                defaults.set(attributeName, type === 'CDATA' ? text : text.trim().replace(/\s+/g, ' '));
            }
        });
        if (defaults.size > 0) {
            attributeDefaults.set(elementName, defaults);
        }
    });

    return {
        name,
        publicId,
        systemId,
        internalSubset,
        idAttributes,
        idrefAttributes,
        unparsedEntities,
        entities,
        attributeDefaults
    };
}

/**
 * Replaces the references to the entities that a document type declares. The replacement
 * text may have elements, so this is done before parsing. References to other entities,
 * and character references, are kept.
 * @param text The document, after its document type declaration.
 * @param entities The replacement text of the entities.
 * @returns The text to parse.
 */
export function expandEntities(text: string, entities: Map<string, string>): string {
    return entities.size > 0 ? expandReferences(text, entities, false) : text;
}

function expandReferences(source: string, entities: Map<string, string>, isAttribute: boolean): string {
    const expanded = { content: new Map<string, string>(), attribute: new Map<string, string>() };
    const open: string[] = [];

    const expandEntity = (reference: string, name: string, inAttribute: boolean): string => {
        const replacement = entities.get(name);
        if (replacement === undefined) {
            return reference;
        }

        const cache = inAttribute ? expanded.attribute : expanded.content;
        if (!cache.has(name)) {
            if (open.includes(name)) {
                throw new Error(`The entity "${name}" contains a reference to itself.`);
            }
            open.push(name);
            // In an attribute value, the quotes of the replacement text don't end the value.
            const text = inAttribute
                ? replacement.replace(/"/g, '&quot;').replace(/'/g, '&apos;').replace(/</g, '&lt;')
                : replacement;
            cache.set(name, expand(text, inAttribute));
            open.pop();
        }
        return cache.get(name)!;
    };

    const expand = (text: string, inAttribute: boolean): string => {
        let length = text.length;
        const add = (reference: string, name: string, attribute: boolean): string => {
            const result = expandEntity(reference, name, attribute);
            length += result.length;
            if (length > MAXIMUM_EXPANDED_LENGTH && result !== reference) {
                throw new Error(
                    `The entities of the document expand to more than ${MAXIMUM_EXPANDED_LENGTH} characters.`
                );
            }
            return result;
        };
        const addToAttribute = (reference: string, name: string) => add(reference, name, true);

        if (inAttribute) {
            return text.replace(REFERENCE, addToAttribute);
        }
        return text.replace(MARKUP_OR_REFERENCE, (match: string, name?: string) => {
            if (name !== undefined) {
                return add(match, name, false);
            }
            return /^<[!?]/.test(match) ? match : match.replace(REFERENCE, addToAttribute);
        });
    };

    return expand(source, isAttribute);
}

/**
 * Parses a document type declaration.
 * @param declaration What is written between `<!DOCTYPE` and its final `>`.
 */
export function parseDocumentType(declaration: string): XDocumentType {
    let rest = declaration.trim();
    const name = /^[^\s[]*/.exec(rest)?.[0] ?? '';
    rest = rest.slice(name.length).trim();

    const externalId = EXTERNAL_ID.exec(rest);
    if (externalId) {
        rest = rest.slice(externalId[0].length).trim();
    }
    const internalSubset = rest.startsWith('[') ? rest.slice(1, rest.lastIndexOf(']')) : '';

    return createDocumentType(name, unquote(externalId?.[1]), unquote(externalId?.[2]), internalSubset);
}

function matchAll(regex: RegExp, text: string): RegExpExecArray[] {
    const matches: RegExpExecArray[] = [];
    regex.lastIndex = 0;
    let match: RegExpExecArray | null;
    while ((match = regex.exec(text))) {
        matches.push(match);
    }
    return matches;
}

/**
 * Finds the elements of a tree that have a unique ID, for the `id()` function.
 *
 * An attribute is an ID if the internal DTD subset declares it so, or if its name is
 * `xml:id`. The DTDs of HTML and XHTML, which are not fetched, declare `id` as an ID.
 * @param root The root of the tree: a document, or a result tree fragment.
 * @returns The elements, by ID. If an ID is repeated, the first element has it.
 */
export function indexElementsById(root: XNode): Map<string, XNode> {
    const doctype = (root as { doctype?: XDocumentType | null }).doctype;
    const isHtml = doctype?.name.toLowerCase() === 'html';
    const index = new Map<string, XNode>();

    const pending: XNode[] = [root];
    while (pending.length > 0) {
        const node = pending.pop()!;
        const declaredName = doctype?.idAttributes.get(node.nodeName) ?? (isHtml ? 'id' : undefined);
        for (let i = node.childNodes.length - 1; i >= 0; i--) {
            const child = node.childNodes[i];
            if (child.nodeType === DOM_ELEMENT_NODE) {
                pending.push(child);
            } else if (
                child.nodeType === DOM_ATTRIBUTE_NODE &&
                (child.nodeName === 'xml:id' || child.nodeName === declaredName)
            ) {
                const id = String(child.nodeValue).trim();
                if (!index.has(id)) {
                    index.set(id, node);
                }
            }
        }
    }

    return index;
}

/**
 * Finds the attributes that refer to IDs, for the `idref()` function. They are the ones that
 * the internal DTD subset declares as IDREF or IDREFS.
 * @param root The root of the tree.
 * @returns The attributes, by each ID they refer to.
 */
export function indexReferencesById(root: XNode): Map<string, XNode[]> {
    const doctype = (root as { doctype?: XDocumentType | null }).doctype;
    const index = new Map<string, XNode[]>();
    if (!doctype || doctype.idrefAttributes.size === 0) {
        return index;
    }

    const pending: XNode[] = [root];
    while (pending.length > 0) {
        const node = pending.pop()!;
        const names = doctype.idrefAttributes.get(node.nodeName);
        for (const child of node.childNodes) {
            if (child.nodeType === DOM_ELEMENT_NODE) {
                pending.push(child);
            } else if (child.nodeType === DOM_ATTRIBUTE_NODE && names?.has(child.nodeName)) {
                for (const id of String(child.nodeValue).split(/[\t\n\r ]+/)) {
                    if (!index.has(id)) {
                        index.set(id, []);
                    }
                    index.get(id)!.push(child);
                }
            }
        }
    }

    return index;
}
