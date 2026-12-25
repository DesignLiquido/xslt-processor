import { DOM_ATTRIBUTE_NODE, DOM_ELEMENT_NODE } from '../constants';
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
    /** The system identifier of each unparsed entity, by entity name. */
    unparsedEntities: Map<string, string>;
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
const ATTRIBUTE_DEFINITION = new RegExp(
    `([^\\s"'()]+)\\s+((?:NOTATION\\s*)?\\([^)]*\\)|[A-Z]+)\\s*(?:#REQUIRED|#IMPLIED|(?:#FIXED\\s+)?(?:${LITERAL}))`,
    'g'
);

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
    const unparsedEntities = new Map<string, string>();

    for (const [, keyword, content] of matchAll(DECLARATION, internalSubset)) {
        if (keyword === 'ATTLIST') {
            const elementName = /^\S+/.exec(content)?.[0] ?? '';
            for (const [, attributeName, type] of matchAll(ATTRIBUTE_DEFINITION, content.slice(elementName.length))) {
                // When something is declared twice, the first declaration is binding.
                if (type === 'ID' && !idAttributes.has(elementName)) {
                    idAttributes.set(elementName, attributeName);
                }
            }
        } else if (keyword === 'ENTITY') {
            const entity = UNPARSED_ENTITY.exec(content);
            if (entity && !unparsedEntities.has(entity[1])) {
                unparsedEntities.set(entity[1], unquote(entity[2]));
            }
        }
    }

    return { name, publicId, systemId, internalSubset, idAttributes, unparsedEntities };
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
