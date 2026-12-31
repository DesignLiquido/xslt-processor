import {
    DOM_ATTRIBUTE_NODE,
    DOM_CDATA_SECTION_NODE,
    DOM_DOCUMENT_NODE,
    DOM_ELEMENT_NODE,
    DOM_TEXT_NODE
} from '../constants';
import { XDocument } from '../dom/xdocument';
import { XNode } from '../dom/xnode';

/** A name test of `xsl:strip-space` or `xsl:preserve-space`. */
export interface WhitespaceRule {
    /** Whether whitespace is stripped (`xsl:strip-space`) or preserved (`xsl:preserve-space`). */
    strip: boolean;
    /** The namespace of the elements: empty for none, and null for any. */
    namespaceUri: string | null;
    /** The local name of the elements, or `*` for any. */
    localName: string;
    /** The position of the stylesheet module, from the lowest import precedence to the highest. */
    importPrecedence: number;
}

function isTextNode(node: XNode | null): boolean {
    return node?.nodeType === DOM_TEXT_NODE || node?.nodeType === DOM_CDATA_SECTION_NODE;
}

/**
 * Determines if a text node has only whitespace, as XML defines it: a no-break space, for
 * example, is not whitespace. A CDATA section and the text next to it are one text node
 * (XPath 1.0 section 5.7), so all of it is considered.
 * @param textNode The text node or CDATA section.
 */
export function isWhitespaceText(textNode: XNode): boolean {
    for (const direction of ['previousSibling', 'nextSibling'] as const) {
        for (let node = textNode; isTextNode(node); node = node[direction]) {
            if (!/^[ \t\r\n]*$/.test(node.nodeValue)) {
                return false;
            }
        }
    }
    return true;
}

/** The priority of a name test, as the one of a pattern: a name is before `*`. */
function getPriority(rule: WhitespaceRule): number {
    if (rule.localName === '*') {
        return rule.namespaceUri === null ? -0.5 : -0.25;
    }
    return rule.namespaceUri === null ? -0.25 : 0;
}

/**
 * Creates the function that strips the whitespace of source documents (XSLT 1.0 section 3.4).
 *
 * It doesn't change the document that it receives, since it may be used elsewhere. The
 * result is a copy, or the document itself if there is nothing to strip.
 * @param rules The rules, in the order of the stylesheet.
 * @returns The function, or undefined if the stylesheet doesn't strip whitespace. It always
 * gives the same result for the same document.
 */
export function createWhitespaceStripper(rules: WhitespaceRule[]): ((document: XNode) => XNode) | undefined {
    if (!rules.some((rule) => rule.strip)) {
        return undefined;
    }

    // The first rule that matches an element is the one that applies
    const orderedRules = rules
        .map((rule, index) => ({ rule, index }))
        .sort(
            (a, b) => b.rule.importPrecedence - a.rule.importPrecedence ||
                getPriority(b.rule) - getPriority(a.rule) ||
                b.index - a.index
        )
        .map(({ rule }) => rule);

    const decisions = new Map<string, boolean>();
    const isStripped = (element: XNode): boolean => {
        const localName = element.localName || element.nodeName;
        const namespaceUri = element.namespaceUri || '';
        const key = `${namespaceUri} ${localName}`;
        let strip = decisions.get(key);
        if (strip === undefined) {
            strip = orderedRules.find(
                (rule) => (rule.localName === '*' || rule.localName === localName) &&
                    (rule.namespaceUri === null || rule.namespaceUri === namespaceUri)
            )?.strip ?? false;
            decisions.set(key, strip);
        }
        return strip;
    };

    const results = new WeakMap<XNode, XNode>();
    return (document) => {
        let result = results.get(document);
        if (!result) {
            const stripped = new Set<XNode>();
            findStrippedNodes(document, isStripped, false, stripped);
            result = stripped.size > 0 ? copyWithout(document, stripped, null) : document;
            results.set(document, result);
        }
        return result;
    };
}

function findStrippedNodes(
    parent: XNode,
    isStripped: (element: XNode) => boolean,
    isPreserved: boolean,
    found: Set<XNode>
): void {
    let strip = false;
    if (parent.nodeType === DOM_ELEMENT_NODE) {
        // `xml:space` is before the rules of the stylesheet
        const space = parent.getAttributeValue('xml:space');
        isPreserved = space === 'preserve' || (isPreserved && space !== 'default');
        strip = !isPreserved && isStripped(parent);
    }

    for (const child of parent.childNodes) {
        if (child.nodeType === DOM_ELEMENT_NODE) {
            findStrippedNodes(child, isStripped, isPreserved, found);
        } else if (strip && isTextNode(child) && isWhitespaceText(child)) {
            found.add(child);
        }
    }
}

/** Copies a document. */
export function copyDocument(document: XDocument): XDocument {
    return copyWithout(document, new Set(), null) as XDocument;
}

/** Copies a node, with its descendants except the excluded ones. */
function copyWithout(node: XNode, excluded: Set<XNode>, owner: XNode | null): XNode {
    let copy: XNode;
    if (node.nodeType === DOM_DOCUMENT_NODE) {
        const { doctype, documentUri, contentType } = node as XDocument;
        copy = Object.assign(new XDocument(), { doctype, documentUri, contentType });
        owner = copy;
    } else {
        copy = new XNode(node.nodeType, node.nodeName, node.nodeValue, owner, node.namespaceUri);
        const { nodeValue, prefix, localName, siblingPosition, escape } = node;
        Object.assign(copy, { nodeValue, prefix, localName, siblingPosition, escape });
    }

    for (const child of node.childNodes) {
        if (!excluded.has(child)) {
            // The owner of an attribute is its element, as in the parser
            copy.appendChild(copyWithout(child, excluded, child.nodeType === DOM_ATTRIBUTE_NODE ? copy : owner));
        }
    }
    return copy;
}
