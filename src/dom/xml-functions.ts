
import {
    DOM_ATTRIBUTE_NODE,
    DOM_CDATA_SECTION_NODE,
    DOM_COMMENT_NODE,
    DOM_DOCUMENT_FRAGMENT_NODE,
    DOM_DOCUMENT_NODE,
    DOM_DOCUMENT_TYPE_NODE,
    DOM_ELEMENT_NODE,
    DOM_NAMESPACE_NODE,
    DOM_PROCESSING_INSTRUCTION_NODE,
    DOM_TEXT_NODE,
    HTML_VOID_ELEMENTS
} from '../constants';
import { domGetAttributeValue } from './functions';
import { XNode, isNamespaceDeclaration } from './xnode';
import { XDocument } from './xdocument';
import { XmlOutputOptions } from './xml-output-options';
import { getEncodingRepertoire } from './output-encoding';
import { XBrowserNode } from './xbrowser-node';

/**
 * Returns the text value of a node; for nodes without children this
 * is the nodeValue, for nodes with children this is the concatenation
 * of the value of all children. Browser-specific optimizations are used by
 * default; they can be disabled by passing "true" in as the second parameter.
 * @param node The Node (not exactly a `XNode` here).
 * @param disallowBrowserSpecificOptimization A boolean, to avoid browser optimization.
 * @returns The XML value as a string.
 */
export function xmlValue(node: XNode, disallowBrowserSpecificOptimization: boolean = false): string {
    if (!node) {
        return '';
    }

    let ret = '';
    switch (node.nodeType) {
        case DOM_DOCUMENT_TYPE_NODE:
            return `<!DOCTYPE ${node.nodeValue}>`;
        case DOM_TEXT_NODE:
        case DOM_CDATA_SECTION_NODE:
        case DOM_ATTRIBUTE_NODE:
        case DOM_COMMENT_NODE:
        case DOM_PROCESSING_INSTRUCTION_NODE:
        case DOM_NAMESPACE_NODE:
            return node.nodeValue;
        case DOM_ELEMENT_NODE:
        case DOM_DOCUMENT_NODE:
        case DOM_DOCUMENT_FRAGMENT_NODE:
            if (!disallowBrowserSpecificOptimization) {
                // Only returns something if node has either `innerText` or `textContent` (not an XNode).
                // IE, Safari, Opera, and friends (`innerText`)
                const browserNode = node as XBrowserNode;
                const innerText = browserNode.innerText;
                if (innerText !== undefined) {
                    return innerText;
                }
                // Firefox (`textContent`)
                const textContent = browserNode.textContent;
                if (textContent !== undefined) {
                    return textContent;
                }
            }

            // XPath 1.0 §5.2: the string-value is the text of descendant text nodes;
            // attributes, comments and processing instructions do not contribute.
            const textNodes = node.childNodes.filter(
                (n: XNode) => n.nodeType !== DOM_ATTRIBUTE_NODE
                    && n.nodeType !== DOM_COMMENT_NODE
                    && n.nodeType !== DOM_PROCESSING_INSTRUCTION_NODE
            );
            for (let i = 0; i < textNodes.length; ++i) {
                ret += xmlValue(textNodes[i]);
            }

            return ret;
    }
}

/**
 * The older version to obtain a XML value from a node.
 * For now, this form is only used to get text from attribute nodes,
 * and it should be removed in future versions.
 * @param node The attribute node.
 * @param disallowBrowserSpecificOptimization A boolean, to avoid browser optimization.
 * @returns The XML value as a string.
 */
export function xmlValueLegacyBehavior(node: XNode, disallowBrowserSpecificOptimization: boolean = false) {
    if (!node) {
        return '';
    }

    let returnedXmlString = '';
    switch (node.nodeType) {
        case DOM_ATTRIBUTE_NODE:
        case DOM_TEXT_NODE:
            returnedXmlString += node.nodeValue;
            break;
        case DOM_CDATA_SECTION_NODE:
            returnedXmlString += node.nodeValue;
            break;
        case DOM_DOCUMENT_NODE:
        case DOM_DOCUMENT_FRAGMENT_NODE:
        case DOM_ELEMENT_NODE:
            if (!disallowBrowserSpecificOptimization) {
                // IE, Safari, Opera, and friends
                const browserNode = node as XBrowserNode;
                const innerText = browserNode.innerText;
                if (innerText !== undefined) {
                    return innerText;
                }
                // Firefox
                const textContent = browserNode.textContent;
                if (textContent !== undefined) {
                    return textContent;
                }
            }

            const len = node.childNodes.length;
            for (let i = 0; i < len; ++i) {
                returnedXmlString += xmlValue(node.childNodes[i]);
            }

            break;
    }

    return returnedXmlString;
}

/**
 * Returns the representation of a node as XML text.
 * In general it is not used by XSLT, that uses `xmlTransformedText` instead.
 * @param {XNode} node The starting node.
 * @param {XmlOutputOptions} options XML output options.
 * @returns The XML string.
 * @see xmlTransformedText
 */
export function xmlText(
    node: XNode,
    options: XmlOutputOptions = {
        cData: true,
        escape: true,
        selfClosingTags: true,
        outputMethod: 'xml'
    }
) {
    const buffer: string[] = [];
    xmlTextRecursive(node, buffer, options);
    return buffer.join('');
}

/**
 * The recursive logic to transform a node in XML text.
 * It can be considered legacy, since it does not work with transformed nodes, and
 * probably will be removed in the future.
 * @param {XNode} node The node.
 * @param {string[]} buffer The buffer, that will represent the transformed XML text.
 * @param {XmlOutputOptions} options XML output options.
 */
function xmlTextRecursive(node: XNode, buffer: string[], options: XmlOutputOptions) {
    if (node.nodeType == DOM_TEXT_NODE) {
        buffer.push(xmlEscapeText(node.nodeValue));
    } else if (node.nodeType == DOM_CDATA_SECTION_NODE) {
        if (options.cData) {
            buffer.push(node.nodeValue);
        } else {
            buffer.push(`<![CDATA[${node.nodeValue}]]>`);
        }
    } else if (node.nodeType == DOM_COMMENT_NODE) {
        buffer.push(`<!--${node.nodeValue}-->`);
    } else if (node.nodeType == DOM_ELEMENT_NODE) {
        buffer.push(`<${xmlFullNodeName(node)}`);

        for (let i = 0; i < node.childNodes.length; ++i) {
            const childNode = node.childNodes[i];
            if (!childNode || childNode.nodeType !== DOM_ATTRIBUTE_NODE) {
                continue;
            }

            if (childNode.nodeName && childNode.nodeValue) {
                buffer.push(` ${xmlFullNodeName(childNode)}="${xmlEscapeAttr(childNode.nodeValue)}"`);
            }
        }

        if (node.childNodes.length === 0) {
            if (
                options.selfClosingTags ||
                (options.outputMethod === 'html' && ['hr', 'link'].includes(node.nodeName))
            ) {
                buffer.push('/>');
            } else {
                buffer.push(`></${xmlFullNodeName(node)}>`);
            }
        } else {
            buffer.push('>');
            for (let i = 0; i < node.childNodes.length; ++i) {
                xmlTextRecursive(node.childNodes[i], buffer, options);
            }
            buffer.push(`</${xmlFullNodeName(node)}>`);
        }
    } else if (node.nodeType == DOM_DOCUMENT_NODE || node.nodeType == DOM_DOCUMENT_FRAGMENT_NODE) {
        for (let i = 0; i < node.childNodes.length; ++i) {
            xmlTextRecursive(node.childNodes[i], buffer, options);
        }
    }
}

/**
 * Returns the representation of a node as XML text.
 * @param {XNode} node The starting node.
 * @param {XmlOutputOptions} options XML output options.
 * @returns The XML string.
 */
export function xmlTransformedText(
    node: XNode,
    options: XmlOutputOptions = {
        cData: true,
        escape: true,
        selfClosingTags: true,
        outputMethod: 'xml'
    }
) {
    const buffer: string[] = [];
    const isXml = options.outputMethod === 'xml' || options.outputMethod === 'xhtml';
    if (isXml && (options.omitXmlDeclaration === false || (options.standalone && !options.omitXmlDeclaration))) {
        const version = options.outputVersion === '1.1' ? '1.1' : '1.0';
        const standalone = options.standalone ? ` standalone="${options.standalone}"` : '';
        buffer.push(`<?xml version="${version}" encoding="${options.encoding || 'UTF-8'}"${standalone}?>\n`);
    }
    xmlTransformedTextRecursive(node, buffer, options, 0);
    return buffer.join('');
}

/**
 * Returns the document type declaration asked for by `doctype-system` and `doctype-public`.
 * @param root The document element.
 * @param options XML output options.
 * @returns The declaration, or an empty string if there is none.
 */
function xmlDocumentType(root: XNode, options: XmlOutputOptions): string {
    const { outputMethod, doctypePublic, doctypeSystem } = options;
    const isHtml = outputMethod === 'html';
    // XML requires a system identifier. HTML does not.
    if (outputMethod === 'text' || !(doctypeSystem || (isHtml && doctypePublic))) {
        return '';
    }

    const literal = (value: string) => (value.includes('"') ? `'${value}'` : `"${value}"`);
    let externalId = doctypePublic ? `PUBLIC ${literal(doctypePublic)}` : 'SYSTEM';
    if (doctypeSystem) {
        externalId += ` ${literal(doctypeSystem)}`;
    }
    return `<!DOCTYPE ${isHtml ? 'html' : xmlFullNodeName(root)} ${externalId}>\n`;
}

/**
 * Creates the `meta` element that declares the encoding in the `html` output method
 * (XSLT 1.0 section 16.2), if one was asked for and the `head` doesn't have one.
 * @param head An element of the output.
 * @param childNodes Its child nodes.
 * @param options XML output options.
 * @returns The element, or `null` if it is not needed.
 */
function xmlCreateContentTypeMeta(head: XNode, childNodes: XNode[], options: XmlOutputOptions): XNode | null {
    if (
        options.outputMethod !== 'html' ||
        !options.encoding ||
        options.includeContentType === false ||
        head.nodeName.toLowerCase() !== 'head'
    ) {
        return null;
    }

    const isDeclared = childNodes.some(
        (child) => child.nodeType === DOM_ELEMENT_NODE &&
            child.nodeName.toLowerCase() === 'meta' &&
            child.childNodes.some(
                (attribute) => attribute.nodeType === DOM_ATTRIBUTE_NODE && (
                    attribute.nodeName.toLowerCase() === 'charset' ||
                    (attribute.nodeName.toLowerCase() === 'http-equiv' &&
                        String(attribute.nodeValue).toLowerCase() === 'content-type')
                )
            )
    );
    if (isDeclared) {
        return null;
    }

    const meta = new XNode(DOM_ELEMENT_NODE, 'meta', null, head.ownerDocument);
    if (options.outputVersion?.startsWith('5')) {
        meta.setAttribute('charset', options.encoding);
    } else {
        meta.setAttribute('http-equiv', 'Content-Type');
        meta.setAttribute('content', `${options.mediaType || 'text/html'}; charset=${options.encoding}`);
    }
    return meta;
}

/**
 * Whether the text of an element has to be written in CDATA sections.
 * @param element An element of the output.
 * @param options XML output options.
 */
function xmlIsCdataSectionElement(element: XNode, options: XmlOutputOptions): boolean {
    if (!options.cdataSectionElements || options.outputMethod === 'html') {
        return false;
    }

    const candidates = options.cdataSectionElements.filter((name) => name.localName === element.localName);
    if (candidates.length === 0) {
        return false;
    }
    // Programs can create elements without `namespaceUri`, but with declarations.
    const namespaceNode = element.getNamespaceNodes().find((n) => n.nodeName === (element.prefix || ''));
    return candidates.some((name) => name.namespaceUri === (namespaceNode?.nodeValue ?? ''));
}

/**
 * Writes the characters that the output encoding doesn't have as character references.
 * @param text The text, already escaped.
 * @param options XML output options.
 * @param wrap Applied to each reference.
 */
function xmlEscapeUnencodable(
    text: string,
    options: XmlOutputOptions,
    wrap: (reference: string) => string = (reference) => reference
): string {
    const repertoire = options.encoding ? getEncodingRepertoire(options.encoding) : null;
    if (!repertoire) {
        return text;
    }
    const encode = (character: string): string => {
        if (repertoire.has(character)) {
            return character;
        }
        return wrap(`&#${character.codePointAt(0)};`);
    };
    return text.replace(/[\uD800-\uDBFF][\uDC00-\uDFFF]|[\u0080-\uFFFF]/g, encode);
}

/**
 * Replaces the characters that are in the character map, and writes the rest of the text.
 * @param text The text.
 * @param options XML output options.
 * @param write Writes the parts of the text that are not replaced, such as by escaping them.
 */
function xmlMapCharacters(
    text: string,
    options: XmlOutputOptions,
    write: (part: string) => string = (part) => part
): string {
    const { characterMap } = options;
    if (!characterMap?.size) {
        return write(text);
    }

    let result = '';
    let pending = '';
    for (const character of Array.from(`${text}`)) {
        const replacement = characterMap.get(character);
        if (replacement === undefined) {
            pending += character;
        } else {
            result += write(pending) + replacement;
            pending = '';
        }
    }
    return result + write(pending);
}

/**
 * Whether an element of the output is written by the rules of HTML. In the `html` output
 * method, elements in a namespace, such as those of SVG, are written as XML (XSLT 1.0
 * section 16.2). XHTML elements are not, since HTML 5 has them in that namespace.
 * @param element An element of the output.
 * @param options XML output options.
 */
function xmlIsHtmlElement(element: XNode, options: XmlOutputOptions): boolean {
    if (options.outputMethod !== 'html' || element.prefix) {
        return false;
    }
    const namespaceUri = element.getNamespaceNodes().find((n) => n.nodeName === '')?.nodeValue;
    return !namespaceUri || namespaceUri === 'http://www.w3.org/1999/xhtml';
}

/**
 * Two spaces, used as the indentation unit per depth level when
 * `options.indent` is enabled.
 */
const INDENT_UNIT = '  ';

/**
 * Whether indentation should be considered at all for the given output method.
 * Only `xml`, `xhtml` and `html` are eligible; `text` and `name` outputs are
 * never indented (and `json`/`adaptive` never reach this serializer at all).
 * @param options XML output options.
 */
function xmlIsIndentEligibleOutputMethod(options: XmlOutputOptions): boolean {
    return options.outputMethod === 'xml' || options.outputMethod === 'xhtml' || options.outputMethod === 'html';
}

/**
 * Whether a text value only contains XML whitespace (#x9, #xA, #xD and #x20).
 * `String.prototype.trim()` can't be used for this: it also strips characters XML treats as
 * content, such as the non-breaking space (U+00A0).
 */
function isXmlWhitespaceOnly(text: string): boolean {
    return !/[^\t\n\r ]/.test(text);
}

function isTextOrCdata(node: XNode): boolean {
    return node.nodeType === DOM_TEXT_NODE || node.nodeType === DOM_CDATA_SECTION_NODE;
}

/**
 * Whether a node is an empty text node, or a whitespace-only text node that
 * wasn't created by `xsl:text`. Such a node may be left out where the output is
 * indented, and everywhere when `stripWhitespaceOutput` is set.
 * @param node The node to check.
 */
function xmlIsIgnorableWhitespace(node: XNode): boolean {
    if (node.nodeType !== DOM_TEXT_NODE) {
        return false;
    }
    return !node.nodeValue || (node.fromXslText !== true && isXmlWhitespaceOnly(node.nodeValue));
}

/**
 * Decides whether a node's direct (non-attribute) children should be
 * pretty-printed. Indentation is only safe when every child that actually
 * produces output is an element, comment or processing instruction; any
 * text/CDATA content that will be serialized is considered "mixed content"
 * and is left untouched to avoid altering the value. Ignorable whitespace-only
 * text nodes (which are dropped during serialization anyway) don't disqualify
 * indentation.
 * @param childNodes The non-attribute child nodes of an element.
 */
function xmlShouldIndentChildren(childNodes: XNode[]): boolean {
    const significantChildren = childNodes.filter((child) => !xmlIsIgnorableWhitespace(child));
    if (significantChildren.length === 0) {
        return false;
    }
    return significantChildren.every(
        (child) => child.nodeType === DOM_ELEMENT_NODE ||
            child.nodeType === DOM_COMMENT_NODE ||
            child.nodeType === DOM_PROCESSING_INSTRUCTION_NODE
    );
}

/**
 * The recursive logic to transform a node in XML text.
 * @param {XNode} node The node.
 * @param {string[]} buffer The buffer, that will represent the transformed XML text.
 * @param {XmlOutputOptions} options XML output options.
 * @param {number} depth Current nesting depth, used to compute indentation.
 */
function xmlTransformedTextRecursive(node: XNode, buffer: string[], options: XmlOutputOptions, depth: number = 0) {
    if (node.visited) return;
    const nodeType = node.nodeType
    const nodeValue = node.nodeValue;
    if (nodeType === DOM_TEXT_NODE) {
        // Whitespace-only text is written, as the standard requires, unless the
        // `stripWhitespaceOutput` option asks for the behaviour before version 6.
        if (node.nodeValue && !(options.stripWhitespaceOutput && xmlIsIgnorableWhitespace(node))) {
            // The text output method writes characters as they are, without escaping.
            const isText = options.outputMethod === 'text';
            const write = options.escape && !isText
                ? (text: string) => xmlEscapeUnencodable(xmlEscapeText(text), options)
                : undefined;
            // With `disable-output-escaping`, characters are not replaced either.
            buffer.push(node.escape || isText ? xmlMapCharacters(node.nodeValue, options, write) : node.nodeValue);
        }
    } else if (nodeType === DOM_CDATA_SECTION_NODE) {
        if (options.outputMethod === 'text') {
            // For text output, extract the raw content without CDATA markers
            buffer.push(xmlMapCharacters(nodeValue, options));
        } else if (options.cData) {
            buffer.push(xmlMapCharacters(nodeValue, options, (text) => xmlEscapeUnencodable(xmlEscapeText(text), options)));
        } else {
            buffer.push(`<![CDATA[${nodeValue}]]>`);
        }
    } else if (nodeType == DOM_COMMENT_NODE) {
        if (options.outputMethod !== 'text') {
            buffer.push(`<!--${nodeValue}-->`);
        }
    } else if (nodeType === DOM_PROCESSING_INSTRUCTION_NODE) {
        if (options.outputMethod !== 'text') {
            // Processing instruction: <?target data?>
            if (nodeValue && nodeValue.trim()) {
                buffer.push(`<?${node.nodeName} ${nodeValue}?>`);
            } else {
                buffer.push(`<?${node.nodeName}?>`);
            }
        }
    } else if (nodeType == DOM_ELEMENT_NODE) {
        if (options.outputMethod === 'text') {
            // For text output, only extract text content from elements
            xmlElementLogicTextOnly(node, buffer, options, depth);
        } else {
            // If node didn't have a transformed name, but its children
            // had transformations, children should be present at output.
            // This is called here "muted logic".
            if (node.nodeName !== null && node.nodeName !== undefined) {
                xmlElementLogicTrivial(node, buffer, options, depth);
            } else {
                xmlElementLogicMuted(node, buffer, options, depth);
            }
        }
    } else if (nodeType === DOM_DOCUMENT_NODE || nodeType === DOM_DOCUMENT_FRAGMENT_NODE) {
        let childNodes = node.firstChild ? [] : node.childNodes;
        if (node.firstChild) {
            let child = node.firstChild;
            while (child) {
                childNodes.push(child);
                child = child.nextSibling;
            }
        }
        childNodes.sort((a, b) => a.siblingPosition - b.siblingPosition);

        // The document type declaration goes right before the document element.
        const documentElement = nodeType === DOM_DOCUMENT_NODE
            ? childNodes.find((child) => child.nodeType === DOM_ELEMENT_NODE)
            : undefined;
        for (let i = 0; i < childNodes.length; ++i) {
            if (childNodes[i] === documentElement) {
                buffer.push(xmlDocumentType(documentElement, options));
            }
            xmlTransformedTextRecursive(childNodes[i], buffer, options, depth);
        }
    }

    node.visited = true;
}

/**
 * XML element output, trivial logic.
 * @param node The XML node.
 * @param buffer The XML buffer.
 * @param options XML output options.
 * @param depth Current nesting depth, used to compute indentation.
 */
function xmlElementLogicTrivial(node: XNode, buffer: string[], options: XmlOutputOptions, depth: number = 0) {
    buffer.push(`<${xmlFullNodeName(node)}`);

    let attributes: XNode[] = [];
    if (node.firstChild) {
        let child = node.firstChild;
        while (child) {
            if (child.nodeType === DOM_ATTRIBUTE_NODE) {
                attributes.push(child);
            }
            child = child.nextSibling;
        }
    }
    if (attributes.length === 0) {
        attributes = node.childNodes.filter((n) => n.nodeType === DOM_ATTRIBUTE_NODE);
    }

    const isHtmlElement = xmlIsHtmlElement(node, options);
    for (let i = 0; i < attributes.length; ++i) {
        const attribute = attributes[i];
        if (!attribute) {
            continue;
        }

        // In HTML output mode, skip only XHTML namespace declarations (redundant in HTML)
        if (options.outputMethod === 'html' &&
            attribute.nodeName === 'xmlns' &&
            attribute.nodeValue === 'http://www.w3.org/1999/xhtml') {
            continue;
        }

        if (attribute.nodeName && attribute.nodeValue !== null && attribute.nodeValue !== undefined) {
            const write = (text: string) => xmlEscapeUnencodable(xmlEscapeAttr(text, isHtmlElement), options);
            const value = isNamespaceDeclaration(attribute)
                ? write(attribute.nodeValue)
                : xmlMapCharacters(attribute.nodeValue, options, write);
            buffer.push(` ${xmlFullNodeName(attribute)}="${value}"`);
        }
    }

    let childNodes: XNode[] = [];
    if (node.firstChild) {
        let child = node.firstChild;
        while (child) {
            if (child.nodeType !== DOM_ATTRIBUTE_NODE) {
                childNodes.push(child);
            }
            child = child.nextSibling;
        }
    }
    if (childNodes.length === 0) {
        childNodes = node.childNodes.filter((n) => n.nodeType !== DOM_ATTRIBUTE_NODE);
    }

    childNodes = childNodes.sort((a, b) => a.siblingPosition - b.siblingPosition);
    const contentTypeMeta = xmlCreateContentTypeMeta(node, childNodes, options);
    if (contentTypeMeta) {
        childNodes = [contentTypeMeta, ...childNodes];
    }
    // HTML doesn't recognize references in these elements, so their text is not escaped.
    const isRawText = options.outputMethod === 'html' && ['script', 'style'].includes(node.nodeName.toLowerCase());
    const isCdataSection = xmlIsCdataSectionElement(node, options);
    if (childNodes.every((child) => child.nodeType === DOM_TEXT_NODE && !child.nodeValue)) {
        if (isHtmlElement && HTML_VOID_ELEMENTS.includes(node.nodeName.toLowerCase())) {
            buffer.push('>');
        } else if (options.selfClosingTags && childNodes.length === 0 && !isHtmlElement) {
            buffer.push('/>');
        } else {
            buffer.push(`></${xmlFullNodeName(node)}>`);
        }
    } else {
        buffer.push('>');
        const indentChildren =
            options.indent === true &&
            xmlIsIndentEligibleOutputMethod(options) &&
            xmlShouldIndentChildren(childNodes);
        for (let i = 0; i < childNodes.length; ++i) {
            const child = childNodes[i];
            if (indentChildren) {
                // The indentation replaces whitespace-only text between the children,
                // so that text is dropped rather than leaving blank lines.
                if (xmlIsIgnorableWhitespace(child)) {
                    continue;
                }
                buffer.push('\n' + INDENT_UNIT.repeat(depth + 1));
            }
            if ((isRawText || isCdataSection) && isTextOrCdata(child)) {
                // Adjacent text nodes make only one section.
                let text = child.nodeValue;
                while (i + 1 < childNodes.length && isTextOrCdata(childNodes[i + 1])) {
                    text += childNodes[++i].nodeValue;
                }
                if (isRawText) {
                    buffer.push(xmlMapCharacters(text, options));
                } else if (text) {
                    // `]]>` can't be inside a section: it is split between two.
                    // Neither can references.
                    const content = xmlEscapeUnencodable(
                        text.replace(/]]>/g, ']]]]><![CDATA[>'),
                        options,
                        (reference) => `]]>${reference}<![CDATA[`
                    );
                    buffer.push(`<![CDATA[${content}]]>`.replace(/<!\[CDATA\[]]>/g, ''));
                }
                continue;
            }
            xmlTransformedTextRecursive(child, buffer, options, depth + 1);
        }
        if (indentChildren) {
            buffer.push('\n' + INDENT_UNIT.repeat(depth));
        }
        buffer.push(`</${xmlFullNodeName(node)}>`);
    }
}

/**
 * XML element output, muted logic.
 * In other words, this element should not be printed, but its
 * children can be printed if they have transformed values.
 * @param node The XML node.
 * @param buffer The XML buffer.
 * @param options XML output options.
 * @param depth Current nesting depth, used to compute indentation.
 */
function xmlElementLogicMuted(node: XNode, buffer: any[], options: XmlOutputOptions, depth: number = 0) {
    let childNodes: XNode[] = [];
    if (node.firstChild) {
        let child = node.firstChild;
        while (child) {
            childNodes.push(child);
            child = child.nextSibling;
        }
    } else {
        childNodes = node.childNodes;
    }
    childNodes = childNodes.sort((a, b) => a.siblingPosition - b.siblingPosition);
    for (let i = 0; i < childNodes.length; ++i) {
        xmlTransformedTextRecursive(childNodes[i], buffer, options, depth);
    }
}

/**
 * XML element output for text mode - extracts only text content without tags.
 * @param node The XML node.
 * @param buffer The output buffer.
 * @param options XML output options.
 * @param depth Current nesting depth (unused in text mode, kept for signature symmetry).
 */
function xmlElementLogicTextOnly(node: XNode, buffer: string[], options: XmlOutputOptions, depth: number = 0) {
    let childNodes: XNode[] = [];
    if (node.firstChild) {
        let child = node.firstChild;
        while (child) {
            childNodes.push(child);
            child = child.nextSibling;
        }
    } else {
        childNodes = node.childNodes;
    }
    childNodes = childNodes.sort((a, b) => a.siblingPosition - b.siblingPosition);
    for (let i = 0; i < childNodes.length; ++i) {
        xmlTransformedTextRecursive(childNodes[i], buffer, options, depth);
    }
}

/**
 * Gets the full node name.
 * When namespace is set, the node name is `namespace:node`.
 * @param node The node.
 * @returns The full node name as a string.
 */
function xmlFullNodeName(node: XNode): string {
    const nodeName = node.nodeName;
    if (node.prefix && nodeName.indexOf(`${node.prefix}:`) != 0) {
        return `${node.prefix}:${nodeName}`;
    }

    return nodeName;
}

/**
 * Escape XML special markup characters: tag delimiter <, >, and entity
 * reference start delimiter &. The escaped string can be used in XML
 * text portions (i.e. between tags).
 * @param s The string to be escaped.
 * @returns The escaped string.
 */
export function xmlEscapeText(s: string): string {
    return `${s}`
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;');
}

/**
 * Escape XML special markup characters: tag delimiter, <, >, entity
 * reference start delimiter &, and double quotes ("). The escaped string can be
 * used in double quoted XML attribute value portions (i.e. in
 * attributes within start tags).
 * Line breaks and tabs are written as references, since an XML parser would
 * read them as spaces. An HTML parser keeps them.
 * @param s The string to be escaped.
 * @param isHtml Whether the attribute is written by the rules of HTML.
 * @returns The escaped string.
 */
function xmlEscapeAttr(s: string, isHtml: boolean = false): string {
    const escaped = xmlEscapeText(s).replace(/"/g, '&quot;');
    return isHtml ? escaped : escaped.replace(/[\t\n\r]/g, (character) => `&#${character.charCodeAt(0)};`);
}

/**
 * Wrapper function to access attribute values of template element nodes.
 * The parser already resolves entity references in attribute values, so the
 * value is returned as is. Decoding it again would turn `&amp;lt;` into `<`.
 * @param node The element node.
 * @param name The attribute name.
 * @returns The attribute value.
 */
export function xmlGetAttribute(node: XNode, name: string): string {
    return domGetAttributeValue(node, name);
}

/**
 * Wrapper function to access the owner document uniformly for document
 * and other nodes: for the document node, the owner document is the
 * node itself, for all others it's the ownerDocument property.
 *
 * @param {XNode} node
 * @return {XDocument}
 */
export function xmlOwnerDocument(node: XNode): XDocument {
    if (node === null || node === undefined) {
        throw new Error('Node has no valid owner document.');
    }

    if (node.nodeType === DOM_DOCUMENT_NODE) {
        return node as XDocument;
    }

    return xmlOwnerDocument(node.ownerDocument);
}

/**
 * Converts an XNode to a JSON-serializable object.
 * Uses JSON.parse(JSON.stringify()) approach to filter out unwanted properties.
 * @param node The node to convert.
 * @returns A JSON-serializable object representation of the node.
 */
function nodeToJsonObject(node: XNode): any {
    if (!node) {
        return null;
    }

    const nodeType = node.nodeType;

    // Handle text nodes
    if (nodeType === DOM_TEXT_NODE || nodeType === DOM_CDATA_SECTION_NODE) {
        const text = node.nodeValue ? node.nodeValue.trim() : '';
        return text.length > 0 ? text : null;
    }

    // Handle comment nodes
    if (nodeType === DOM_COMMENT_NODE) {
        return null; // Skip comments in JSON output
    }

    // Handle document and document fragments
    if (nodeType === DOM_DOCUMENT_NODE || nodeType === DOM_DOCUMENT_FRAGMENT_NODE) {
        const children = node.childNodes || [];
        const childObjects = [];

        for (let i = 0; i < children.length; i++) {
            const child = children[i];
            const childObj = nodeToJsonObject(child);
            if (childObj !== null) {
                childObjects.push(childObj);
            }
        }

        if (childObjects.length === 0) {
            return null;
        } else if (childObjects.length === 1) {
            return childObjects[0];
        } else {
            return childObjects;
        }
    }

    // Handle element nodes
    if (nodeType === DOM_ELEMENT_NODE) {
        const obj: any = {};
        const element = node as any;
        const attributes = node.childNodes.filter(
            (child) => child.nodeType === DOM_ATTRIBUTE_NODE && !isNamespaceDeclaration(child)
        );
        const hasAttributes = attributes.length > 0;

        // Add attributes with @ prefix
        for (const attribute of attributes) {
            obj['@' + attribute.nodeName] = attribute.nodeValue;
        }

        // Process child nodes
        const children = element.childNodes || [];
        let textContent = '';
        let hasElementChildren = false;
        const childElements: { [key: string]: any } = {};

        for (let i = 0; i < children.length; i++) {
            const child = children[i];
            const childType = child.nodeType;

            if (childType === DOM_TEXT_NODE || childType === DOM_CDATA_SECTION_NODE) {
                const text = child.nodeValue ? child.nodeValue.trim() : '';
                if (text.length > 0) {
                    textContent += text;
                }
            } else if (childType === DOM_ELEMENT_NODE) {
                hasElementChildren = true;
                const childElement = child as any;
                const childName = childElement.localName || childElement.nodeName;
                const childObj = nodeToJsonObject(child);

                if (childObj !== null) {
                    if (childElements[childName]) {
                        // Multiple elements with same name - convert to array
                        if (!Array.isArray(childElements[childName])) {
                            childElements[childName] = [childElements[childName]];
                        }
                        childElements[childName].push(childObj);
                    } else {
                        childElements[childName] = childObj;
                    }
                }
            }
        }

        // Add child elements to object
        Object.assign(obj, childElements);

        // Add text content if no element children and has text
        if (!hasElementChildren && textContent.length > 0) {
            if (!hasAttributes && Object.keys(childElements).length === 0) {
                // Only text, no attributes or element children
                return textContent;
            } else {
                // Has attributes and/or element children plus text
                obj['#text'] = textContent;
            }
        }

        // If completely empty (no attributes, no children, no text), return null
        if (Object.keys(obj).length === 0) {
            return null;
        }

        return obj;
    }

    return null;
}

/**
 * Detects the most appropriate output format for a node based on its structure.
 * This implements XSLT 3.1 adaptive output behavior.
 * @param node The node to analyze.
 * @returns The detected output method: 'text' or 'xml'.
 */
export function detectAdaptiveOutputFormat(node: XNode): 'text' | 'xml' {
    if (!node) {
        return 'xml';
    }

    const nodeType = node.nodeType;

    // If it's a document or fragment, check its children
    if (nodeType === DOM_DOCUMENT_NODE || nodeType === DOM_DOCUMENT_FRAGMENT_NODE) {
        const children = node.childNodes || [];
        let elementCount = 0;
        let textCount = 0;
        let hasSignificantText = false;

        for (let i = 0; i < children.length; i++) {
            const child = children[i];
            if (child.nodeType === DOM_ELEMENT_NODE) {
                elementCount++;
            } else if (child.nodeType === DOM_TEXT_NODE) {
                const text = child.nodeValue ? child.nodeValue.trim() : '';
                if (text.length > 0) {
                    textCount++;
                    hasSignificantText = true;
                }
            }
        }

        // If there's only text content and no elements, use text output
        if (elementCount === 0 && hasSignificantText) {
            return 'text';
        }
        // Otherwise, use XML output
        return 'xml';
    }

    // If it's a single text node with content, use text output
    if (nodeType === DOM_TEXT_NODE || nodeType === DOM_CDATA_SECTION_NODE) {
        const text = node.nodeValue ? node.nodeValue.trim() : '';
        if (text.length > 0) {
            return 'text';
        }
    }

    // For elements and other node types, use XML output
    return 'xml';
}

/**
 * Converts an XML document to a JSON string.
 * The root element becomes the top-level object.
 * Element attributes are prefixed with '@'.
 * Text nodes become the '#text' property or the value itself.
 * @param node The root node to convert.
 * @returns A JSON string representation of the document.
 */
export function xmlToJson(node: XNode): string {
    if (!node) {
        return '{}';
    }

    // For document nodes, find the root element and wrap it
    let rootElement: XNode = node;
    if (node.nodeType === DOM_DOCUMENT_NODE || node.nodeType === DOM_DOCUMENT_FRAGMENT_NODE) {
        const children = node.childNodes || [];
        for (let i = 0; i < children.length; i++) {
            if (children[i].nodeType === DOM_ELEMENT_NODE) {
                rootElement = children[i];
                break;
            }
        }
    }

    // Convert the root element to JSON
    const element = rootElement as any;
    const rootName = element.localName || element.nodeName;
    const jsonObj: any = {};

    // Build the root element object
    const elementContent = nodeToJsonObject(rootElement);

    if (elementContent === null) {
        // Empty root element
        jsonObj[rootName] = {};
    } else if (typeof elementContent === 'object' && !Array.isArray(elementContent)) {
        // Object with properties/attributes
        jsonObj[rootName] = elementContent;
    } else {
        // Simple text content
        jsonObj[rootName] = elementContent;
    }

    // Use JSON.stringify to clean up the object and then JSON.parse and stringify again
    // This ensures we only have plain properties without circular references
    try {
        const cleaned = JSON.parse(JSON.stringify(jsonObj));
        return JSON.stringify(cleaned);
    } catch (error) {
        // Fallback if stringification fails
        return JSON.stringify(jsonObj);
    }
}
