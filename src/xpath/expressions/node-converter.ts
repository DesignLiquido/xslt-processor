import { ExprContext } from "../expr-context";
import { XNode } from "../../dom";
import { XPathContext, XPathResult, createContext } from "../lib/src/context";
import { XPathNode } from "../lib/src/node";
import { XPathDynamicError, typeMismatch } from "../lib/src/errors";
import { ItemNode, atomicToString } from "../item-node";
import { getDefaultElementNamespace, getNamespacesInScope } from "../namespaces";
import { NodeSetValue } from "../values/node-set-value";
import { StringValue } from "../values/string-value";
import { NumberValue } from "../values/number-value";
import { BooleanValue } from "../values/boolean-value";
import { MapValue } from "../values/map-value";
import { ArrayValue } from "../values/array-value";
import { FunctionValue } from "../values/function-value";
import { AtomicValue } from "../values/atomic-value";
import { getAtomicType, isAtomicObject, isXPathTime, XS_NAMESPACE } from "../lib/src/types";
import { NodeValue } from "../values";
import { JsonToXmlConverter } from "../lib/src/expressions/json-to-xml-converter";
import { sortInDocumentOrder } from "../lib/src/expressions/document-order";
import { xmlValue } from "../../dom";
import { isFunctionAvailable as isLibraryFunctionAvailable } from "../lib/src/expressions/function-call-expression";
import { resolveUri as resolveUriFunction } from "../lib/src/functions/uri-functions";
import { indexElementsById, indexReferencesById, XDocumentType } from "../../dom/document-type";
import { DOM_DOCUMENT_FRAGMENT_NODE, DOM_DOCUMENT_NODE, DOM_NAMESPACE_NODE, DOM_TEXT_NODE, DOM_ELEMENT_NODE, DOM_ATTRIBUTE_NODE, DOM_COMMENT_NODE, DOM_PROCESSING_INSTRUCTION_NODE } from "../../constants";
import { XsltDecimalFormatSettings } from "../../xslt/types";
import { resolveUri } from "../../xslt/uri";

/** A character that XML 1.0 does not allow: a control character, or half of a surrogate pair. */
const INVALID_XML_CHARACTER =
    // eslint-disable-next-line no-control-regex
    /[\u0000-\u0008\u000B\u000C\u000E-\u001F\uFFFE\uFFFF]|[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?:^|[^\uD800-\uDBFF])[\uDC00-\uDFFF]/;

const XSLT_NAMESPACE = 'http://www.w3.org/1999/XSL/Transform';

/** The XSLT elements that `element-available()` knows. */
const SUPPORTED_ELEMENTS = [
    'accept', 'analyze-string', 'apply-imports', 'apply-templates', 'assert', 'attribute', 'attribute-set', 'break',
    'call-template', 'catch', 'character-map', 'choose', 'comment', 'copy', 'copy-of', 'decimal-format', 'document', 'element', 'evaluate', 'expose', 'fallback',
    'for-each', 'for-each-group', 'function', 'if', 'import', 'include', 'iterate', 'key', 'map', 'map-entry',
    'matching-substring', 'message', 'mode', 'namespace', 'namespace-alias', 'next-iteration', 'next-match', 'non-matching-substring',
    'number', 'on-completion', 'on-empty', 'on-non-empty', 'otherwise', 'output', 'output-character', 'override', 'package', 'param',
    'perform-sort', 'preserve-space', 'processing-instruction', 'result-document', 'sequence', 'sort',
    'strip-space', 'stylesheet', 'template', 'text', 'transform', 'try', 'use-package', 'value-of', 'variable',
    'when', 'where-populated', 'with-param'
];

/** The number of arguments, minimum and maximum, of the functions that `NodeConverter` defines. */
const XSLT_FUNCTION_ARITIES: { [name: string]: [number, number] } = {
    key: [2, 3],
    id: [1, 2],
    idref: [1, 2],
    current: [0, 0],
    'format-number': [2, 3],
    'xml-to-json': [1, 2],
    'json-to-xml': [1, 2],
    'system-property': [1, 1],
    'element-available': [1, 1],
    'function-available': [1, 2],
    'type-available': [1, 1],
    document: [1, 2],
    doc: [1, 1],
    'doc-available': [1, 1],
    collection: [0, 1],
    'unparsed-text': [1, 2],
    'unparsed-text-available': [1, 2],
    'static-base-uri': [0, 0],
    'base-uri': [0, 1],
    'document-uri': [0, 1],
    'resolve-uri': [1, 2],
    'unparsed-entity-uri': [1, 1]
};
const XSLT_30_FUNCTIONS = ['xml-to-json', 'json-to-xml'];

/**
 * Handles conversion between ExprContext and XPathContext.
 * Uses XNode directly as XPathNode-compatible objects to preserve node identity.
 */
export class NodeConverter {
    /**
     * Convert ExprContext to XPathContext for the new XPath implementation.
     * XNodes are used directly since they implement enough of the XPathNode interface.
     */
    exprContextToXPathContext(exprContext: ExprContext): XPathContext {
        const currentNode = exprContext.nodeList[exprContext.position];
        // A context item that isn't a node takes the place of the context node.
        const isNode = !(currentNode instanceof ItemNode);
        // Use XNode directly - it's compatible enough with XPathNode
        const xpathNode = isNode ? this.adaptXNode(currentNode) : undefined;

        // The node list is only read by the 'self-and-siblings' axis, which returns its nodes
        // as they are. Adapting all of them here would take quadratic time for long lists.
        // These nodes are NOT adapted: they may lack `textContent`, `attributes` and
        // `getAttribute`. Anything that reads the node list for more than identity and
        // `nodeType` must call `adaptXNode` on each node it uses.
        const nodeList = exprContext.nodeList as unknown as XPathNode[];

        // Build extensions object to pass through XSLT-specific context data
        const extensions: Record<string, any> = {};

        // Search up the parent chain for XSLT-specific context data
        // (since xsltChildNodes clones context, we need to look up the chain)
        let ctx: ExprContext | undefined = exprContext;
        while (ctx) {
            // Pass through regex groups for xsl:analyze-string / regex-group() function
            if (!extensions.regexGroups && ctx.regexGroups) {
                extensions.regexGroups = ctx.regexGroups;
            }
            // Pass through current group for xsl:for-each-group / current-group() function
            if (!extensions.currentGroup && ctx.currentGroup) {
                extensions.currentGroup = ctx.currentGroup;
            }
            // Pass through current grouping key for xsl:for-each-group / current-grouping-key() function
            if (extensions.currentGroupingKey === undefined && ctx.currentGroupingKey !== undefined) {
                extensions.currentGroupingKey = ctx.currentGroupingKey;
            }
            ctx = ctx.parent;
        }

        return createContext(xpathNode as XPathNode, {
            ...(isNode ? {} : this.createItemOptions(exprContext)),
            position: exprContext.position + 1, // XPath is 1-based
            size: exprContext.nodeList.length,
            nodeList,
            variables: this.convertVariables(exprContext),
            functions: this.createCustomFunctions(exprContext),
            namespaces: getNamespacesInScope(exprContext),
            defaultElementNamespace: getDefaultElementNamespace(exprContext.instruction, exprContext),
            xsltVersion: exprContext.xsltVersion,
            currentDateTime: exprContext.currentDateTime,
            extensions: Object.keys(extensions).length > 0 ? extensions : undefined
        });
    }

    /**
     * Creates the options of an XPath context whose context item is not a node. Absolute
     * paths start from the nearest context node, as they do inside the `!` operator.
     */
    private createItemOptions(exprContext: ExprContext): Partial<XPathContext> {
        let outer = exprContext.parent;
        while (outer && (!outer.nodeList[outer.position] || outer.nodeList[outer.position] instanceof ItemNode)) {
            outer = outer.parent;
        }

        return {
            contextItem: (exprContext.nodeList[exprContext.position] as ItemNode).item,
            outerNode: outer ? this.adaptXNode(outer.nodeList[outer.position]) : undefined
        };
    }

    /**
     * Gives the item that XPath expressions see for an entry of a node list.
     */
    private toXPathItem(node: XNode): any {
        return node instanceof ItemNode ? node.item : this.adaptXNode(node);
    }

    /**
     * Adapt XNode to be compatible with XPathNode interface.
     * We add missing properties but keep the original XNode reference.
     */
    adaptXNode(node: XNode): XPathNode {
        if (!node) {
            throw new Error('Cannot adapt undefined XPath node.');
        }

        // XNode already has most properties, we just need to handle some differences
        // We add adapter properties without modifying the original object
        const adapted = node as any;

        // Add XPathNode-compatible properties if not present
        // namespaceUri is now the standard property in XPathNode interface

        if (!('textContent' in adapted)) {
            Object.defineProperty(adapted, 'textContent', {
                get() {
                    return this._getTextContent();
                },
                enumerable: true,
                configurable: true
            });
        }

        if (!('_getTextContent' in adapted)) {
            adapted._getTextContent = function _getTextContent() {
                // TEXT, CDATA_SECTION, ATTRIBUTE, PROCESSING_INSTRUCTION, COMMENT and NAMESPACE nodes: their own value.
                if (this.nodeType === 3 || this.nodeType === 4 || this.nodeType === 2 || this.nodeType === 7 || this.nodeType === 8 || this.nodeType === 13) {
                    return this.nodeValue || '';
                }
                if (!this.childNodes) return '';
                let text = '';
                for (const child of this.childNodes) {
                    if (child.nodeType === 3 || child.nodeType === 4) {
                        text += child.nodeValue || '';
                    } else if (child.nodeType === 1) {
                        // Recurse through the function itself: `child` may never have been adapted.
                        text += _getTextContent.call(child);
                    }
                }
                return text;
            };
        }

        if (!('attributes' in adapted)) {
            Object.defineProperty(adapted, 'attributes', {
                get() {
                    return this.childNodes ? this.childNodes.filter((n: any) => n.nodeType === 2) : [];
                },
                enumerable: true,
                configurable: true
            });
        }

        if (!('getAttribute' in adapted)) {
            adapted.getAttribute = function(name: string) {
                return this.getAttributeValue ? this.getAttributeValue(name) : null;
            };
        }

        return adapted as XPathNode;
    }

    /**
     * Convert XPathNode result back to XNode.
     * Since we're now using XNodes directly, this is mostly a type cast.
     */
    xPathNodeToXNode(xpathNode: XPathNode): XNode | null {
        if (!xpathNode) return null;

        // Check if this is already an XNode (from native parsing)
        if (xpathNode instanceof XNode) {
            return xpathNode as unknown as XNode;
        }

        // Otherwise, convert XPathNode interface (from json-to-xml or xpath/lib) to XNode
        return this.convertXPathNodeToXNode(xpathNode);
    }

    /**
     * Get text content from an XNode.
     */
    private getTextContent(node: XNode): string {
        if (node.nodeType === 3 || node.nodeType === 4 || node.nodeType === 2) { // TEXT_NODE, CDATA_SECTION_NODE or ATTRIBUTE_NODE
            return node.nodeValue || '';
        }

        if (!node.childNodes) return '';

        let text = '';
        for (const child of node.childNodes) {
            if (child.nodeType === 3 || child.nodeType === 4) { // TEXT_NODE or CDATA_SECTION_NODE
                text += child.nodeValue || '';
            } else if (child.nodeType === 1) { // ELEMENT_NODE
                text += this.getTextContent(child);
            }
        }
        return text;
    }

    /**
     * Convert variables from ExprContext format to XPathContext format.
     */
    private convertVariables(exprContext: ExprContext): Record<string, any> {
        const variables: Record<string, any> = {};

        const contexts: ExprContext[] = [];
        let ctx: ExprContext | undefined = exprContext;
        while (ctx) {
            contexts.push(ctx);
            ctx = ctx.variableParent;
        }

        for (let i = contexts.length - 1; i >= 0; i--) {
            const current = contexts[i];
            const currentVariables = current.variables || {};
            for (const name in currentVariables) {
                if (!Object.prototype.hasOwnProperty.call(currentVariables, name)) {
                    continue;
                }
                const value = currentVariables[name];
                if (value && typeof value === 'object' && 'stringValue' in value) {
                    // It's a NodeValue, extract the raw value
                    // Cast to any to access the type property which exists on concrete implementations
                    const nodeValue = value as any;
                    if (nodeValue.type === 'node-set') {
                        variables[name] = (value as NodeSetValue).nodeSetValue().map(n => this.toXPathItem(n));
                    } else if (nodeValue.type === 'string') {
                        variables[name] = value.stringValue();
                    } else if (nodeValue.type === 'number') {
                        variables[name] = value.numberValue();
                    } else if (nodeValue.type === 'boolean') {
                        variables[name] = value.booleanValue();
                    } else if (nodeValue.type === 'map') {
                        variables[name] = nodeValue.value;
                    } else if (nodeValue.type === 'array') {
                        variables[name] = nodeValue.value;
                    } else if (nodeValue.type === 'atomic') {
                        variables[name] = nodeValue.value;
                    } else if (nodeValue.type === 'function') {
                        variables[name] = nodeValue.value;
                    } else {
                        // Unknown type, try to get string value
                        variables[name] = value.stringValue();
                    }
                } else {
                    variables[name] = value;
                }
            }
        }

        return variables;
    }

    /**
     * Create custom functions for XPath context (like key(), document(), etc.).
     * Note: Custom functions receive the XPathContext as their first argument,
     * followed by the evaluated function arguments.
     */
    private createCustomFunctions(exprContext: ExprContext): Record<string, (...args: any[]) => any> {
        const functions: Record<string, (...args: any[]) => any> = {};

        // key() function (XSLT 1.0 section 12.2). The third argument is from XSLT 2.0.
        // Signature: key(context, keyName, keyValue, top?)
        functions.key = (context: XPathContext, keyName: any, keyValue: any, top?: any) => {
            const key = exprContext.keys.get(this.toXPathString(keyName));
            if (!key) {
                return [];
            }

            const topNode = top === undefined ? null : this.getKeyTop(top);
            // Without a node as context, such as in a loop over strings, the source document is used
            const contextNode = context.node instanceof XNode && !(context.node instanceof ItemNode)
                ? context.node
                : exprContext.root;
            const root = this.rootOf(topNode ?? contextNode);
            if (!root) {
                return [];
            }

            // Several values select the union of the nodes of each one, in document order.
            const index = key.getIndex(root, exprContext);
            const values = Array.isArray(keyValue) ? keyValue : [keyValue];
            const found = new Set<XNode>();
            for (const value of values) {
                index.get(this.toXPathString(value))?.forEach((node) => found.add(node));
            }

            let nodes = Array.from(found);
            if (topNode && topNode !== root) {
                nodes = nodes.filter((node) => this.isInSubtree(node, topNode));
            }
            return (values.length > 1 ? sortInDocumentOrder(nodes) : nodes).map((n: XNode) => this.adaptXNode(n));
        };

        // id() function (XPath 1.0 section 4.1). The second argument is from XPath 2.0.
        // Signature: id(context, idrefs, node?)
        functions.id = (context: XPathContext, idrefs: any, node?: any) => {
            const root = this.rootOf(node === undefined ? context.node : Array.isArray(node) ? node[0] : node);
            if (!root) {
                return [];
            }

            let index = exprContext.idIndexes.get(root);
            if (!index) {
                index = indexElementsById(root);
                exprContext.idIndexes.set(root, index);
            }

            const found = new Set<XNode>();
            for (const item of Array.isArray(idrefs) ? idrefs : [idrefs]) {
                for (const idref of this.toXPathString(item).split(/[\t\n\r ]+/)) {
                    const element = index.get(idref);
                    if (element) {
                        found.add(element);
                    }
                }
            }
            return sortInDocumentOrder(Array.from(found)).map((n: XNode) => this.adaptXNode(n));
        };

        // idref() function (XPath 2.0)
        // Signature: idref(context, ids, node?)
        functions.idref = (context: XPathContext, ids: any, node?: any) => {
            const root = this.rootOf(node === undefined ? context.node : Array.isArray(node) ? node[0] : node);
            if (!root) {
                return [];
            }

            let index = exprContext.idrefIndexes.get(root);
            if (!index) {
                index = indexReferencesById(root);
                exprContext.idrefIndexes.set(root, index);
            }

            const found = new Set<XNode>();
            for (const id of Array.isArray(ids) ? ids : [ids]) {
                index.get(this.toXPathString(id))?.forEach((attribute) => found.add(attribute));
            }
            return sortInDocumentOrder(Array.from(found)).map((n: XNode) => this.adaptXNode(n));
        };

        // current() function - XSLT specific
        // Signature: current(context)
        functions.current = (_context: XPathContext) => {
            const currentNode = exprContext.nodeList[exprContext.position];
            return currentNode instanceof ItemNode ? currentNode.item : [this.adaptXNode(currentNode)];
        };

        // format-number() function - XSLT specific
        // Signature: format-number(context, number, format, decimalFormatName?)
        functions['format-number'] = (_context: XPathContext, number: any, format: any, decimalFormatName?: any) => {
            const settings = exprContext.findDecimalFormat?.(exprContext.instruction, this.toXPathString(decimalFormatName))
                ?? exprContext.decimalFormatSettings;
            return this.formatXsltNumberPicture(
                this.toXPathNumber(number, exprContext.xsltVersion),
                this.toXPathString(format),
                settings
            );
        };

        // xml-to-json() function - XSLT 3.0 specific
        // Signature: xml-to-json(context, nodes)
        functions['xml-to-json'] = (_context: XPathContext, nodes: any) => {
            // Check XSLT version - only supported in 3.0
            if (exprContext.xsltVersion !== '3.0') {
                throw new Error('xml-to-json() is only supported in XSLT 3.0. Use version="3.0" in your stylesheet.');
            }

            // Handle node set or single node
            const node = Array.isArray(nodes) ? nodes[0] : nodes;
            if (!node) {
                return '""';
            }

            // Convert XML node to JSON string
            return this.xmlToJson(node);
        };

        // json-to-xml() function - XSLT 3.0 specific
        // Signature: json-to-xml(context, jsonText)
        functions['json-to-xml'] = (_context: XPathContext, jsonText: any) => {
            // Check XSLT version - only supported in 3.0
            if (exprContext.xsltVersion !== '3.0') {
                throw new Error('json-to-xml() is only supported in XSLT 3.0. Use version="3.0" in your stylesheet.');
            }

            // Handle node set or single value
            const jsonStr = Array.isArray(jsonText) ? jsonText[0] : jsonText;
            if (!jsonStr) {
                return [];
            }

            // Convert JSON string to XML document node using xpath lib converter
            const converter = new JsonToXmlConverter();
            const xpathNode = converter.convert(String(jsonStr));

            if (!xpathNode) {
                return null;
            }

            // Get owner document from context
            const ownerDoc = exprContext.nodeList && exprContext.nodeList.length > 0
                ? exprContext.nodeList[0].ownerDocument
                : null;

            // Convert XPathNode interface tree to actual XNode objects
            const convertedNode = this.convertXPathNodeToXNode(xpathNode, ownerDoc);

            // Return as array for consistency with xpath processor
            return convertedNode ? [convertedNode] : [];
        };

        // system-property() function - XSLT specific (Section 12.4)
        // Signature: system-property(context, propertyName)
        functions['system-property'] = (_context: XPathContext, propertyName: any) => {
            const propName = String(propertyName);

            // Required system properties per XSLT 1.0 spec
            const systemProperties: Record<string, string> = {
                'xsl:version': exprContext.xsltVersion || '1.0',
                'xsl:vendor': 'Design Liquido',
                'xsl:vendor-url': 'https://github.com/DesignLiquido/xslt-processor'
            };

            // Check custom system properties from context
            if (exprContext.systemProperties && exprContext.systemProperties[propName]) {
                return exprContext.systemProperties[propName];
            }

            return systemProperties[propName] || '';
        };

        // element-available() function - XSLT specific (Section 15)
        // Signature: element-available(context, elementName)
        functions['element-available'] = (_context: XPathContext, elementName: any) => {
            const [namespace, localName] = this.resolveName(this.toXPathString(elementName).trim(), exprContext) ?? [];
            return namespace === XSLT_NAMESPACE && SUPPORTED_ELEMENTS.includes(localName);
        };

        // function-available() function - XSLT specific (Section 15). The arity is from XSLT 2.0.
        // Signature: function-available(context, functionName, arity?)
        functions['function-available'] = (_context: XPathContext, functionName: any, arity?: any) => this.isFunctionAvailable(
            this.toXPathString(functionName).trim(),
            arity === undefined ? undefined : this.toXPathNumber(arity, '2.0'),
            exprContext
        );

        // document() function - XSLT specific (Section 12.1)
        // Signature: document(context, uriOrNodeSet, baseNode?)
        // The URI of a node is relative to that node, and other URIs to the stylesheet module.
        functions.document = (_context: XPathContext, uriOrNodeSet: any, baseNode?: any) => {
            const base = Array.isArray(baseNode) ? sortInDocumentOrder([...baseNode])[0] : baseNode;
            const documents = new Set<XPathNode>();
            for (const item of Array.isArray(uriOrNodeSet) ? uriOrNodeSet : [uriOrNodeSet]) {
                const isNode = item !== null && typeof item === 'object' && typeof item.nodeType === 'number';
                const relativeTo = baseNode === undefined ? (isNode ? item : exprContext.instruction) : base;

                // A document that is not available is left out of the result
                const document = this.loadDocument(this.toXPathString(item), relativeTo, exprContext, 'document');
                if (document) {
                    documents.add(document);
                }
            }
            return sortInDocumentOrder(Array.from(documents));
        };

        // doc() and doc-available() functions (XPath 2.0). Unlike document(), doc() fails
        // if there is no such document.
        functions.doc = (_context: XPathContext, uri: any) => {
            if (Array.isArray(uri) && uri.length === 0) {
                return [];
            }
            const location = this.toXPathString(uri);
            const document = this.loadDocument(location, exprContext.instruction, exprContext);
            if (!document) {
                throw new XPathDynamicError('FODC0002', `doc(): the document "${location}" is not available`);
            }
            return [document];
        };
        functions['doc-available'] = (_context: XPathContext, uri: any) => !(Array.isArray(uri) && uri.length === 0) &&
            this.loadDocument(this.toXPathString(uri), exprContext.instruction, exprContext) !== null;

        // collection() function (XPath 2.0)
        functions.collection = (_context: XPathContext, uri?: any) => {
            const reference = this.toXPathString(uri ?? []);
            const location = reference ? resolveUri(reference, this.getStaticBaseUri(exprContext)) : undefined;
            const loaded = exprContext.loadedCollections.get(location) ??
                exprContext.collectionLoader?.(location)?.map((node) => this.stripWhitespace(node, exprContext));
            if (!loaded) {
                const name = location === undefined ? 'default collection' : `collection "${location}"`;
                throw new XPathDynamicError('FODC0002', `collection(): the ${name} is not available`);
            }
            exprContext.loadedCollections.set(location, loaded);
            return loaded.map((node) => this.adaptXNode(node));
        };

        // unparsed-text() and unparsed-text-available() functions (XSLT 2.0)
        // Signature: unparsed-text(context, uri, encoding?)
        functions['unparsed-text'] = (_context: XPathContext, uri: any, encoding?: any) => {
            if (Array.isArray(uri) && uri.length === 0) {
                return [];
            }
            const loaded = this.loadText(uri, encoding, exprContext);
            if ('error' in loaded) {
                throw new XPathDynamicError('FOUT1170', `unparsed-text(): ${loaded.error}`);
            }
            return loaded.text;
        };
        functions['unparsed-text-available'] = (_context: XPathContext, uri: any, encoding?: any) => {
            const isEmpty = Array.isArray(uri) && uri.length === 0;
            return !isEmpty && 'text' in this.loadText(uri, encoding, exprContext);
        };

        // static-base-uri() function, and resolve-uri(), which uses the same URI (XPath 2.0)
        functions['static-base-uri'] = () => this.getStaticBaseUri(exprContext) ?? [];
        functions['resolve-uri'] = (context: XPathContext, relative: any, base?: any) => resolveUriFunction(
            relative,
            base ?? this.getStaticBaseUri(exprContext),
            context
        );

        // base-uri() and document-uri() functions (XPath 2.0)
        functions['base-uri'] = (context: XPathContext, node?: any) => {
            const argument = this.getNodeArgument('base-uri', context, node);
            return this.getBaseUriOfNode(argument, exprContext) ?? [];
        };
        functions['document-uri'] = (context: XPathContext, node?: any) => {
            const document = this.getNodeArgument('document-uri', context, node);
            return (document?.nodeType === DOM_DOCUMENT_NODE && this.getDocumentUri(document, exprContext)) || [];
        };

        // type-available() function - XSLT specific (XSLT 2.0 Section 18.1.4)
        // Signature: type-available(context, typeName)
        functions['type-available'] = (_context: XPathContext, typeName: any) => this.isTypeAvailable(
            this.toXPathString(typeName).trim(),
            exprContext
        );

        // unparsed-entity-uri() function - XSLT specific (Section 12.4)
        // Signature: unparsed-entity-uri(context, entityName)
        // Note: only entities declared in the internal DTD subset are known. A relative
        // URI is given as it is written if the location of the document is not known.
        functions['unparsed-entity-uri'] = (context: XPathContext, entityName: any) => {
            const name = this.toXPathString(entityName);

            // Check if unparsed entities are provided in context
            if (exprContext.unparsedEntities && exprContext.unparsedEntities[name]) {
                return exprContext.unparsedEntities[name];
            }

            // Return empty string if entity not found (per XSLT spec)
            const root = this.rootOf(context.node) as {
                doctype?: XDocumentType | null;
                documentUri?: string | null;
            } | null;
            const systemId = root?.doctype?.unparsedEntities.get(name);
            return systemId ? resolveUri(systemId, root?.documentUri ?? undefined) : '';
        };

        // Add user-defined XSLT functions (xsl:function)
        // Search up the parent chain to find userDefinedFunctions
        let ctx: ExprContext | undefined = exprContext;
        while (ctx) {
            if (ctx.userDefinedFunctions) {
                const definitions = ctx.userDefinedFunctions;
                definitions.forEach((_info, key) => {
                    const funcName = key.slice(0, key.lastIndexOf('#'));
                    if (!functions[funcName]) {
                        functions[funcName] = (_context: XPathContext, ...args: any[]) => {
                            const funcInfo = definitions.get(`${funcName}#${args.length}`);
                            if (!funcInfo) {
                                throw new Error(`XPST0017: There is no function ${funcName} with ${args.length} parameter(s).`);
                            }
                            const result = funcInfo.executor(exprContext, funcInfo.functionDef, args);
                            return Array.isArray(result)
                                ? result.map((item) => (item instanceof XNode ? this.adaptXNode(item) : item))
                                : result;
                        };
                    }
                });
                break;
            }
            ctx = ctx.parent;
        }

        return functions;
    }

    /**
     * Loads a document with the `documentLoader`, only once for each URI.
     * @param reference The URI. The empty string is the document that has the base node.
     * @param baseNode The node that a relative URI is resolved against: the current
     * instruction, for a URI that is in the stylesheet.
     * @param exprContext The expression context.
     * @param reportedAs The function that warns about an error of the loader, if any.
     * @returns The document, or null if it is not available.
     */
    private loadDocument(
        reference: string,
        baseNode: XNode | undefined,
        exprContext: ExprContext,
        reportedAs?: string
    ): XPathNode | null {
        if (!reference) {
            const root = this.documentOf(baseNode, exprContext) ?? exprContext.root;
            return root ? this.adaptXNode(root) : null;
        }

        const uri = resolveUri(reference, this.getBaseUri(baseNode, exprContext));
        let document = exprContext.loadedDocuments.get(uri);
        if (document === undefined) {
            try {
                document = exprContext.documentLoader?.(uri) ?? null;
            } catch (e) {
                document = null;
                if (reportedAs) {
                    const warn = exprContext.warningsCallback ?? console.warn;
                    warn(`${reportedAs}() failed to load: ${uri}`, e);
                }
            }
            if (document) {
                const loaded = document as { documentUri?: string | null };
                loaded.documentUri = loaded.documentUri || uri;
                document = this.stripWhitespace(document, exprContext);
            }
            exprContext.loadedDocuments.set(uri, document);
        }
        return document ? this.adaptXNode(document) : null;
    }

    /** Applies `xsl:strip-space` to a loaded node, if it is a document. */
    private stripWhitespace(node: XNode, exprContext: ExprContext): XNode {
        return (node.nodeType === DOM_DOCUMENT_NODE && exprContext.stripWhitespace?.(node)) || node;
    }

    /**
     * Loads a text with the `textLoader`, only once for each URI and encoding.
     * @param uri The URI, relative to the static base URI.
     * @param encoding The encoding, if it was given.
     * @param exprContext The expression context.
     * @returns The text, or the reason why it is not available.
     */
    private loadText(uri: any, encoding: any, exprContext: ExprContext): { text: string } | { error: string } {
        const location = resolveUri(this.toXPathString(uri), this.getStaticBaseUri(exprContext));
        const encodingName = this.toXPathString(encoding ?? []) || undefined;
        const key = `${encodingName ?? ''} ${location}`;

        let loaded = exprContext.loadedTexts.get(key);
        if (!loaded) {
            loaded = this.readText(location, encodingName, exprContext);
            exprContext.loadedTexts.set(key, loaded);
        }
        return loaded;
    }

    private readText(
        location: string,
        encoding: string | undefined,
        exprContext: ExprContext
    ): { text: string } | { error: string } {
        if (location.includes('#')) {
            return { error: `"${location}" has a fragment identifier` };
        }

        let text: string | null | undefined;
        try {
            text = exprContext.textLoader?.(location, encoding);
        } catch (e) {
            return { error: `"${location}" failed to load: ${e instanceof Error ? e.message : e}` };
        }
        if (typeof text !== 'string') {
            return { error: `"${location}" is not available` };
        }
        if (INVALID_XML_CHARACTER.test(text)) {
            return { error: `"${location}" has characters that XML does not allow` };
        }
        // The byte order mark is not part of the text
        return { text: text.replace(/^\uFEFF/, '') };
    }

    /**
     * The base URI of the expressions of the current instruction: the location of its
     * stylesheet module, changed by the `xml:base` attributes around it.
     */
    private getStaticBaseUri(exprContext: ExprContext): string | undefined {
        return this.getBaseUri(exprContext.instruction, exprContext);
    }

    /**
     * The document that has a node. A temporary tree, such as the content of a variable,
     * belongs to the stylesheet module that creates it, taken to be the current one.
     */
    private documentOf(node: XNode | undefined, exprContext: ExprContext): XNode | undefined {
        return [node, exprContext.instruction]
            .map((candidate) => this.rootOf(candidate))
            .find((root) => root?.nodeType === DOM_DOCUMENT_NODE) ?? exprContext.stylesheetRoot;
    }

    /**
     * The base URI of a node: the location of its document, changed by the `xml:base`
     * attributes around it, or undefined if it is not known.
     */
    private getBaseUri(node: XNode | undefined, exprContext: ExprContext): string | undefined {
        const { instruction } = exprContext;
        const isTemporary = node && node !== instruction && this.rootOf(node)?.nodeType !== DOM_DOCUMENT_NODE;
        let uri = isTemporary
            ? this.getStaticBaseUri(exprContext)
            : this.getDocumentUri(this.documentOf(node, exprContext), exprContext);

        const bases: string[] = [];
        for (let ancestor = node; ancestor; ancestor = ancestor.parentNode) {
            const base = ancestor.nodeType === DOM_ELEMENT_NODE && ancestor.getAttributeValue('xml:base');
            if (base) {
                bases.unshift(base);
            }
        }
        for (const base of bases) {
            uri = resolveUri(base, uri);
        }
        return uri;
    }

    /** The location of a document, or undefined if it is not known. */
    private getDocumentUri(document: XNode | undefined, exprContext: ExprContext): string | undefined {
        const isMain = document === exprContext.stylesheetRoot;
        const { documentUri } = (document ?? {}) as { documentUri?: string | null };
        return (isMain ? exprContext.stylesheetUri : undefined) ?? documentUri ?? undefined;
    }

    /** The result of `base-uri()`. Namespace nodes, and attributes and text outside a tree, have none. */
    private getBaseUriOfNode(node: XNode | null, exprContext: ExprContext): string | undefined {
        const canBeRoot = [DOM_DOCUMENT_NODE, DOM_DOCUMENT_FRAGMENT_NODE, DOM_ELEMENT_NODE].includes(node?.nodeType);
        const hasBaseUri = node && node.nodeType !== DOM_NAMESPACE_NODE && (canBeRoot || node.parentNode);
        return hasBaseUri ? this.getBaseUri(node, exprContext) : undefined;
    }

    /**
     * Gives the node that a function receives, or the context node if there is no argument.
     * @returns The node, or null for an empty sequence.
     */
    private getNodeArgument(functionName: string, context: XPathContext, argument?: any): XNode | null {
        const value = argument === undefined ? context.node ?? context.contextItem : argument;
        const item = Array.isArray(value) ? value[0] : value;
        if (item === undefined && Array.isArray(argument)) {
            return null;
        }
        if (item === null || typeof item !== 'object' || typeof item.nodeType !== 'number') {
            throw typeMismatch('a node', typeof item, `${functionName}()`);
        }
        return item;
    }

    /** Whether there is a schema type with a name, as in `xs:integer`, for expressions to use. */
    private isTypeAvailable(name: string, exprContext: ExprContext): boolean {
        const resolved = this.resolveName(name, exprContext);
        if (!resolved) {
            throw new XPathDynamicError(
                'XTDE1428',
                `type-available(): "${name}" is not a valid name, or its prefix is not declared`
            );
        }

        const [namespace, localName] = resolved;
        return namespace === XS_NAMESPACE &&
            (getAtomicType(localName) !== undefined || ['anyType', 'anySimpleType', 'untyped'].includes(localName));
    }

    /** Whether expressions can call a function, with a number of arguments if it is given. */
    private isFunctionAvailable(name: string, arity: number | undefined, exprContext: ExprContext): boolean {
        const localName = name.replace(/^fn:/, '');
        if (Object.prototype.hasOwnProperty.call(XSLT_FUNCTION_ARITIES, localName)) {
            const [minimum, maximum] = XSLT_FUNCTION_ARITIES[localName];
            const isSupported = exprContext.xsltVersion === '3.0' || !XSLT_30_FUNCTIONS.includes(localName);
            return isSupported && (arity === undefined || (arity >= minimum && arity <= maximum));
        }

        for (let context: ExprContext | undefined = exprContext; context; context = context.parent) {
            if (context.userDefinedFunctions) {
                const keys = Array.from(context.userDefinedFunctions.keys());
                if (keys.some((key) => (arity === undefined ? key.replace(/#\d+$/, '') === name : key === `${name}#${arity}`))) {
                    return true;
                }
                break;
            }
        }
        return isLibraryFunctionAvailable(name, arity);
    }

    /**
     * Resolves the prefix of a name in a string, such as `xs:integer` or `Q{uri}name`, by the
     * namespaces declared around the current instruction.
     * @returns The namespace and the local name, or null if the name is not valid or its prefix
     * is not declared. Without a prefix, it is in the default namespace.
     */
    private resolveName(name: string, exprContext: ExprContext): [string, string] | null {
        const match = /^(?:Q\{([^{}]*)\}|([^\s:{}]+):)?([^\s:{}]+)$/.exec(name);
        if (!match) {
            return null;
        }

        const [, uri, prefix, localName] = match;
        if (uri !== undefined) {
            return [uri.trim(), localName];
        }
        if (!prefix) {
            for (let node = exprContext.instruction; node?.nodeType === DOM_ELEMENT_NODE; node = node.parentNode) {
                const declaration = node.getAttributeValue('xmlns');
                if (typeof declaration === 'string') {
                    return [declaration.trim(), localName];
                }
            }
            return ['', localName];
        }
        const namespace = getNamespacesInScope(exprContext)[prefix];
        return namespace ? [namespace.trim(), localName] : null;
    }

    /** Gives the third argument of `key()`, which must be one node. */
    private getKeyTop(top: any): XNode {
        const items = Array.isArray(top) ? top : [top];
        if (items.length !== 1 || !(items[0] instanceof XNode)) {
            throw new XPathDynamicError('XPTY0004', 'The third argument of key() must be one node.');
        }
        return items[0];
    }

    /** Whether a node is another one, or is inside it. */
    private isInSubtree(node: XNode, top: XNode): boolean {
        let current: XNode | null = node;
        while (current && current !== top) {
            current = current.parentNode;
        }
        return current === top;
    }

    /** The root of the tree of a node: a document, or a result tree fragment. */
    private rootOf(node: any): XNode | null {
        let root = node ?? null;
        while (root?.parentNode) {
            root = root.parentNode;
        }
        return root;
    }

    /**
     * Converts an XPath value to a string per XPath 1.0 §4.2: a node-set yields
     * the string-value of its first node in document order (or "" when empty).
     */
    private toXPathString(value: any): string {
        if (Array.isArray(value)) {
            if (value.length === 0) {
                return '';
            }
            const first = value.length > 1 && value.every((n) => n !== null && typeof n === 'object' && typeof n.nodeType === 'number')
                ? sortInDocumentOrder([...value])[0]
                : value[0];
            if (first !== null && typeof first === 'object' && typeof first.nodeType === 'number') {
                return xmlValue(first as XNode, true);
            }
            return first === null || first === undefined ? '' : String(first);
        }
        if (value !== null && typeof value === 'object' && typeof value.nodeType === 'number') {
            return xmlValue(value as XNode, true);
        }
        return value === null || value === undefined ? '' : String(value);
    }

    /**
     * Converts an XPath value to a number per XPath 1.0 §4.4 (or XPath 2.0+ lexical
     * form when xsltVersion is not "1.0"), trimming only XML whitespace.
     */
    private toXPathNumber(value: any, xsltVersion?: string): number {
        // The first item may be a number already, for example Infinity in a sequence.
        const first = Array.isArray(value) ? value[0] : value;
        if (typeof first === 'number') {
            return first;
        }
        if (typeof value === 'boolean') {
            return value ? 1 : 0;
        }
        const text = this.toXPathString(value).replace(/^[\t\n\r ]+|[\t\n\r ]+$/g, '');
        const isXPath2 = xsltVersion !== undefined && xsltVersion !== '1.0';
        if (isXPath2) {
            if (text === 'INF' || text === '+INF') return Infinity;
            if (text === '-INF') return -Infinity;
            return /^[+-]?(\d+(\.\d*)?|\.\d+)([eE][+-]?\d+)?$/.test(text) ? Number(text) : NaN;
        }
        return /^-?(\d+(\.\d*)?|\.\d+)$/.test(text) ? Number(text) : NaN;
    }

    /**
     * Minimal XSLT/XPath format-number() picture formatter.
     * Supports grouping, decimal precision, percent/per-mille scaling and positive/negative subpictures.
     */
    private formatXsltNumberPicture(
        value: number,
        picture: string,
        settings: XsltDecimalFormatSettings
    ): string {
        if (Number.isNaN(value)) {
            return settings.naN;
        }

        if (!Number.isFinite(value)) {
            return value < 0 ? `${settings.minusSign}${settings.infinity}` : settings.infinity;
        }

        const subPictures = picture.split(settings.patternSeparator);
        const isNegative = value < 0;
        const activePicture = (isNegative && subPictures.length > 1 ? subPictures[1] : subPictures[0]) || '';
        const absValue = Math.abs(value);

        const placeholders = new Set([settings.digit, settings.zeroDigit, settings.groupingSeparator, settings.decimalSeparator]);
        let firstPatternIndex = -1;
        let lastPatternIndex = -1;

        for (let i = 0; i < activePicture.length; i++) {
            if (placeholders.has(activePicture[i])) {
                if (firstPatternIndex === -1) {
                    firstPatternIndex = i;
                }
                lastPatternIndex = i;
            }
        }

        if (firstPatternIndex === -1) {
            return activePicture;
        }

        const prefix = activePicture.slice(0, firstPatternIndex);
        const suffix = activePicture.slice(lastPatternIndex + 1);
        const numericPicture = activePicture.slice(firstPatternIndex, lastPatternIndex + 1);

        let scaledValue = absValue;
        if (activePicture.includes(settings.percent)) {
            scaledValue *= 100;
        }
        if (activePicture.includes(settings.perMille)) {
            scaledValue *= 1000;
        }

        const decimalIndex = numericPicture.indexOf(settings.decimalSeparator);
        const integerPattern = decimalIndex >= 0 ? numericPicture.slice(0, decimalIndex) : numericPicture;
        const fractionPattern = decimalIndex >= 0 ? numericPicture.slice(decimalIndex + 1) : '';

        const minIntegerDigits = integerPattern.split('').filter((c) => c === settings.zeroDigit).length;
        const minFractionDigits = fractionPattern.split('').filter((c) => c === settings.zeroDigit).length;
        const maxFractionDigits = fractionPattern.split('').filter((c) => c === settings.zeroDigit || c === settings.digit).length;

        const rounded = maxFractionDigits > 0
            ? scaledValue.toFixed(maxFractionDigits)
            : Math.round(scaledValue).toString();

        let [integerPart, fractionPart = ''] = rounded.split('.');

        if (integerPart.length < minIntegerDigits) {
            integerPart = this.leftPad(integerPart, minIntegerDigits, settings.zeroDigit);
        }

        while (fractionPart.length > minFractionDigits && fractionPart.endsWith(settings.zeroDigit)) {
            fractionPart = fractionPart.slice(0, -1);
        }

        const lastGroupingPos = integerPattern.lastIndexOf(settings.groupingSeparator);
        if (lastGroupingPos >= 0) {
            const groupSize = integerPattern.slice(lastGroupingPos + 1)
                .split('')
                .filter((c) => c === settings.zeroDigit || c === settings.digit).length;

            if (groupSize > 0) {
                integerPart = this.applyGrouping(integerPart, settings.groupingSeparator, groupSize);
            }
        }

        const numberText = fractionPart.length > 0
            ? `${integerPart}${settings.decimalSeparator}${fractionPart}`
            : integerPart;

        if (isNegative && subPictures.length < 2) {
            return `${settings.minusSign}${prefix}${numberText}${suffix}`;
        }

        return `${prefix}${numberText}${suffix}`;
    }

    private applyGrouping(numberText: string, separator: string, groupSize: number): string {
        if (groupSize <= 0 || numberText.length <= groupSize) {
            return numberText;
        }

        const chunks: string[] = [];
        for (let i = numberText.length; i > 0; i -= groupSize) {
            const start = Math.max(0, i - groupSize);
            chunks.unshift(numberText.slice(start, i));
        }
        return chunks.join(separator);
    }

    private leftPad(value: string, width: number, fillChar: string): string {
        if (value.length >= width) {
            return value;
        }

        const padChar = fillChar && fillChar.length > 0 ? fillChar.charAt(0) : '0';
        const missing = width - value.length;
        let padding = '';
        for (let i = 0; i < missing; i++) {
            padding += padChar;
        }
        return padding + value;
    }

    /**
     * Convert an XPathNode interface tree to actual XNode objects.
     * This is needed to convert json-to-xml() output to XSLT-compatible nodes.
     */
    private convertXPathNodeToXNode(xpathNode: XPathNode, ownerDoc?: any): XNode | null {
        if (!xpathNode) {
            return null;
        }

        let node: XNode;

        if (xpathNode.nodeType === DOM_DOCUMENT_NODE) {
            // For document nodes, extract and return the root element
            if (xpathNode.childNodes && xpathNode.childNodes.length > 0) {
                const rootChild = xpathNode.childNodes[0] as any;
                const convertedNode = this.convertXPathNodeToXNode(rootChild, ownerDoc);
                if (!convertedNode) {
                    return null;
                }
                node = convertedNode;
                return node;
            }
            return null;
        } else if (xpathNode.nodeType === DOM_TEXT_NODE) {
            // Create a text node
            const textContent = xpathNode.textContent || '';
            node = new XNode(
                DOM_TEXT_NODE,
                '#text',
                textContent,
                ownerDoc
            );
        } else {
            // Element node (DOM_ELEMENT_NODE)
            node = new XNode(
                DOM_ELEMENT_NODE,
                xpathNode.nodeName || 'element',
                '',
                ownerDoc
            );

            // Copy namespace URI if present
            if (xpathNode.namespaceUri) {
                node.namespaceUri = xpathNode.namespaceUri;
            }

            // Recursively convert child nodes
            if (xpathNode.childNodes && xpathNode.childNodes.length > 0) {
                for (let i = 0; i < xpathNode.childNodes.length; i++) {
                    const childXPathNode = xpathNode.childNodes[i] as any;
                    const childXNode = this.convertXPathNodeToXNode(childXPathNode, ownerDoc);
                    if (childXNode) {
                        childXNode.parentNode = node;
                        node.childNodes.push(childXNode);
                    }
                }
                if (node.childNodes.length > 0) {
                    node.firstChild = node.childNodes[0];
                    node.lastChild = node.childNodes[node.childNodes.length - 1];
                }
            }
        }

        return node;
    }

    /**
     * Convert an XML node to a JSON string representation.
     * This is a simplified implementation of XSLT 3.0's xml-to-json().
     */
    private xmlToJson(node: any): string {
        if (!node) {
            return '""';
        }

        // Use the well-tested xmlValue function which handles all node types correctly
        // Pass true to disable browser-specific optimizations since we're in Node.js
        const textContent = xmlValue(node as XNode, true);
        return JSON.stringify(textContent);
    }

    /**
     * Creates the entry of a node list for an item that is not a node.
     * @param item The item.
     */
    createItemNode(item: any): ItemNode {
        const isAtomic = item === null || typeof item !== 'object' ||
            item instanceof Date || isXPathTime(item) || isAtomicObject(item);
        return new ItemNode(item, isAtomic ? atomicToString(item) : this.wrapResult(item).stringValue());
    }

    /**
     * Wrap XPath result in appropriate NodeValue type.
     */
    wrapResult(result: XPathResult): NodeValue {
        if (result === null || result === undefined) {
            return new NodeSetValue([]);
        }

        if (Array.isArray(result)) {
            // An item and a sequence that has only that item are the same.
            if (result.length === 1 && !this.isNode(result[0])) {
                return this.wrapResult(result[0] as XPathResult);
            }

            // Nodes are already XNodes (we use them directly).
            const nodes: XNode[] = [];
            for (const item of result as any[]) {
                if (item === null || item === undefined) {
                    continue;
                }
                const node = this.isNode(item) ? this.xPathNodeToXNode(item) : this.createItemNode(item);
                if (node) {
                    nodes.push(node);
                }
            }
            return new NodeSetValue(nodes);
        }

        if (typeof result === 'string') {
            return new StringValue(result);
        }

        if (typeof result === 'number') {
            return new NumberValue(result);
        }

        if (typeof result === 'boolean') {
            return new BooleanValue(result);
        }

        if (typeof result === 'object') {
            if ((result as any) instanceof Date || isXPathTime(result) || isAtomicObject(result)) {
                return new AtomicValue(result as any);
            }
            if ((result as any).__isMap) {
                return new MapValue(result);
            }
            if ((result as any).__isArray) {
                return new ArrayValue(result);
            }
            if ((result as any).__isFunctionItem) {
                return new FunctionValue(result);
            }
        }

        // Default to empty node set
        return new NodeSetValue([]);
    }

    private isNode(item: any): boolean {
        return item instanceof XNode || (item !== null && typeof item === 'object' && typeof item.nodeType === 'number');
    }

    /**
     * Clear any internal state if needed.
     */
    clearCache() {
        // No caches to clear now that we use XNodes directly
    }
}
