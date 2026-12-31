import { htmlEntityDecode } from './html-entity-decoder';
import {
    domCreateElement,
    domSetAttribute,
    domAppendChild,
    domCreateTextNode,
    domCreateComment,
    domCreateCDATASection,
    domCreateDTDSection,
    domCreateProcessingInstruction
} from './functions';

import { expandEntities, findDocumentTypeEnd, parseDocumentType } from './document-type';
import { XDocument } from './xdocument';
import {
    XML10_ATTRIBUTE,
    XML10_NAME,
    XML10_VERSION_INFO,
    XML11_ATTRIBUTE,
    XML11_NAME,
    XML11_VERSION_INFO
} from './xmltoken';
import { XNode } from './xnode';
import { DOM_ATTRIBUTE_NODE, HTML_VOID_ELEMENTS } from '../constants';

/**
 * Original author: Steffen Meschkat <mesch@google.com> (the `xmlParse` function,
 * now `xmlStrictParse`).
 *
 * An XML parse and a minimal DOM implementation that just supports
 * the subset of the W3C DOM that is used in the XSLT implementation.
 */
export class XmlParser {
    regexEmpty = /\/$/;

    XML10_TAGNAME_REGEXP = new RegExp(`^(${XML10_NAME})`);
    XML10_ATTRIBUTE_REGEXP = new RegExp(XML10_ATTRIBUTE, 'g');

    XML11_TAGNAME_REGEXP = new RegExp(`^(${XML11_NAME})`);
    XML11_ATTRIBUTE_REGEXP = new RegExp(XML11_ATTRIBUTE, 'g');

    // Elements without an end tag in HTML: the content after them belongs to their parent.
    lenientHtmlTags = [...HTML_VOID_ELEMENTS];

    /**
     * The entry point for this parser.
     * It verifies whether the document seems to be HTML.
     * HTML is a special case if XML and it should be parsed differently.
     * @param xmlOrHtml The XML or HTML content to be parsed.
     * @param documentUri The location of the document, if known. `unparsed-entity-uri()`
     * resolves relative URIs against it.
     * @returns A DOM document.
     */
    xmlParse(xmlOrHtml: string, documentUri: string | null = null): XDocument {
        const xmlDocument = xmlOrHtml.toUpperCase().startsWith('<!DOCTYPE HTML')
            ? this.htmlParse(xmlOrHtml)
            : this.xmlStrictParse(xmlOrHtml);
        xmlDocument.documentUri = documentUri;
        return xmlDocument;
    }

    /**
     * Adds the attributes that the document type declares with a default value,
     * and that the element doesn't have.
     */
    private addDefaultAttributes(node: XNode, xmlDocument: XDocument): void {
        xmlDocument.doctype?.attributeDefaults.get(node.nodeName)?.forEach((value, name) => {
            if (!node.childNodes.some((n) => n.nodeType === DOM_ATTRIBUTE_NODE && n.nodeName === name)) {
                domSetAttribute(node, name, value);
            }
        });
    }

    /**
     * Given an XNode, returns an object mapping prefixes to their corresponding namespaces in its scope.
     * Default namespace is treated as if its prefix were the empty string.
     * @param node The Node.
     * @returns An object with prefixes and namespace URLs.
     */
    private namespaceMapAt(node: XNode): { [prefix: string]: string } {
        const map = {
            // reserved namespaces: https://www.w3.org/TR/REC-xml-names/#xmlReserved
            xmlns: 'http://www.w3.org/2000/xmlns/',
            xml: 'http://www.w3.org/XML/1998/namespace'
        };
        let n = node;
        while (n !== null) {
            for (let i = 0; i < n.childNodes.length; i++) {
                const childNode = n.childNodes[i];
                if (childNode.nodeType !== DOM_ATTRIBUTE_NODE) {
                    continue;
                }

                if (childNode.nodeName.startsWith('xmlns:')) {
                    const prefix = childNode.nodeName.split(':')[1];
                    if (!(prefix in map)) map[prefix] = childNode.nodeValue;
                } else if (childNode.nodeName == 'xmlns') {
                    if (!('' in map)) map[''] = childNode.nodeValue || null;
                }
            }
            n = n.parentNode;
        }
        return map;
    }

    /**
     * Parses a `<!DOCTYPE ...>`. The one of the document is not a node: it is kept in the
     * `doctype` property. Inside an element, for example in a template, it is not valid XML,
     * but it is accepted, and becomes a node.
     * @param text The text being parsed.
     * @param start The position of its `<`.
     * @param xmlDocument The document being created.
     * @param parent The current parent node.
     * @returns The position of its `>`, or `start` if it is not closed.
     */
    private parseDocumentTypeAt(text: string, start: number, xmlDocument: XDocument, parent: XNode): number {
        const contentStart = start + '<!DOCTYPE'.length;
        const end = findDocumentTypeEnd(text, contentStart);
        if (end < 0) {
            return start;
        }

        const content = text.slice(contentStart, end).trimStart();
        if (parent === xmlDocument) {
            xmlDocument.doctype = parseDocumentType(content);
        } else {
            // See https://github.com/DesignLiquido/xslt-processor/issues/30
            domAppendChild(parent, domCreateDTDSection(xmlDocument, content));
        }
        return end;
    }

    /**
     * HTML needs to be parsed differently because it's a special case of XML.
     * Sources:
     *
     * - https://blog.teamtreehouse.com/to-close-or-not-to-close-tags-in-html5
     * @param htmlText The HTML text
     * @returns A DOM document.
     */
    private htmlParse(htmlText: string): XDocument {
        const xmlDocument = new XDocument();
        const root = xmlDocument;
        const stack = [];

        let parent: XNode = root;
        stack.push(parent);

        let tag = false,
            quotes = false,
            doublequotes = false,
            start = 0;
        for (let i = 0; i < htmlText.length; ++i) {
            let char = htmlText.charAt(i);

            if (tag) {
                if (!doublequotes && char === "'") {
                    quotes = !quotes;
                } else if (!quotes && char === '"') {
                    doublequotes = !doublequotes;
                } else if (!quotes && !doublequotes && char === '>') {
                    let text = htmlText.slice(start, i);

                    if (text.charAt(0) === '/') {
                        // An end tag closes the nearest open element of the same name,
                        // and every element opened after it. An end tag that matches no
                        // open element, such as the end tag of a void element (`</img>`),
                        // which is never pushed, is ignored.
                        const endTagName = text.slice(1).trim().toLowerCase();
                        for (let s = stack.length - 1; s > 0; s--) {
                            if (stack[s].nodeName === endTagName) {
                                stack.length = s;
                                parent = stack[s - 1];
                                break;
                            }
                        }
                    } else if (text.charAt(0) === '!') {
                        // Ignore comments
                        // console.log(`Ignored ${text}`);
                    } else {
                        const empty = text.match(this.regexEmpty);
                        // HTML element names are case-insensitive: like the HTML parsers
                        // of browsers and libxml2, keep them in lower case.
                        const tagName = this.XML10_TAGNAME_REGEXP.exec(text)[1].toLowerCase();
                        let node = domCreateElement(xmlDocument, tagName);

                        let attribute;
                        while ((attribute = this.XML10_ATTRIBUTE_REGEXP.exec(text))) {
                            const val = htmlEntityDecode(attribute[5] || attribute[7] || '');
                            domSetAttribute(node, attribute[1], val);
                        }
                        this.addDefaultAttributes(node, xmlDocument);

                        node.siblingPosition = parent.childNodes.length;
                        domAppendChild(parent, node);

                        // The fundamental difference between this parse function
                        // and the strict XML parse is here:
                        // HTML is lenient with certain tags, that don't need to be closed.
                        if (!empty && !this.lenientHtmlTags.includes(tagName)) {
                            parent = node;
                            stack.push(node);
                        }
                    }

                    start = i + 1;
                    tag = false;
                    quotes = false;
                    doublequotes = false;
                }
            } else {
                if (char === '<') {
                    let text = htmlText.slice(start, i);
                    if (text && parent !== root) {
                        domAppendChild(parent, domCreateTextNode(xmlDocument, htmlEntityDecode(text)));
                    }
                    if (htmlText.slice(i + 1, i + 4) === '!--') {
                        let endTagIndex = htmlText.slice(i + 4).indexOf('-->');
                        if (endTagIndex >= 0) {
                            let node = domCreateComment(xmlDocument, htmlText.slice(i + 4, i + endTagIndex + 4));
                            domAppendChild(parent, node);
                            i += endTagIndex + 6;
                        }
                    } else if (htmlText.slice(i + 1, i + 9) === '!DOCTYPE') {
                        i = this.parseDocumentTypeAt(htmlText, i, xmlDocument, parent);
                        if (parent === root && xmlDocument.doctype) {
                            htmlText = htmlText.slice(0, i + 1) + expandEntities(htmlText.slice(i + 1), xmlDocument.doctype.entities);
                        }
                    } else {
                        tag = true;
                    }
                    start = i + 1;
                }
            }
        }

        return xmlDocument;
    }

    /**
     * Parses the given XML string with our custom, JavaScript XML parser.
     * @param xml The XML String.
     * @returns A XDocument.
     * @author Steffen Meschkat <mesch@google.com>
     */
    private xmlStrictParse(xml: string): XDocument {
        let regexTagname: RegExp;
        let regexAttribute: RegExp;
        if (xml.match(/^<\?xml/)) {
            // When an XML document begins with an XML declaration
            // VersionInfo must appear.
            if (xml.search(new RegExp(XML10_VERSION_INFO)) === 5) {
                regexTagname = this.XML10_TAGNAME_REGEXP;
                regexAttribute = this.XML10_ATTRIBUTE_REGEXP;
            } else if (xml.search(new RegExp(XML11_VERSION_INFO)) === 5) {
                regexTagname = this.XML11_TAGNAME_REGEXP;
                regexAttribute = this.XML11_ATTRIBUTE_REGEXP;
            } else {
                throw new Error('XML VersionInfo has an unknown version number.');
            }
        } else {
            // When an XML declaration is missing it's an XML 1.0 document.
            regexTagname = this.XML10_TAGNAME_REGEXP;
            regexAttribute = this.XML10_ATTRIBUTE_REGEXP;
        }

        const xmlDocument = new XDocument();
        const root = xmlDocument;
        const stack = [];

        let parent: XNode = root;
        stack.push(parent);

        let tag = false,
            quotes = false,
            doublequotes = false,
            start = 0;
        for (let i = 0; i < xml.length; ++i) {
            let char = xml.charAt(i);
            if (tag && !doublequotes && char === "'") {
                quotes = !quotes;
            } else if (tag && !quotes && char === '"') {
                doublequotes = !doublequotes;
            } else if (tag && char === '>' && !quotes && !doublequotes) {
                let text = xml.slice(start, i);
                if (text.charAt(0) === '/') {
                    stack.pop();
                    parent = stack[stack.length - 1];
                } else if (text.charAt(0) === '?') {
                    // Ignore XML declaration and processing instructions
                } else if (text.charAt(0) === '!') {
                    // Ignore comments
                    // console.log(`Ignored ${text}`);
                } else {
                    const empty = text.match(this.regexEmpty);
                    const tagname = regexTagname.exec(text)[1];
                    let node = domCreateElement(xmlDocument, tagname);

                    let attribute;
                    while ((attribute = regexAttribute.exec(text))) {
                        // A line break or a tab in the value is read as a space (XML 1.0 section 3.3.3).
                        // One written as a character reference, such as `&#10;`, is kept.
                        const literal = (attribute[5] || attribute[7] || '').replace(/\r\n|[\t\n\r]/g, ' ');
                        const val = htmlEntityDecode(literal);
                        domSetAttribute(node, attribute[1], val);
                    }
                    this.addDefaultAttributes(node, xmlDocument);

                    node.siblingPosition = parent.childNodes.length;
                    domAppendChild(parent, node);
                    if (!empty) {
                        parent = node;
                        stack.push(node);
                    }

                    const namespaceMap = this.namespaceMapAt(node);
                    if (node.prefix !== null) {
                        if (node.prefix in namespaceMap) node.namespaceUri = namespaceMap[node.prefix];
                        // else, prefix is undefined. do anything?
                    } else {
                        if ('' in namespaceMap) node.namespaceUri = namespaceMap[''];
                    }

                    for (let i = 0; i < node.childNodes.length; ++i) {
                        const childNode = node.childNodes[i];
                        if (childNode.nodeType !== DOM_ATTRIBUTE_NODE) {
                            continue;
                        }

                        if (childNode.prefix !== null && childNode.prefix in namespaceMap) {
                            childNode.namespaceUri = namespaceMap[childNode.prefix];
                            // else, prefix undefined.
                        }
                        // elements with no prefix always have no namespace, so do nothing here.
                    }
                }
                start = i + 1;
                tag = false;
                quotes = false;
                doublequotes = false;
            } else if (!tag && char === '<') {
                let text = xml.slice(start, i);
                if (text && parent !== root) {
                    domAppendChild(parent, domCreateTextNode(xmlDocument, htmlEntityDecode(text)));
                }
                if (xml.slice(i + 1, i + 4) === '!--') {
                    let endTagIndex = xml.slice(i + 4).indexOf('-->');
                    if (endTagIndex >= 0) {
                        let node = domCreateComment(xmlDocument, xml.slice(i + 4, i + endTagIndex + 4));
                        domAppendChild(parent, node);
                        i += endTagIndex + 6;
                    }
                } else if (xml.charAt(i + 1) === '?') {
                    // Processing instruction: <?target data?>. The XML declaration
                    // (<?xml ...?>) is not a processing instruction and is dropped.
                    const endIndex = xml.indexOf('?>', i + 2);
                    if (endIndex >= 0) {
                        const content = xml.slice(i + 2, endIndex);
                        const target = /^[^\s?]+/.exec(content)?.[0] ?? '';
                        if (target && target.toLowerCase() !== 'xml') {
                            const data = content.slice(target.length).replace(/^[\t\n\r ]+/, '');
                            const node = domCreateProcessingInstruction(xmlDocument, target, data);
                            node.siblingPosition = parent.childNodes.length;
                            domAppendChild(parent, node);
                        }
                        i = endIndex + 1;
                    } else {
                        tag = true;
                    }
                } else if (xml.slice(i + 1, i + 9) === '![CDATA[') {
                    let endTagIndex = xml.slice(i + 9).indexOf(']]>');
                    if (endTagIndex >= 0) {
                        let node = domCreateCDATASection(xmlDocument, xml.slice(i + 9, i + endTagIndex + 9));
                        domAppendChild(parent, node);
                        i += endTagIndex + 11;
                    }
                } else if (xml.slice(i + 1, i + 9) === '!DOCTYPE') { // "!DOCTYPE" can be used in a XSLT template.
                    i = this.parseDocumentTypeAt(xml, i, xmlDocument, parent);
                    if (parent === root && xmlDocument.doctype) {
                        xml = xml.slice(0, i + 1) + expandEntities(xml.slice(i + 1), xmlDocument.doctype.entities);
                    }
                } else {
                    tag = true;
                }
                start = i + 1;
            }
        }

        return root;
    }
}
