import { ExprContext } from "../expr-context";
import { XNode } from "../../dom";
import { XPathContext, XPathResult, createContext } from "../lib/src/context";
import { XPathNode } from "../lib/src/node";
import { NodeSetValue } from "../values/node-set-value";
import { StringValue } from "../values/string-value";
import { NumberValue } from "../values/number-value";
import { BooleanValue } from "../values/boolean-value";
import { MapValue } from "../values/map-value";
import { ArrayValue } from "../values/array-value";
import { FunctionValue } from "../values/function-value";
import { AtomicValue } from "../values/atomic-value";
import { isAtomicObject, isXPathTime } from "../lib/src/types";
import { NodeValue } from "../values";
import { JsonToXmlConverter } from "../lib/src/expressions/json-to-xml-converter";
import { sortInDocumentOrder } from "../lib/src/expressions/document-order";
import { xmlValue } from "../../dom";
import { indexElementsById, XDocumentType } from "../../dom/document-type";
import { DOM_DOCUMENT_NODE, DOM_TEXT_NODE, DOM_ELEMENT_NODE, DOM_ATTRIBUTE_NODE, DOM_COMMENT_NODE, DOM_PROCESSING_INSTRUCTION_NODE } from "../../constants";
import { XsltDecimalFormatSettings } from "../../xslt/types";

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
        // Use XNode directly - it's compatible enough with XPathNode
        const xpathNode = this.adaptXNode(currentNode);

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
            if (!extensions.currentGroupingKey && ctx.currentGroupingKey !== undefined) {
                extensions.currentGroupingKey = ctx.currentGroupingKey;
            }
            ctx = ctx.parent;
        }

        return createContext(xpathNode, {
            position: exprContext.position + 1, // XPath is 1-based
            size: exprContext.nodeList.length,
            nodeList,
            variables: this.convertVariables(exprContext),
            functions: this.createCustomFunctions(exprContext),
            namespaces: exprContext.knownNamespaces,
            xsltVersion: exprContext.xsltVersion,
            currentDateTime: exprContext.currentDateTime,
            extensions: Object.keys(extensions).length > 0 ? extensions : undefined
        });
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
            ctx = ctx.parent;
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
                        variables[name] = (value as NodeSetValue).nodeSetValue().map(n => this.adaptXNode(n));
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

        // key() function - XSLT specific
        // Signature: key(context, keyName, keyValue)
        functions.key = (_context: XPathContext, keyName: any, keyValue: any) => {
            const keyDef = exprContext.keys?.[String(keyName)];
            if (!keyDef) {
                return [];
            }

            const lookup = (value: string): XNode[] => {
                if (!Object.prototype.hasOwnProperty.call(keyDef, value)) {
                    return [];
                }
                return keyDef[value].nodeSetValue();
            };

            // XSLT 1.0 §12.2: a node-set argument selects the union of the
            // nodes for the string-value of each node in it, in document order.
            if (Array.isArray(keyValue)) {
                const found = new Set<XNode>();
                for (const node of keyValue) {
                    for (const match of lookup(xmlValue(node as XNode, true))) {
                        found.add(match);
                    }
                }
                const ordered = sortInDocumentOrder(Array.from(found));
                return ordered.map((n: XNode) => this.adaptXNode(n));
            }

            return lookup(String(keyValue)).map((n: XNode) => this.adaptXNode(n));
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

        // current() function - XSLT specific
        // Signature: current(context)
        functions.current = (_context: XPathContext) => {
            const currentNode = exprContext.nodeList[exprContext.position];
            return [this.adaptXNode(currentNode)];
        };

        // format-number() function - XSLT specific
        // Signature: format-number(context, number, format, decimalFormatName?)
        functions['format-number'] = (_context: XPathContext, number: any, format: any, decimalFormatName?: any) => {
            const settings = this.findDecimalFormat(exprContext, decimalFormatName);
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
            const name = String(elementName);

            // List of supported XSLT 1.0 elements
            const xsltElements = [
                'xsl:apply-imports',
                'xsl:apply-templates',
                'xsl:attribute',
                'xsl:attribute-set',
                'xsl:call-template',
                'xsl:choose',
                'xsl:comment',
                'xsl:copy',
                'xsl:copy-of',
                'xsl:decimal-format',
                'xsl:element',
                'xsl:fallback',
                'xsl:for-each',
                'xsl:if',
                'xsl:import',
                'xsl:include',
                'xsl:key',
                'xsl:message',
                'xsl:namespace-alias',
                'xsl:number',
                'xsl:otherwise',
                'xsl:output',
                'xsl:param',
                'xsl:preserve-space',
                'xsl:processing-instruction',
                'xsl:sort',
                'xsl:strip-space',
                'xsl:stylesheet',
                'xsl:template',
                'xsl:text',
                'xsl:transform',
                'xsl:value-of',
                'xsl:variable',
                'xsl:when',
                'xsl:with-param'
            ];

            // Handle with or without prefix
            const normalizedName = name.startsWith('xsl:') ? name : `xsl:${name}`;
            return xsltElements.indexOf(normalizedName) >= 0 || xsltElements.indexOf(name) >= 0;
        };

        // function-available() function - XSLT specific (Section 15)
        // Signature: function-available(context, functionName)
        functions['function-available'] = (_context: XPathContext, functionName: any) => {
            const name = String(functionName);

            // Core XPath 1.0 functions
            const xpathCoreFunctions = [
                'boolean', 'ceiling', 'concat', 'contains', 'count',
                'false', 'floor', 'id', 'lang', 'last', 'local-name',
                'name', 'namespace-uri', 'normalize-space', 'not', 'number',
                'position', 'round', 'starts-with', 'string', 'string-length',
                'substring', 'substring-after', 'substring-before', 'sum',
                'translate', 'true'
            ];

            // XSLT 1.0 additional functions
            const xsltFunctions = [
                'current', 'document', 'element-available', 'format-number',
                'function-available', 'generate-id', 'key', 'system-property',
                'unparsed-entity-uri'
            ];

            // Additional functions supported by this processor
            const additionalFunctions = [
                'matches', 'ends-with', 'xml-to-json', 'json-to-xml'
            ];

            const allFunctions = [...xpathCoreFunctions, ...xsltFunctions, ...additionalFunctions];
            return allFunctions.indexOf(name) >= 0;
        };

        // document() function - XSLT specific (Section 12.1)
        // Signature: document(context, uriOrNodeSet, baseNode?)
        // Note: This is a basic implementation. Full implementation requires document loading.
        functions.document = (_context: XPathContext, uriOrNodeSet: any, _baseNode?: any) => {
            const uri = Array.isArray(uriOrNodeSet)
                ? (uriOrNodeSet[0]?.textContent || String(uriOrNodeSet[0] || ''))
                : String(uriOrNodeSet || '');

            if (!uri) {
                // The empty string always refers to the stylesheet document itself,
                // regardless of whether a documentLoader is configured.
                const selfDocument = exprContext.stylesheetRoot ?? exprContext.root;
                return selfDocument ? [this.adaptXNode(selfDocument)] : [];
            }

            // Loading external documents requires a documentLoader to be configured.
            if (exprContext.documentLoader) {
                try {
                    const doc = exprContext.documentLoader(uri);
                    if (doc) {
                        return [this.adaptXNode(doc)];
                    }
                } catch (e) {
                    // Document loading failed, return empty node-set
                    const warn = exprContext.warningsCallback ?? console.warn;
                    warn(`document() failed to load: ${uri}`, e);
                }
            }

            // Return empty node-set if no document loader or loading failed
            return [];
        };

        // unparsed-entity-uri() function - XSLT specific (Section 12.4)
        // Signature: unparsed-entity-uri(context, entityName)
        // Note: only entities declared in the internal DTD subset are known. The URI is given
        // as it is written, since the location of the document is not known.
        functions['unparsed-entity-uri'] = (context: XPathContext, entityName: any) => {
            const name = this.toXPathString(entityName);

            // Check if unparsed entities are provided in context
            if (exprContext.unparsedEntities && exprContext.unparsedEntities[name]) {
                return exprContext.unparsedEntities[name];
            }

            // Return empty string if entity not found (per XSLT spec)
            const root = this.rootOf(context.node) as { doctype?: XDocumentType | null } | null;
            return root?.doctype?.unparsedEntities.get(name) ?? '';
        };

        // Add user-defined XSLT functions (xsl:function)
        // Search up the parent chain to find userDefinedFunctions
        let ctx: ExprContext | undefined = exprContext;
        while (ctx) {
            if (ctx.userDefinedFunctions) {
                ctx.userDefinedFunctions.forEach((funcInfo, funcName) => {
                    if (!functions[funcName]) {
                        // Execute the function synchronously
                        functions[funcName] = (_context: XPathContext, ...args: any[]) => funcInfo.executor(exprContext, funcInfo.functionDef, args);
                    }
                });
                break;
            }
            ctx = ctx.parent;
        }

        return functions;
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
     * Finds the decimal format named by the third argument of format-number().
     * Without a name, it is the default one. An unknown name is an error (XSLT 1.0 §12.3).
     */
    private findDecimalFormat(exprContext: ExprContext, decimalFormatName?: any): XsltDecimalFormatSettings {
        // XSLT 3.0 also accepts an empty sequence for the default format.
        const isEmpty = Array.isArray(decimalFormatName) && decimalFormatName.length === 0;
        if (decimalFormatName === undefined || (isEmpty && exprContext.xsltVersion === '3.0')) {
            return exprContext.decimalFormatSettings;
        }

        const name = this.toXPathString(decimalFormatName);
        let expandedName = name;
        if (name.includes(':')) {
            const [prefix, localName] = name.split(':');
            expandedName = `{${exprContext.knownNamespaces[prefix] ?? ''}}${localName}`;
        }

        const settings = exprContext.namedDecimalFormats.get(expandedName);
        if (!settings) {
            throw new Error(`format-number(): there is no <xsl:decimal-format> named "${name}".`);
        }
        return settings;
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
     * Wrap XPath result in appropriate NodeValue type.
     */
    wrapResult(result: XPathResult, exprContext: ExprContext): NodeValue {
        if (result === null || result === undefined) {
            return new NodeSetValue([]);
        }

        if (Array.isArray(result)) {
            // Node set - nodes are already XNodes (we use them directly)
            // But we must distinguish between node-set and sequence of other items.
            // If it's a sequence of nodes, we treat it as NodeSetValue.
            const nodes = result.map(node => this.xPathNodeToXNode(node)).filter(n => n !== null) as XNode[];

            // If we have nodes OR it's an empty sequence, default to NodeSetValue for backward compatibility
            // In XPath 1.0, everything was a node-set (or primitive).
            if (nodes.length > 0 || result.length === 0) {
                return new NodeSetValue(nodes);
            }

            // If it's a sequence of non-nodes, we should ideally have a SequenceValue.
            // For now, let's treat it as a StringValue joined by space (common XSLT 2.0 behavior for sequences in some contexts)
            // or just take the first item's string value.
            return new StringValue(result.map(item => String(item)).join(' '));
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

    /**
     * Clear any internal state if needed.
     */
    clearCache() {
        // No caches to clear now that we use XNodes directly
    }
}
