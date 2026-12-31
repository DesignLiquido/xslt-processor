// Copyright 2023-2026 Design Liquido
// Copyright 2018 Johannes Wilm
// Copyright 2005 Google Inc.
// All Rights Reserved
//
// Original author: Steffen Meschkat <mesch@google.com>

import { convertToSequenceType } from './sequence-type';
import { Task, runTask } from './task';
import { copyDocument, createWhitespaceStripper, isWhitespaceText, WhitespaceRule } from './whitespace';
import {
    XDocument,
    XNode,
    XmlParser,
    domAppendChild,
    domCreateCDATASection,
    domCreateComment,
    domCreateDocumentFragment,
    domCreateProcessingInstruction,
    domCreateTextNode,
    domGetAttributeValue,
    domSetAttribute,
    isNamespaceDeclaration,
    xmlGetAttribute,
    xmlTransformedText,
    xmlToJson,
    detectAdaptiveOutputFormat,
    XmlOutputOptions,
    xmlValue,
    xmlValueLegacyBehavior
} from '../dom';
import { ExprContext, XPath, MatchResolver, SortKeyDefinition, XsltKey } from '../xpath';

import {
    DOM_ATTRIBUTE_NODE,
    DOM_CDATA_SECTION_NODE,
    DOM_COMMENT_NODE,
    DOM_DOCUMENT_FRAGMENT_NODE,
    DOM_DOCUMENT_NODE,
    DOM_ELEMENT_NODE,
    DOM_NAMESPACE_NODE,
    DOM_PROCESSING_INSTRUCTION_NODE,
    DOM_TEXT_NODE
} from '../constants';

import { StringValue, NodeSetValue, NodeValue, NumberValue, BooleanValue } from '../xpath/values';
import { getDefaultElementNamespace, matchesNamePattern } from '../xpath/namespaces';
import { extractLocalName, XML_NAMESPACE } from '../xpath/lib/src/expressions/node-utils';
import { getMapKeys, toJsonValue } from '../xpath/item-json';
import { ItemNode, atomicToString, unwrapItem } from '../xpath/item-node';
import { XsltDecimalFormatSettings, XsltOptions } from './types';
import {
    PackageRegistry,
    XsltPackageInterface,
    PackageComponentInterface,
    UsedPackageInterface,
    ComponentVisibility,
    ComponentType,
    ModeProperties,
    makeComponentKey,
    isComponentVisible,
    canOverrideComponent
} from './package-system';
import {
    StreamingProcessor,
    StreamingChildProcessor
} from './streaming';
import {
    isItemPattern,
    matchesItemPattern,
    collectAndExpandTemplates,
    nodeMatchesPattern,
    expandModeName,
    findNextRules,
    matchesMode,
    resolveMode,
    selectBestTemplate,
    emitConflictWarning
} from './functions';

import {
    AccumulatorDefinition,
    AccumulatorRule,
    AccumulatorState,
    AccumulatorRegistry
} from './xslt-accumulator';
import { TemplatePriorityInterface, TemplateSelectionResultInterface } from './template-mechanics';
import { XPathDynamicError } from '../xpath/lib/src/errors';
import { createRegex } from '../xpath/lib/src/expressions/regex-parser';
import { resolveUri } from './uri';
import { classifyFormatCharacters, formatNumberWithToken, NumberFormatOptions } from './numbering';

/**
 * A stylesheet level (XSLT 2.0 section 3.10.3): a stylesheet module together with
 * the modules it includes. All its declarations have the same import precedence.
 */
interface StylesheetLevel {
    /** Import precedence: 0 for the main stylesheet, negative for imported ones. */
    importPrecedence: number;
    /**
     * The lowest precedence among the levels imported by this one, directly or not.
     * Equal to `importPrecedence` if this level doesn't import anything.
     */
    lowestImportedPrecedence: number;
    /** Root elements of the module and of the ones it includes. */
    roots: XNode[];
    /** Top-level nodes in document order. Each `xsl:include` is replaced by what it includes. */
    declarations: XNode[];
    /** Top-level `xsl:template` elements in document order. */
    templates: XNode[];
}

/**
 * A main stylesheet with everything it imports and includes.
 */
interface StylesheetTree {
    /** Stylesheet levels, from the lowest to the highest import precedence. */
    levels: StylesheetLevel[];
    /** The `xsl:decimal-format` declarations by expanded name, which is empty for the default one. */
    decimalFormats?: Map<string, XsltDecimalFormatSettings>;
    /** The character maps by expanded name, with the ones that they use. */
    characterMaps?: Map<string, Map<string, string>>;
    /** The context of the static expressions, such as `use-when`, with the static variables declared so far. */
    staticContext: ExprContext;
}

/**
 * Context information about a currently executing template.
 * Used by apply-imports to find the next lower-precedence template.
 */
interface CurrentTemplateContext {
    /** The template XNode being executed */
    template: XNode;
    /** The template rule, which is one alternative of the match pattern of the template */
    rule: TemplatePriorityInterface;
    /** The current mode (null for default mode) */
    mode: string | null;
    /** The node for which the template was chosen */
    node: XNode;
}

/**
 * The main class for XSL-T processing.
 *
 * References:
 *
 * [XSLT 1.0] XSL Transformations (XSLT) Version 1.0
 * <https://www.w3.org/TR/1999/REC-xslt-19991116>.
 *
 * [XSLT 2.0] XSL Transformations (XSLT) Version 2.0
 * <https://www.w3.org/TR/xslt20/>.
 *
 * [XSLT 3.0] XSL Transformations (XSLT) Version 3.0
 * <https://www.w3.org/TR/xslt-30/>.
 *
 * [ECMA] ECMAScript Language Specification
 * <http://www.ecma-international.org/publications/standards/Ecma-262.htm>.
 *
 * The XSL processor API has one entry point: the async function
 * `xsltProcess()`. It receives as arguments the input XML document
 * and the XSL-T stylesheet document (both as `XDocument` instances),
 * and returns the transformed output as a string (XML, HTML, JSON,
 * or plain text depending on the output method).
 *
 * NOTE: Strictly speaking, XSL-T processing according to the specification
 * is defined as operation on text documents, not as operation on DOM
 * trees. This implementation operates on an internal DOM representation,
 * complemented by an XML parser and serializer to be complete. Those two
 * are found in the `dom` folder.
 */
export class Xslt {
    xPath: XPath;
    xmlParser: XmlParser;
    matchResolver: MatchResolver;
    options: XsltOptions;
    warningsCallback: (...args: any[]) => void;

    /**
     * Custom fetch function for loading external resources (e.g. xsl:import, xsl:include).
     * Takes a URI and returns the fetched content as a string.
     * Defaults to using the global `fetch` API.
     */
    fetchFunction: (uri: string) => Promise<string>;

    /**
     * Loader used by the `document()`, `doc()` and `doc-available()` XPath functions to
     * resolve external document URIs. See {@link XsltOptions.documentLoader}.
     */
    documentLoader?: (uri: string) => XNode | null;

    /**
     * Loader used by the `collection()` XPath function.
     * See {@link XsltOptions.collectionLoader}.
     */
    collectionLoader?: (uri?: string) => XNode[] | null;

    /**
     * Loader used by the `unparsed-text()` and `unparsed-text-available()` XPath functions.
     * See {@link XsltOptions.textLoader}.
     */
    textLoader?: (uri: string, encoding?: string) => string | null;

    outputDocument: XDocument;
    outputMethod: 'xml' | 'html' | 'text' | 'name' | 'xhtml' | 'json' | 'adaptive';
    /** Whether neither `xsl:output` nor the options have the output method. */
    private isDefaultOutputMethod: boolean;
    outputVersion: string;
    outputIndent: boolean;
    itemSeparator: string;

    /** The `xsl:analyze-string` elements whose `regex` already had a warning about its braces. */
    private regexesWithWarning: WeakSet<XNode> = new WeakSet();

    /** The `xsl:break` and `xsl:next-iteration` elements whose position was already checked. */
    private lastInstructions: WeakSet<XNode> = new WeakSet();

    /** The `on-no-match` of the declared modes, by expanded name, which is empty for the unnamed mode. */
    private onNoMatch: Map<string, string> = new Map();

    /** The fragments that `createSequenceFragment` created. */
    private sequenceFragments: WeakSet<XNode> = new WeakSet();

    /** The items that gave the text nodes written by `writeItem`. */
    private writtenItems: WeakMap<XNode, ItemNode> = new WeakMap();

    /** The attributes of `xsl:output` that are only used to serialize the result. */
    private outputProperties: Partial<XmlOutputOptions> = {};
    version: string;
    firstTemplateRan: boolean;

    /**
     * Forwards-compatible processing mode (XSLT 1.0 Section 2.5).
     * When true, the processor is running a stylesheet with version > 1.0.
     * In this mode:
     * - Unknown top-level elements are silently ignored
     * - Unknown XSLT instructions use xsl:fallback if available, otherwise are an error
     * - Unknown attributes on XSLT elements are ignored
     */
    forwardsCompatible: boolean;

    /**
     * Namespace aliases from xsl:namespace-alias declarations.
     * Maps stylesheet namespace prefixes to result namespace prefixes.
     */
    namespaceAliases: Map<string, string>;

    /**
     * Set of supported extension element namespaces.
     * Processors can register custom extension namespaces here.
     * Currently only XSLT namespace is auto-registered.
     */
    supportedExtensions: Set<string>;

    /**
     * Map of attribute sets defined in the stylesheet.
     * Keys are attribute set names, values are arrays of xsl:attribute nodes.
     */
    attributeSets: Map<string, XNode[]>;

    /**
     * Map of user-defined functions from xsl:function declarations.
     * Keys are QNames (namespace:localname), values are the function definition nodes.
     */
    userDefinedFunctions: Map<string, XNode>;

    /**
     * Result documents created by xsl:result-document.
     * Keys are the href URIs, values are the serialized output strings.
     */
    resultDocuments: Map<string, string>;

    /**
     * The stylesheet tree each module belongs to, by the root element of the module.
     * An instruction finds the declarations visible to it from its own document.
     */
    private stylesheetTrees: WeakMap<XNode, StylesheetTree> = new WeakMap();

    /**
     * The stylesheet level each template was declared in, which gives its import precedence.
     */
    private templateLevels: Map<XNode, StylesheetLevel> = new Map();

    /**
     * Stack of currently executing templates with their metadata.
     * Used by apply-imports to determine which template called it.
     */
    private currentTemplateStack: CurrentTemplateContext[] = [];

        /**
         * Package registry for XSLT 3.0 package system.
         * Manages loaded packages and their components.
         */
        private packageRegistry: PackageRegistry = new PackageRegistry();

        /**
         * Callback for loading external packages.
         * Called when a package is not found in the registry.
         */
        private packageLoader?: (uri: string, version?: string) => Promise<XNode | null>;

        /**
         * Current package being processed (for XSLT 3.0).
         * null if processing a non-package stylesheet.
         */
        private currentPackage: XsltPackageInterface | null = null;

        /**
         * Current override context (for XSLT 3.0 xsl:original).
         * Tracks the original component when executing an override.
         */
        private currentOverrideContext: PackageComponentInterface | null = null;

        /**
         * Accumulator registry for XSLT 3.0 accumulators.
         * Stores accumulator definitions and current state during processing.
         */
        private accumulatorRegistry: AccumulatorRegistry = new AccumulatorRegistry();

    /**
     * Streaming processor for XSLT 3.0 streaming processing.
     * Encapsulates streaming context, copy management, and merge coordination.
     */
    private streamingProcessor: StreamingProcessor;

    constructor(
        options: Partial<XsltOptions> = {
            cData: true,
            escape: true,
            selfClosingTags: true,
            parameters: []
        }
    ) {
        this.xPath = new XPath();
        this.xmlParser = new XmlParser();
        this.matchResolver = new MatchResolver();
        this.options = {
            cData: options.cData !== false,
            escape: options.escape !== false,
            selfClosingTags: options.selfClosingTags !== false,
            outputMethod: options.outputMethod,
            stylesheetUri: options.stylesheetUri,
            parameters: options.parameters || [],
            stripWhitespaceOutput: options.stripWhitespaceOutput === true
        };
        this.resetOutputProperties();
        this.namespaceAliases = new Map();
        this.supportedExtensions = new Set(['http://www.w3.org/1999/XSL/Transform']);
        this.attributeSets = new Map();
        this.userDefinedFunctions = new Map();
        this.resultDocuments = new Map();
        this.firstTemplateRan = false;
        this.forwardsCompatible = false;
        this.warningsCallback = console.warn.bind(console);
        this.fetchFunction = options.fetchFunction || (async (uri: string) => {
            const globalFetch =
                typeof globalThis !== 'undefined' && typeof(globalThis as any).fetch === 'function'
                    ? (globalThis as any).fetch
                    : null;

            if (!globalFetch) {
                throw new Error(
                    'No global fetch implementation available. ' +
                    'Please provide options.fetchFunction or use a runtime that exposes globalThis.fetch.'
                );
            }

            const response = await globalFetch(uri);
            if (!response.ok) {
                // HTTP/2 responses have no status text.
                const status = `${response.status} ${response.statusText}`.trim();
                throw new Error(`Could not load "${uri}": the server answered with HTTP status ${status}.`);
            }

            return response.text();
        });
        this.documentLoader = options.documentLoader;
        this.collectionLoader = options.collectionLoader;
        this.textLoader = options.textLoader;
        this.streamingProcessor = new StreamingProcessor({
            xPath: this.xPath,
            version: ''
        });
    }

    /**
     * The exported entry point of the XSL-T processor.
     * @param xmlDoc The input document root, as DOM node.
     * @param stylesheet The stylesheet document root, as DOM node.
     * @returns the processed document, as XML text in a string, JSON string if outputMethod is 'json', or text if outputMethod is 'text' or 'adaptive' (with text content).
     */
    async xsltProcess(xmlDoc: XDocument, stylesheet: XDocument) {
        const outputDocument = await this.xsltProcessToDocument(xmlDoc, stylesheet);

        // Handle JSON output format
        if (this.outputMethod === 'json') {
            return this.serializeJson(outputDocument);
        }

        // Handle adaptive output format
        this.outputMethod = this.resolveOutputMethod(outputDocument);
        let outputMethod = this.outputMethod;
        if (this.outputMethod === 'adaptive') {
            outputMethod = detectAdaptiveOutputFormat(outputDocument);
        }

        // Support HTML5 output (method="html" version="5.0")
        // Keep method as 'html' for serialization, but track version for HTML5-specific handling
        let serializationMethod = outputMethod;
        if (outputMethod === 'html' && this.outputVersion === '5.0') {
            // HTML5 uses method="html" with version="5.0"
            serializationMethod = 'html';
        }

        const transformedOutputXml: string = xmlTransformedText(outputDocument, {
            cData: this.options.cData,
            escape: this.options.escape,
            selfClosingTags: this.options.selfClosingTags,
            outputMethod: serializationMethod as 'xml' | 'html' | 'text' | 'xhtml',
            outputVersion: this.outputVersion,
            itemSeparator: this.itemSeparator,
            indent: this.outputIndent,
            stripWhitespaceOutput: this.options.stripWhitespaceOutput,
            ...this.outputProperties
        });

        return transformedOutputXml;
    }

    /**
     * Writes a result as JSON. The result may be a map or an array instead of a document.
     * @param result The result.
     */
    private serializeJson(result: XDocument): string {
        const items = this.getItems(result);
        return items.some((item) => this.isMapOrArray(item))
            ? JSON.stringify(toJsonValue(items, true))
            : xmlToJson(result);
    }

    /**
     * Processes the XSLT transformation and returns the output as an XDocument
     * instead of a serialized string. This is useful for:
     * - Working with the result tree programmatically
     * - Converting to a different DOM representation (e.g., React elements)
     * - Using browser-native serialization (XMLSerializer) if desired
     *
     * @param xmlDoc The input document root, as DOM node.
     * @param stylesheet The stylesheet document root, as DOM node.
     * @returns The processed document as an XDocument tree.
     */
    async xsltProcessToDocument(xmlDoc: XDocument, stylesheet: XDocument): Promise<XDocument> {
        const outputDocument = new XDocument();
        // XPath finds copies of HTML elements without a prefix, as in the HTML document
        outputDocument.contentType = xmlDoc.contentType ?? null;
        this.outputDocument = outputDocument;
        // The previous transformation of this instance may have used other values.
        this.resetOutputProperties();
        this.onNoMatch.clear();
        this.version = '';
        this.forwardsCompatible = false;
        // Elements are removed by `use-when`, but not from the document of the caller.
        if (stylesheet.documentElement && this.hasUseWhen(stylesheet.documentElement)) {
            stylesheet = copyDocument(stylesheet);
        }
        const expressionContext = new ExprContext([xmlDoc]);
        expressionContext.warningsCallback = this.warningsCallback;
        expressionContext.stylesheetRoot = stylesheet;
        expressionContext.documentLoader = this.documentLoader;
        expressionContext.collectionLoader = this.collectionLoader;
        expressionContext.textLoader = this.textLoader;
        expressionContext.findDecimalFormat = this.findDecimalFormat.bind(this);
        expressionContext.stylesheetUri = this.options.stylesheetUri;

        if (this.options.parameters.length > 0) {
            for (const parameter of this.options.parameters) {
                expressionContext.setVariable(parameter.name, this.toNodeValue(parameter.value));
            }
        }

        const root = stylesheet.documentElement as XNode | null;
        if (root && !this.isXsltElement(root)) {
            const version = this.getSimplifiedStylesheetVersion(root);
            if (version !== null) {
                this.setStylesheetVersion(version, expressionContext);
            }
            this.registerNamespaces([root], expressionContext);
            if (!this.applyUseWhen(root, this.createStaticContext(version))) {
                return outputDocument;
            }
        }

        await this.xsltProcessStylesheet(expressionContext, stylesheet, this.outputDocument);

        return outputDocument;
    }

    /**
     * Processes the stylesheet document. This is the part of a transformation that waits, for
     * the stylesheet modules and packages that are loaded. The instructions don't wait.
     * @param context The context, with the source document.
     * @param stylesheet The stylesheet document.
     * @param output The output.
     */
    private async xsltProcessStylesheet(context: ExprContext, stylesheet: XNode, output: XNode): Promise<void> {
        const nodes = stylesheet.nodeType === DOM_DOCUMENT_NODE ? stylesheet.childNodes : [stylesheet];
        const stylesheetContext = context.clone();
        for (const node of nodes) {
            const isStylesheet = node.nodeType === DOM_ELEMENT_NODE &&
                (this.isXsltElement(node, 'stylesheet') || this.isXsltElement(node, 'transform'));
            const isPackage = node.nodeType === DOM_ELEMENT_NODE && this.isXsltElement(node, 'package');
            if (isStylesheet || isPackage) {
                stylesheetContext.instruction = node;
                await(isPackage
                    ? this.xsltPackage(stylesheetContext, node, output)
                    : this.xsltTransformOrStylesheet(stylesheetContext, node, output));
            } else {
                runTask(this.xsltProcessContext(stylesheetContext, node, output));
            }
        }
    }

    /**
     * The main entry point of the XSL-T processor, as explained on the top of the file.
     * @param context The input document root, as XPath `ExprContext`.
     * @param template The stylesheet document root, as DOM node.
     * @param output If set, the output where the transformation should occur.
     */
    protected *xsltProcessContext(context: ExprContext, template: XNode, output?: XNode): Task {
        if (!context.warningsCallback) {
            context.warningsCallback = this.warningsCallback;
        }
        // The expressions of a text value template belong to the element around it.
        context.instruction = template.nodeType === DOM_ELEMENT_NODE ? template : template.parentNode;
        if (!this.isXsltElement(template)) {
            // Check if this is an unsupported extension element
            if (
                template.nodeType === DOM_ELEMENT_NODE &&
                !this.isExtensionElementSupported(template)
            ) {
                // This is an extension element - handle with fallback support
                yield this.xsltExtensionElement(context, template, output);
            } else {
                // Regular literal result element
                yield this.xsltPassThrough(context, template, output);
            }
        } else {
            let node: XNode,
                select: any,
                value: any,
                nodes: XNode[];
            switch (template.localName) {
                case 'apply-imports':
                    yield this.xsltApplyImports(context, template, output);
                    break;
                case 'apply-templates':
                    yield this.xsltApplyTemplates(context, template, output);
                    break;
                case 'assert':
                    yield this.xsltAssert(context, template);
                    break;
                case 'analyze-string':
                    yield this.xsltAnalyzeString(context, template, output);
                    break;
                case 'attribute':
                    yield this.xsltAttribute(context, template, output);
                    break;
                case 'attribute-set':
                    // attribute-set declarations are processed during stylesheet initialization
                    // in collectAttributeSets(). This case is skipped.
                    break;
                case 'break':
                    yield this.xsltBreak(context, template, output);
                    break;
                case 'call-template':
                    yield this.xsltCallTemplate(context, template, output);
                    break;
                case 'character-map':
                    // Already collected. See `collectCharacterMaps`.
                    if (!this.supportsCharacterMaps()) {
                        yield this.xsltUnknownInstruction(context, template, output);
                    }
                    break;
                case 'choose':
                    yield this.xsltChoose(context, template, output);
                    break;
                case 'comment':
                    yield this.xsltComment(context, template, output);
                    break;
                case 'copy':
                    node = context.nodeList[context.position];
                    if (node.nodeType === DOM_DOCUMENT_NODE || node.nodeType === DOM_DOCUMENT_FRAGMENT_NODE) {
                        // The result has its own root node, so only the content is used (XSLT 1.0 section 7.5).
                        yield this.xsltChildNodes(context, template, output);
                        break;
                    }
                    node = this.xsltCopy(
                        output || this.outputDocument,
                        node,
                        this.isYes(xmlGetAttribute(template, 'copy-namespaces') ?? 'yes')
                    );
                    if (node) {
                        yield this.applyAttributeSets(context, node, xmlGetAttribute(template, 'use-attribute-sets'));
                        yield this.xsltChildNodes(context, template, node);
                    }
                    break;
                case 'copy-of':
                    select = xmlGetAttribute(template, 'select');
                    this.writeItems(
                        context,
                        select,
                        output || this.outputDocument,
                        this.isYes(xmlGetAttribute(template, 'copy-namespaces') ?? 'yes'),
                        true
                    );
                    break;
                case 'accumulator':
                    this.xsltAccumulator(context, template);
                    break;
                case 'accumulator-rule':
                    // xsl:accumulator-rule is handled inside xsltAccumulator.
                    throw new Error(`<xsl:accumulator-rule> must be a child of <xsl:accumulator>.`);
                case 'decimal-format':
                    this.xsltDecimalFormat(context, template);
                    break;
                case 'evaluate':
                    this.xsltEvaluate(context, template, output);
                    break;
                case 'element':
                    yield this.xsltElement(context, template, output);
                    break;
                case 'fallback':
                    // An unknown instruction runs its `xsl:fallback` children by itself. In an
                    // instruction that is supported, they do nothing (XSLT 1.0 section 15).
                    if (!template.parentNode?.namespaceUri && !this.isXsltElement(template.parentNode)) {
                        throw new Error(
                            '<xsl:fallback> must be a direct child of an extension element'
                        );
                    }
                    break;
                case 'for-each':
                    yield this.xsltForEach(context, template, output);
                    break;
                case 'for-each-group':
                    yield this.xsltForEachGroup(context, template, output);
                    break;
                case 'function':
                    // xsl:function is collected during stylesheet initialization
                    // and not executed during template processing
                    this.xsltFunction(template);
                    break;
                case 'iterate':
                    yield this.xsltIterate(context, template, output);
                    break;
                case 'try':
                    yield this.xsltTry(context, template, output);
                    break;
                case 'if':
                    yield this.xsltIf(context, template, output);
                    break;
                case 'import':
                case 'include':
                    // Both are resolved in loadStylesheetTree, before any declaration is processed.
                    throw new Error(`<xsl:${template.localName}> must be a child of <xsl:stylesheet> or <xsl:transform>.`);
                case 'key':
                    this.xsltKey(context, template);
                    break;
                case 'matching-substring':
                    // xsl:matching-substring is handled inside xsltAnalyzeString.
                    throw new Error(`<xsl:matching-substring> must be a child of <xsl:analyze-string>.`);
                case 'message':
                    yield this.xsltMessage(context, template);
                    break;
                case 'namespace':
                    yield this.xsltNamespace(context, template, output);
                    break;
                case 'namespace-alias':
                    this.xsltNamespaceAlias(template);
                    break;
                case 'non-matching-substring':
                    // xsl:non-matching-substring is handled inside xsltAnalyzeString.
                    throw new Error(`<xsl:non-matching-substring> must be a child of <xsl:analyze-string>.`);
                case 'on-empty':
                    // xsl:on-empty is handled inside xsltConditionalContent, and by the instructions that go through sequences.
                    throw new Error(`<xsl:on-empty> is not allowed inside this instruction.`);
                case 'on-non-empty':
                    // xsl:on-non-empty is handled inside xsltConditionalContent, and by the instructions that go through sequences.
                    throw new Error(`<xsl:on-non-empty> is not allowed inside this instruction.`);
                case 'next-iteration':
                    yield this.xsltNextIteration(context, template);
                    break;
                case 'next-match':
                    yield this.xsltNextMatch(context, template, output);
                    break;
                case 'document':
                    if (this.isXslt10(context)) {
                        yield this.xsltUnknownInstruction(context, template, output);
                    } else {
                        yield this.xsltDocument(context, template, output);
                    }
                    break;
                case 'number':
                    this.xsltNumber(context, template, output);
                    break;
                case 'otherwise':
                    // xsl:otherwise is handled inside xsltChoose. If we reach here,
                    // it means the element was used outside of xsl:choose.
                    throw new Error(`<xsl:otherwise> must be a child of <xsl:choose>.`);
                case 'output':
                    this.xsltOutput(template);
                    break;
                    case 'package':
                        throw new Error('<xsl:package> must be the document element of a stylesheet.');
                    case 'use-package':
                        throw new Error('<xsl:use-package> can only appear as a child of <xsl:package>.');
                    case 'expose':
                        this.xsltExpose(context, template);
                        break;
                    case 'accept':
                        this.xsltAccept(context, template);
                        break;
                    case 'override':
                        this.xsltOverride(context, template, output);
                        break;
                    case 'original':
                        yield this.xsltOriginal(context, template, output);
                        break;
                case 'param':
                    yield this.xsltVariable(context, template, false);
                    break;
                case 'preserve-space':
                    // Already applied to the source documents. See `collectWhitespaceRules`.
                    break;
                case 'perform-sort':
                    yield this.xsltPerformSort(context, template, output);
                    break;
                case 'processing-instruction':
                    yield this.xsltProcessingInstruction(context, template, output);
                    break;
                case 'result-document':
                    yield this.xsltResultDocument(context, template);
                    break;
                case 'sequence':
                    yield this.xsltSequence(context, template, output);
                    break;
                case 'sort':
                    this.xsltSort(context, template);
                    break;
                case 'strip-space':
                    // Already applied to the source documents. See `collectWhitespaceRules`.
                    break;
                case 'stylesheet':
                case 'transform':
                    throw new Error(`<xsl:${template.localName}> must be the document element of a stylesheet.`);
                case 'stream':
                    this.xsltStream(context, template, output);
                    break;
                case 'fork':
                    this.xsltFork(context, template, output);
                    break;
                case 'merge':
                    this.xsltMerge(context, template, output);
                    break;
                case 'mode':
                    // xsl:mode declaration (XSLT 3.0)
                    if (this.currentPackage) {
                        this.xsltMode(context, template);
                    }
                    break;
                case 'template':
                    yield this.xsltTemplate(context, template, output);
                    break;
                case 'text':
                    this.xsltText(context, template, output);
                    break;
                case 'value-of':
                    yield this.xsltValueOf(context, template, output);
                    break;
                case 'variable':
                    yield this.xsltVariable(context, template, true);
                    break;
                case 'when':
                    // xsl:when is handled inside xsltChoose. If we reach here,
                    // it means the element was used outside of xsl:choose.
                    throw new Error(`<xsl:when> must be a child of <xsl:choose>.`);
                case 'map':
                    yield this.xsltMap(context, template, output);
                    break;
                case 'map-entry':
                    yield this.xsltMapEntry(context, template, output);
                    break;
                case 'where-populated':
                    yield this.xsltWherePopulated(context, template, output);
                    break;
                case 'with-param':
                    // xsl:with-param is handled inside xsltWithParam called from
                    // xsltCallTemplate and xsltApplyTemplates. If we reach here,
                    // it means the element was used outside of those contexts.
                    throw new Error(`<xsl:with-param> must be a child of <xsl:call-template> or <xsl:apply-templates>.`);
                default:
                    // Unknown XSLT element - handle according to forwards-compatible mode (Section 2.5)
                    yield this.xsltUnknownInstruction(context, template, output);
            }
        }
    }

    /**
     * Handle unknown XSLT instructions per XSLT 1.0 Section 2.5 (Forwards-Compatible Processing).
     *
     * The `xsl:fallback` children of the instruction are executed. Without them, or if
     * the stylesheet version is 1.0, the unknown instruction is an error.
     *
     * An unknown top-level element is ignored in forwards-compatible mode (a version
     * other than 1.0, 2.0 and 3.0), and is an error otherwise.
     *
     * @param context The Expression Context
     * @param template The unknown XSLT instruction element
     * @param output The output node
     */
    protected *xsltUnknownInstruction(context: ExprContext, template: XNode, output?: XNode): Task {
        const elementName = `xsl:${template.localName}`;

        const version = this.forwardsCompatible ? this.version : context.xsltVersion || '1.0';
        const parent = template.parentNode;
        const isTopLevel = this.isXsltElement(parent, 'stylesheet') || this.isXsltElement(parent, 'transform');

        if (isTopLevel && this.forwardsCompatible) {
            return;
        }

        if (!isTopLevel && version !== '1.0') {
            const fallbacks = this.getFallbackElements(template);
            if (fallbacks.length > 0) {
                yield this.executeFallbacks(context, fallbacks, output);
                return;
            }
        }

        const advice = isTopLevel
            ? ''
            : version === '1.0'
                ? ' If this is a future XSLT version feature, use version="2.0" or higher, ' +
                  'and add an <xsl:fallback> child to it to define what to do instead.'
                : ' Add an <xsl:fallback> child to it to define what to do instead.';
        throw new Error(
            `Unknown XSLT instruction: <${elementName}>. This element is not supported in XSLT ${version}.${advice}`
        );
    }

    /**
     * Implements `xsl:apply-templates`.
     * @param context The Expression Context.
     * @param template The template.
     * @param output The output. Only used if there's no corresponding output node already defined.
     * @protected
     */
    protected *xsltApplyTemplates(context: ExprContext, template: XNode, output?: XNode): Task {
        const select = xmlGetAttribute(template, 'select');
        const nodes: XNode[] = select
        ? this.xPath.xPathEvalItems(select, context)
        : this.getChildNodesToProcess(context.nodeList[context.position]);

        const onEmpty = this.findConditionalChild(template, 'on-empty');
        const onNonEmpty = this.findConditionalChild(template, 'on-non-empty');

        if (nodes.length === 0) {
            if (onEmpty) {
                yield this.writeSelectOrContent(context.clone(), onEmpty, output, 'XTSE3185');
            }
            return;
        }

        if (onNonEmpty) {
            yield this.writeSelectOrContent(context.clone(), onNonEmpty, output, 'XTSE3185');
            return;
        }

        const currentTemplate = this.currentTemplateStack[this.currentTemplateStack.length - 1];
        const effectiveMode = resolveMode(template, currentTemplate?.mode ?? null);

        // Collect all templates with their priority metadata
        let expandedTemplates: TemplatePriorityInterface[] = this.collectTemplates(template, effectiveMode);

        // Also collect templates from accepted components in used packages
        expandedTemplates = expandedTemplates.concat(this.collectAcceptedTemplates(effectiveMode));

        // Honour <xsl:sort> children (XSLT 1.0 section 10): the selected nodes
        // are processed in sorted order, not document order. The sort keys may use
        // the variables of this template.
        const sortContext = context.clone(nodes);
        this.xsltSort(sortContext, template, context);

        // The templates executed for each selected node have the values of the
        // xsl:with-param elements, but not the variables of this template.
        const paramContext = yield this.xsltWithParam(context, template);
        yield this.applyTemplateRules(sortContext.nodeList, expandedTemplates, effectiveMode, paramContext, output);
    }

    /**
     * Executes, for each node of a list, the best template that matches it, or the built-in one.
     * @param nodes The nodes, in the order to process them.
     * @param templates The template rules of the mode.
     * @param mode The mode.
     * @param context The context, with the parameters for the templates.
     * @param output The output node.
     */
    private *applyTemplateRules(
        nodes: XNode[],
        templates: TemplatePriorityInterface[],
        mode: string | null,
        context: ExprContext,
        output?: XNode
    ): Task {
        for (let i = 0; i < nodes.length; ++i) {
            const node = nodes[i];
            const nodeContext = context.clone([node], 0);
            nodeContext.inApplyTemplates = true;

            const selection = selectBestTemplate(
                templates,
                nodeContext,
                this.matchResolver,
                this.xPath,
                this.warningsCallback
            );
            if (selection.hasConflict && !this.isTextNode(node)) {
                emitConflictWarning(selection, node, this.warningsCallback);
            }

            if (selection.selectedTemplate) {
                yield this.executeTemplateRule(
                    selection,
                    mode,
                    node,
                    this.createTemplateContext(context, nodes, i),
                    output
                );
            } else {
                yield this.executeBuiltInRule(node, templates, mode, context, output);
            }
        }
    }

    /**
     * Returns the nodes processed by `<xsl:apply-templates/>` without a `select`,
     * and by the built-in template for elements: the children of the given node.
     * Attributes are stored in `childNodes`, but they are not children.
     * @param node The parent node.
     * @returns The child nodes, in document order.
     */
    private getChildNodesToProcess(node: XNode): XNode[] {
        return node.childNodes.filter(
            (n: XNode) => n.nodeType !== DOM_ATTRIBUTE_NODE && n.nodeName !== '#dtd-section'
        );
    }

    /**
     * Creates the context in which the template chosen for a node is executed. The
     * list being processed is its current node list (XSLT 1.0 section 5.1), so
     * `position()` and `last()` refer to that list.
     * @param context The context to clone.
     * @param nodes The list of nodes being processed.
     * @param position The index of the current node in the list.
     * @returns The new context.
     */
    private createTemplateContext(context: ExprContext, nodes: XNode[], position: number): ExprContext {
        const templateContext = context.clone(nodes, position);
        templateContext.inApplyTemplates = true;
        return templateContext;
    }

    /**
     * Implements `xsl:apply-imports`.
     * Applies templates from imported stylesheets with the same match pattern and mode.
     * This enables template overriding where a template in an importing stylesheet
     * can call the overridden template from the imported stylesheet.
     * @param context The Expression Context.
     * @param template The apply-imports template node.
     * @param output The output node.
     */
    protected *xsltApplyImports(context: ExprContext, template: XNode, output?: XNode): Task {
        // Check if we're within a template execution
        if (this.currentTemplateStack.length === 0) {
            throw new Error('<xsl:apply-imports> can only be used within a template');
        }

        // Get the current executing template's context
        const currentTemplateContext = this.currentTemplateStack[this.currentTemplateStack.length - 1];
        const currentMode = currentTemplateContext.mode;
        const currentLevel = this.templateLevels.get(currentTemplateContext.template);
        if (!currentLevel) {
            return;
        }

        // Get current node
        const currentNode = context.nodeList[context.position];

        // Only the templates imported by the stylesheet level of the current template are
        // candidates, not every template with a lower import precedence (XSLT 1.0 section 5.6).
        const importedTemplates = this.collectTemplates(currentTemplateContext.template, currentMode).filter(
            (t) => t.importPrecedence >= currentLevel.lowestImportedPrecedence &&
                t.importPrecedence < currentLevel.importPrecedence
        );

        // Create a context for the current node to use with template selection
        const nodeContext = context.clone([currentNode], 0);

        const importedContext = yield this.xsltWithParam(context, template);

        // Select best matching template from imported stylesheets
        const selection = selectBestTemplate(
            importedTemplates,
            nodeContext,
            this.matchResolver,
            this.xPath,
            this.warningsCallback
        );

        if (selection.selectedTemplate) {
            yield this.executeTemplateRule(selection, currentMode, currentNode, importedContext, output);
        } else {
            // The built-in templates are treated as if they were imported (XSLT 1.0 section 2.7).
            const templates = this.collectTemplates(currentTemplateContext.template, currentMode);
            yield this.executeBuiltInRule(currentNode, templates, currentMode, importedContext, output);
        }
    }

    /**
     * Implements `xsl:next-match` (XSLT 2.0 section 6.7).
     * Applies to the current node the template rule that would have been chosen if the
     * current one, and those that come before it, didn't exist.
     * @param context The Expression Context.
     * @param template The next-match template node.
     * @param output The output node.
     */
    protected *xsltNextMatch(context: ExprContext, template: XNode, output?: XNode): Task {
        const current = this.currentTemplateStack[this.currentTemplateStack.length - 1];
        const currentNode = context.nodeList[context.position];
        // Instructions such as `xsl:for-each` change the current node, and leave no current rule.
        if (!current || current.node !== currentNode) {
            throw new Error(
                'XTDE0560: <xsl:next-match> can only be used within a template, for the node that the template matched.'
            );
        }

        const templates = this.collectTemplates(current.template, current.mode)
            .concat(this.collectAcceptedTemplates(current.mode));
        const nextRules = findNextRules(
            templates,
            current.rule,
            context.clone([currentNode], 0),
            this.matchResolver,
            this.xPath,
            this.warningsCallback
        );
        const nextContext = yield this.xsltWithParam(context, template);

        if (nextRules.length > 0) {
            const [rule] = nextRules;
            const selection = {
                selectedTemplate: rule.template,
                selectedRule: rule,
                originalComponent: rule.originalComponent
            };
            yield this.executeTemplateRule(selection, current.mode, currentNode, nextContext, output);
        } else {
            yield this.executeBuiltInRule(currentNode, templates, current.mode, nextContext, output);
        }
    }

    /**
     * Executes the template chosen for a node, which becomes the current template rule.
     * @param selection The chosen template.
     * @param mode The current mode.
     * @param node The node.
     * @param context The context to execute the template in.
     * @param output The output node.
     */
    private *executeTemplateRule(
        selection: Pick<TemplateSelectionResultInterface, 'selectedTemplate' | 'selectedRule' | 'originalComponent'>,
        mode: string | null,
        node: XNode,
        context: ExprContext,
        output?: XNode
    ): Task {
        const template = selection.selectedTemplate;
        this.currentTemplateStack.push({ template, rule: selection.selectedRule, mode, node });

        // Set override context if this is an overridden template
        const previousOverrideContext = this.currentOverrideContext;
        const overrideContext = selection.originalComponent || (template as any).__originalComponent;
        if (overrideContext) {
            this.currentOverrideContext = overrideContext;
        }

        try {
            yield this.executeTemplateBody(context, template, output);
        } finally {
            this.currentTemplateStack.pop();
            this.currentOverrideContext = previousOverrideContext;
        }
    }

    /**
     * Executes the content of a template. If it has `as`, the result is converted to that type
     * before it is written (XSLT 2.0 section 6.1).
     * @param context The context to execute the template in.
     * @param template The `xsl:template` element.
     * @param output The output node.
     */
    private *executeTemplateBody(context: ExprContext, template: XNode, output?: XNode): Task {
        if (!this.hasDeclaredType(template, context)) {
            yield this.xsltChildNodes(context, template, output);
            return;
        }

        const destination = output || this.outputDocument;
        const fragment = this.createOutputFragment(destination);
        this.sequenceFragments.add(fragment);
        yield this.xsltChildNodes(context, template, fragment);

        const items = this.getItems(fragment);
        const converted = this.convertToDeclaredType(items, template, context, 'XTTE0505');
        if (converted.length === items.length && converted.every((item, index) => item === items[index])) {
            // The items only had to be checked
            this.moveNodes(fragment, destination, () => true);
            return;
        }
        for (const item of converted) {
            this.writeItem(destination, this.xPath.createItemNode(item));
        }
    }

    /**
     * Executes the built-in template of a node, when no other template matches it. By default,
     * templates are applied to the children of an element or a document, and the text of a
     * text node or an attribute is copied (XSLT 1.0 section 5.8). The `on-no-match` attribute
     * of `xsl:mode` chooses another set of built-in templates (XSLT 3.0 section 6.7).
     * @param node The node.
     * @param templates The template rules to apply to its children.
     * @param mode The current mode.
     * @param context The context, with the parameters to pass on.
     * @param output The output node.
     */
    private *executeBuiltInRule(
        node: XNode,
        templates: TemplatePriorityInterface[],
        mode: string | null,
        context: ExprContext,
        output?: XNode
    ): Task {
        const onNoMatch = this.onNoMatch.get(mode ?? '') ?? 'text-only-copy';
        const isDocument = node.nodeType === DOM_DOCUMENT_NODE || node.nodeType === DOM_DOCUMENT_FRAGMENT_NODE;
        const isElement = node.nodeType === DOM_ELEMENT_NODE;
        const destination = output || this.outputDocument;

        switch (onNoMatch) {
            case 'fail':
                throw new XPathDynamicError(
                    'XTDE0555',
                    `No template matches the node "${node.nodeName}"${mode ? ` in the mode "${mode}"` : ''}.`
                );
            case 'deep-copy':
                this.xsltCopyOf(destination, node);
                return;
            case 'deep-skip':
                if (!isDocument) {
                    return;
                }
                break;
            case 'shallow-copy':
                if (!isDocument) {
                    output = this.xsltCopy(destination, node);
                }
                break;
            case 'text-only-copy':
                if (!isDocument && !isElement) {
                    const hasText = this.isTextNode(node) || node.nodeType === DOM_ATTRIBUTE_NODE;
                    if (hasText && output) {
                        this.appendText(node.nodeValue, output);
                    }
                    return;
                }
                break;
        }
        if (!isDocument && !isElement) {
            return;
        }

        // The built-in template passes its parameters on since XSLT 2.0 (section 6.6).
        // In XSLT 1.0, only tunnel parameters go through it.
        const isXslt1 = parseFloat(this.version || '1.0') < 2;
        const childContext = context.createTemplateScope(
            isXslt1 ? new Map() : context.passedParameters,
            context.tunnelParameters
        );
        if (isElement && (onNoMatch === 'shallow-copy' || onNoMatch === 'shallow-skip')) {
            const attributes = node.childNodes.filter(
                (child) => child.nodeType === DOM_ATTRIBUTE_NODE && !isNamespaceDeclaration(child)
            );
            yield this.applyTemplateRules(attributes, templates, mode, childContext, output);
        }
        yield this.applyTemplateRules(this.getChildNodesToProcess(node), templates, mode, childContext, output);
    }

    /**
     * Implements `xsl:attribute`.
     * @param context The Expression Context.
     * @param template The template.
     * @param output The output. Only used if there's no corresponding output node already defined.
     * @protected
     */
    protected *xsltAttribute(context: ExprContext, template: XNode, output?: XNode): Task {
        const [name, namespaceUri] = this.getCreatedName(context, template);
        const value = yield this.evaluateNodeText(context, template, 'XTSE0840', xmlValueLegacyBehavior);

        if (output) {
            this.writeAttribute(output, name, value, namespaceUri);
        }
    }

    /**
     * Gives the name and the namespace of the node that `xsl:element` or `xsl:attribute` creates.
     * Without a `namespace` attribute, the prefix is one of the stylesheet, and an element
     * without a prefix is in the default namespace (XSLT 2.0 sections 11.2 and 11.3).
     * @param context The expression context.
     * @param template The instruction.
     */
    private getCreatedName(context: ExprContext, template: XNode): [string, string | null] {
        const name = this.xsltAttributeValue(xmlGetAttribute(template, 'name'), context);
        const prefix = name.includes(':') ? name.split(':')[0] : null;
        if (prefix === 'xmlns' || name === 'xmlns') {
            return [name, null];
        }

        const isElement = this.isXsltElement(template, 'element');
        const namespace = xmlGetAttribute(template, 'namespace');
        if (namespace !== null && namespace !== undefined) {
            const uri = this.xsltAttributeValue(namespace, context);
            return uri ? [name, uri] : [extractLocalName(name), null];
        }
        if (prefix === 'xml') {
            return [name, XML_NAMESPACE];
        }

        const uri = prefix || isElement ? this.resolveNamespaceUriForPrefix(template, prefix) : null;
        if (prefix && !uri) {
            this.warningsCallback(`<${template.nodeName}>: the prefix of "${name}" is not declared.`);
        }
        return [name, uri || null];
    }

    /**
     * Writes an attribute, which replaces the one with the same name, and declares its
     * namespace if needed.
     * @param output The element, or a fragment.
     * @param name The name, with a prefix or not.
     * @param value The value.
     * @param namespaceUri The namespace, if any.
     */
    private writeAttribute(output: XNode, name: string, value: string, namespaceUri: string | null): void {
        const isXml = namespaceUri === XML_NAMESPACE;
        const isInNamespace = !!namespaceUri && !isXml;
        if (isInNamespace && output.nodeType === DOM_ELEMENT_NODE) {
            name = `${this.choosePrefix(output, name, namespaceUri)}:${extractLocalName(name)}`;
        }

        const localName = extractLocalName(name);
        const previous = output.childNodes.find(
            (node) => node.nodeType === DOM_ATTRIBUTE_NODE &&
                node.localName === localName &&
                (node.namespaceUri || null) === namespaceUri &&
                !isNamespaceDeclaration(node)
        );
        if (previous && namespaceUri) {
            previous.nodeValue = `${value}`;
            return;
        }

        domSetAttribute(output, name, value);
        if (namespaceUri) {
            output.childNodes.find(
                (node) => node.nodeType === DOM_ATTRIBUTE_NODE && node.nodeName === name
            ).namespaceUri = namespaceUri;
        }
        // A fragment has no declarations. They are written when the attribute is moved to an element.
        if (isInNamespace && output.nodeType === DOM_ELEMENT_NODE) {
            this.declareNamespace(output, output, name.split(':')[0], namespaceUri);
        }
    }

    /**
     * Chooses the prefix of an attribute in a namespace: its own, unless the element uses it
     * for another namespace. An attribute without one gets a prefix of the namespace, or a new one.
     */
    private choosePrefix(element: XNode, name: string, namespaceUri: string): string {
        const wanted = name.includes(':') ? name.split(':')[0] : null;
        const isUsed = element.prefix === wanted && element.namespaceUri !== namespaceUri;
        if (wanted && !isUsed && [namespaceUri, null].includes(domGetAttributeValue(element, `xmlns:${wanted}`))) {
            return wanted;
        }

        const namespaces = element.getNamespaceNodes();
        const declared = namespaces.find((node) => node.nodeName && node.nodeValue === namespaceUri);
        if (declared) {
            return declared.nodeName;
        }
        const prefixes = new Set(namespaces.map((node) => node.nodeName));
        let number = 0;
        while (prefixes.has(`ns${number}`)) {
            number++;
        }
        return `ns${number}`;
    }

    /**
     * Declares a namespace on an element, unless it is already declared around it.
     * @param element The element.
     * @param around The closest node that can have the declaration: the element, or its parent.
     * @param prefix The prefix, or null for the default namespace.
     * @param namespaceUri The namespace.
     */
    private declareNamespace(element: XNode, around: XNode, prefix: string | null, namespaceUri: string): void {
        const name = prefix ? `xmlns:${prefix}` : 'xmlns';
        if (namespaceUri !== XML_NAMESPACE && !this.isNamespaceDeclaredOnAncestor(around, name, namespaceUri)) {
            domSetAttribute(element, name, namespaceUri);
        }
    }

    /**
     * Implements `xsl:call-template`.
     * @param context The Expression Context.
     * @param template The template.
     * @param output The output, used when a fragment is passed by a previous step.
     */
    protected *xsltCallTemplate(context: ExprContext, template: XNode, output?: XNode): Task {
        const name = xmlGetAttribute(template, 'name');
        const top = template.ownerDocument.documentElement;

        const paramContext = yield this.xsltWithParam(context, template);

        // First, check for overridden named templates from used packages
        let foundTemplate: XNode | null = null;
        if (this.currentPackage) {
            this.currentPackage.usedPackages.forEach((usedPkg) => {
                usedPkg.acceptedComponents.forEach((component) => {
                    if (component.type === 'template' && component.name === name && component.isAccepted) {
                        // Check for override
                        const effectiveComponent = this.getEffectiveComponent(component);
                        foundTemplate = effectiveComponent.node;
                    }
                });
            });
        }

        // If found in accepted components (possibly overridden), use it
        if (foundTemplate) {
            yield this.executeTemplateBody(paramContext, foundTemplate, output);
            return;
        }

        // Otherwise, search the current stylesheet and the ones it imports or includes.
        // When more than one has a template with this name, the one with the highest
        // import precedence wins.
        const isWanted = (candidate: XNode) => domGetAttributeValue(candidate, 'name') === name;
        const levels = this.getStylesheetTree(template)?.levels ?? [];
        let bestTemplate: XNode | null = null;
        for (let i = levels.length - 1; i >= 0 && !bestTemplate; --i) {
            bestTemplate = levels[i].templates.find(isWanted) ?? null;
        }

        if (!bestTemplate) {
            // Templates of the used packages.
            bestTemplate = Array.from(this.templateLevels.keys()).find(isWanted) ?? null;
        }

        if (bestTemplate) {
            yield this.executeTemplateBody(paramContext, bestTemplate, output);
            return;
        }

        // Fallback: search direct children of the current stylesheet document element.
        // Covers cases where the template wasn't registered in `templateLevels`
        // (e.g. dynamically constructed documents outside the normal stylesheet flow).
        for (let i = 0; i < top.childNodes.length; ++i) {
            let childNode = top.childNodes[i];
            if (
                childNode.nodeType === DOM_ELEMENT_NODE &&
                this.isXsltElement(childNode, 'template') &&
                domGetAttributeValue(childNode, 'name') === name
            ) {
                yield this.executeTemplateBody(paramContext, childNode, output);
                break;
            }
        }
    }

    /**
     * Implements `xsl:choose`, its child nodes `xsl:when`, and
     * `xsl:otherwise`.
     * @param context The Expression Context.
     * @param template The template.
     * @param output The output. Only used if there's no corresponding output node already defined.
     */
    protected *xsltChoose(context: ExprContext, template: XNode, output?: XNode): Task {
        for (const childNode of template.childNodes) {
            if (childNode.nodeType !== DOM_ELEMENT_NODE) {
                continue;
            }

            if (this.isXsltElement(childNode, 'when')) {
                const test = xmlGetAttribute(childNode, 'test');
                if (this.xPath.xPathEval(test, context).booleanValue()) {
                    yield this.xsltChildNodes(context, childNode, output);
                    break;
                }
            } else if (this.isXsltElement(childNode, 'otherwise')) {
                yield this.xsltChildNodes(context, childNode, output);
                break;
            }
        }
    }

    /**
     * Implements `xsl:copy` for all node types.
     * @param {XNode} destination the node being copied to, part of output document.
     * @param {XNode} source the node being copied, part in input document.
     * @param copyNamespaces Whether to copy the namespaces that an element declares, even if it doesn't use them.
     * @returns {XNode|null} If an element node was created, the element node. Otherwise, null.
     */
    protected xsltCopy(destination: XNode, source: XNode, copyNamespaces = true): XNode {
        if (source instanceof ItemNode) {
            this.writeItem(destination, source);
            return null;
        }
        if (source.nodeType == DOM_ELEMENT_NODE) {
            const node = this.outputDocument.createElementNS(source.namespaceUri, source.nodeName);
            // node.transformedNodeName = source.nodeName;
            if (source.namespaceUri) {
                this.declareNamespace(node, destination, source.prefix, source.namespaceUri);
            }
            for (const attribute of copyNamespaces ? source.childNodes : []) {
                const { nodeName, nodeValue } = attribute;
                if (
                    attribute.nodeType === DOM_ATTRIBUTE_NODE &&
                    isNamespaceDeclaration(attribute) &&
                    !this.isNamespaceDeclaredOnAncestor(destination, nodeName, nodeValue)
                ) {
                    domSetAttribute(node, nodeName, nodeValue);
                }
            }
            // Set siblingPosition to preserve insertion order during serialization
            node.siblingPosition = destination.childNodes.length;
            domAppendChild(destination, node);
            return node;
        }
        if (source.nodeType == DOM_TEXT_NODE) {
            let node = domCreateTextNode(this.outputDocument, source.nodeValue);
            node.siblingPosition = destination.childNodes.length;
            domAppendChild(destination, node);
        } else if (source.nodeType == DOM_CDATA_SECTION_NODE) {
            let node = domCreateCDATASection(this.outputDocument, source.nodeValue);
            node.siblingPosition = destination.childNodes.length;
            domAppendChild(destination, node);
        } else if (source.nodeType == DOM_COMMENT_NODE) {
            let node = domCreateComment(this.outputDocument, source.nodeValue);
            node.siblingPosition = destination.childNodes.length;
            domAppendChild(destination, node);
        } else if (source.nodeType == DOM_PROCESSING_INSTRUCTION_NODE) {
            let node = domCreateProcessingInstruction(this.outputDocument, source.nodeName, source.nodeValue);
            node.siblingPosition = destination.childNodes.length;
            domAppendChild(destination, node);
        } else if (source.nodeType == DOM_ATTRIBUTE_NODE) {
            const namespaceUri = isNamespaceDeclaration(source) ? null : source.namespaceUri || null;
            this.writeAttribute(destination, source.nodeName, source.nodeValue, namespaceUri);
        } else if (source.nodeType === DOM_NAMESPACE_NODE && destination.nodeType === DOM_ELEMENT_NODE) {
            const nsAttr = source.nodeName ? `xmlns:${source.nodeName}` : 'xmlns';
            // `xml` needs no declaration, and a default namespace would change
            // the name of an element that has no prefix.
            const isAllowed = source.nodeName ? source.nodeName !== 'xml' : destination.nodeName.includes(':');
            if (isAllowed && !this.isNamespaceDeclaredOnAncestor(destination, nsAttr, source.nodeValue)) {
                domSetAttribute(destination, nsAttr, source.nodeValue);
            }
        }

        return null;
    }

    /**
     * Implements `xsl:comment`.
     * @param context The Expression Context.
     * @param template The template.
     * @param output The output. Only used if there's no corresponding output node already defined.
     */
    protected *xsltComment(context: ExprContext, template: XNode, output?: XNode): Task {
        // A comment can't have "--", nor end in "-" (XSLT 1.0 section 7.4).
        const commentData = (yield this.evaluateNodeText(context, template, 'XTSE0940')).replace(/-(?=-|$)/g, '- ');
        const commentNode = domCreateComment(this.outputDocument, commentData);
        const resolvedOutput = output || this.outputDocument;
        resolvedOutput.appendChild(commentNode);
    }

    /**
     * Implements `xsl:processing-instruction`.
     * @param context The Expression Context.
     * @param template The template.
     * @param output The output. Only used if there's no corresponding output node already defined.
     */
    protected *xsltProcessingInstruction(context: ExprContext, template: XNode, output?: XNode): Task {
        // Get the target name (required)
        const nameExpr = xmlGetAttribute(template, 'name');
        if (!nameExpr) {
            throw new Error('<xsl:processing-instruction> requires a "name" attribute');
        }

        // Evaluate name as attribute value template
        const target = this.xsltAttributeValue(nameExpr, context);

        if (!target) {
            throw new Error('<xsl:processing-instruction> target name cannot be empty');
        }

        if (target.toLowerCase() === 'xml') {
            throw new Error('Processing instruction target cannot be "xml"');
        }

        // Validate target name format (no spaces, valid XML NCName for PI target)
        // PI targets must match: [a-zA-Z_:][a-zA-Z0-9_:.-]*
        if (!/^[a-zA-Z_][a-zA-Z0-9_:.-]*$/.test(target)) {
            throw new Error(`Invalid processing instruction target: "${target}"`);
        }

        // "?>" would end the processing instruction (XSLT 1.0 section 7.3).
        const data = (yield this.evaluateNodeText(context, template, 'XTSE0880')).replace(/\?>/g, '? >');

        // Create processing instruction node
        const pi = domCreateProcessingInstruction(this.outputDocument, target, data);

        // Add to output
        const resolvedOutput = output || this.outputDocument;
        domAppendChild(resolvedOutput, pi);
    }

    /**
     * Implements `xsl:copy-of` for node-set values of the select
     * expression. Recurses down the source node tree, which is part of
     * the input document.
     * @param {XNode} destination the node being copied to, part of output document.
     * @param {XNode} source the node being copied, part in input document.
     */
    protected xsltCopyOf(destination: XNode, source: XNode, copyNamespaces = true): void {
        if (source.nodeType == DOM_DOCUMENT_FRAGMENT_NODE || source.nodeType == DOM_DOCUMENT_NODE) {
            for (let i = 0; i < source.childNodes.length; ++i) {
                this.xsltCopyOf(destination, source.childNodes[i], copyNamespaces);
            }
        } else {
            const node = this.xsltCopy(destination, source, copyNamespaces);
            if (node) {
                for (const child of source.childNodes) {
                    if (child.nodeType !== DOM_ATTRIBUTE_NODE || copyNamespaces || !isNamespaceDeclaration(child)) {
                        this.xsltCopyOf(node, child, copyNamespaces);
                    }
                }
            }
        }
    }

    /** Sets the output properties to their values when there is no `xsl:output`. */
    private resetOutputProperties() {
        this.outputMethod = this.options.outputMethod || 'xml';
        this.isDefaultOutputMethod = !this.options.outputMethod;
        this.outputVersion = '';
        this.outputIndent = false;
        this.itemSeparator = '';
        this.outputProperties = {};
    }

    /**
     * Finds the output method of a result. When none was asked for, it is `html` if the
     * document element is `html`, in no namespace and in any case, and only whitespace
     * comes before it. Otherwise it is `xml` (XSLT 1.0 section 16).
     * @param result The result.
     */
    private resolveOutputMethod(result: XDocument): typeof this.outputMethod {
        if (!this.isDefaultOutputMethod) {
            return this.outputMethod;
        }

        const first = [...result.childNodes]
            .sort((a, b) => a.siblingPosition - b.siblingPosition)
            .find((node) => node.nodeType === DOM_ELEMENT_NODE ||
                ((node.nodeType === DOM_TEXT_NODE || node.nodeType === DOM_CDATA_SECTION_NODE) &&
                    /[^\t\n\r ]/.test(node.nodeValue)));
        const isHtml = first?.nodeType === DOM_ELEMENT_NODE &&
            first.nodeName?.toLowerCase() === 'html' &&
            !first.getNamespaceNodes().find((node) => node.nodeName === '')?.nodeValue;
        return isHtml ? 'html' : 'xml';
    }

    /** Whether the value of a yes-or-no attribute is yes. XSLT 3.0 also accepts `true` and `1`. */
    private isYes(value: string): boolean {
        return ['yes', 'true', '1'].includes(value.trim());
    }

    /**
     * Implements `xsl:output`. If there is more than one, their attributes are merged. They
     * are processed from the lowest to the highest import precedence, so the last value is
     * the one used, except for `cdata-section-elements`, that adds up (XSLT 1.0 section 16).
     * @param template The `xsl:output` element.
     */
    protected xsltOutput(template: XNode) {
        const method = xmlGetAttribute(template, 'method');
        if (method) {
            this.outputMethod = method as typeof this.outputMethod;
            this.isDefaultOutputMethod = false;
        }
        this.outputVersion = xmlGetAttribute(template, 'version') ?? this.outputVersion;
        this.itemSeparator = xmlGetAttribute(template, 'item-separator') ?? this.itemSeparator;
        const indent = xmlGetAttribute(template, 'indent');
        if (indent) {
            this.outputIndent = this.isYes(indent);
        }

        this.outputProperties = this.mergeOutputProperties(this.readOutputProperties(template));
    }

    /**
     * Adds properties to the ones of `xsl:output`. They replace the ones with the same name,
     * except for the CDATA section elements and the character maps, that add up.
     */
    private mergeOutputProperties(properties: Partial<XmlOutputOptions>): Partial<XmlOutputOptions> {
        const { cdataSectionElements, characterMap } = this.outputProperties;
        const merged = { ...this.outputProperties, ...properties };
        if (cdataSectionElements && properties.cdataSectionElements) {
            merged.cdataSectionElements = [...cdataSectionElements, ...properties.cdataSectionElements];
        }
        if (characterMap && properties.characterMap) {
            merged.characterMap = new Map(characterMap);
            properties.characterMap.forEach((value, character) => merged.characterMap.set(character, value));
        }
        return merged;
    }

    /**
     * Reads the attributes that `xsl:output` and `xsl:result-document` have in common, and
     * are only used to serialize the result.
     * @param template The element.
     * @param context If given, the attributes are attribute value templates.
     * @returns The properties of the attributes that are present.
     */
    private readOutputProperties(template: XNode, context?: ExprContext): Partial<XmlOutputOptions> {
        const read = (name: string): string | undefined => {
            const value = xmlGetAttribute(template, name);
            if (value === null || value === undefined) {
                return undefined;
            }
            return context ? this.xsltAttributeValue(value, context) : value;
        };
        const properties: Partial<XmlOutputOptions> = {};

        const texts = {
            encoding: 'encoding',
            mediaType: 'media-type',
            doctypePublic: 'doctype-public',
            doctypeSystem: 'doctype-system'
        } as const;
        for (const property of Object.keys(texts) as (keyof typeof texts)[]) {
            const value = read(texts[property]);
            if (value !== undefined) {
                properties[property] = value;
            }
        }

        const omitXmlDeclaration = read('omit-xml-declaration');
        if (omitXmlDeclaration) {
            properties.omitXmlDeclaration = this.isYes(omitXmlDeclaration);
        }
        const includeContentType = read('include-content-type');
        if (includeContentType) {
            properties.includeContentType = this.isYes(includeContentType);
        }
        const standalone = read('standalone');
        if (standalone) {
            // XSLT 2.0 has a third value, `omit`, which is the same as no value.
            const value = this.isYes(standalone) ? 'yes' : 'no';
            properties.standalone = standalone.trim() === 'omit' ? undefined : value;
        }

        const cdataSectionElements = read('cdata-section-elements');
        if (cdataSectionElements) {
            const namespaceNodes = template.getNamespaceNodes();
            properties.cdataSectionElements = cdataSectionElements.trim().split(/\s+/).map((name) => {
                const [prefix, localName] = name.includes(':') ? name.split(':') : ['', name];
                const namespaceNode = namespaceNodes.find((n) => n.nodeName === prefix);
                if (prefix && !namespaceNode) {
                    throw new Error(
                        `<${template.nodeName}>: the prefix of "${name}", in cdata-section-elements, is not declared.`
                    );
                }
                return { namespaceUri: namespaceNode?.nodeValue ?? '', localName };
            });
        }

        const characterMaps = xmlGetAttribute(template, 'use-character-maps');
        if (characterMaps && this.supportsCharacterMaps()) {
            const maps = this.getStylesheetTree(template)?.characterMaps;
            properties.characterMap = this.combineCharacterMaps(template, characterMaps, (name) => maps?.get(name));
        }

        return properties;
    }

    /** Whether the stylesheet can have character maps, which are from XSLT 2.0. */
    private supportsCharacterMaps(): boolean {
        return ['2.0', '3.0'].includes(this.version);
    }

    /**
     * Combines the character maps of a `use-character-maps` attribute. If a character is in
     * more than one, the last one is used.
     * @param template The element with the attribute.
     * @param names The value of the attribute.
     * @param find Finds a character map by its expanded name.
     */
    private combineCharacterMaps(
        template: XNode,
        names: string,
        find: (name: string) => Map<string, string> | undefined
    ): Map<string, string> {
        const combined = new Map<string, string>();
        for (const name of names.trim().split(/\s+/).filter(Boolean)) {
            const map = find(this.expandDeclarationName(template, name));
            if (!map) {
                throw new XPathDynamicError(
                    'XTSE1590',
                    `<${template.nodeName}>: there is no <xsl:character-map> named "${name}".`
                );
            }
            map.forEach((value, character) => combined.set(character, value));
        }
        return combined;
    }

    /**
     * Collects the `xsl:character-map` declarations of a stylesheet (XSLT 2.0 section 20.1).
     * @param tree The stylesheet tree.
     * @returns The character maps by expanded name, with the ones that they use.
     */
    private collectCharacterMaps(tree: StylesheetTree): Map<string, Map<string, string>> {
        // The levels go from the lowest to the highest import precedence, so the last map is used.
        const declarations = new Map<string, XNode>();
        for (const level of tree.levels) {
            const names = new Set<string>();
            for (const declaration of level.declarations) {
                if (declaration.nodeType !== DOM_ELEMENT_NODE || !this.isXsltElement(declaration, 'character-map')) {
                    continue;
                }
                const name = this.expandDeclarationName(
                    declaration,
                    this.getRequiredAttribute(declaration, 'name')
                );
                if (names.has(name)) {
                    throw new XPathDynamicError('XTSE1580', `There is more than one <xsl:character-map> named "${name}".`);
                }
                names.add(name);
                declarations.set(name, declaration);
            }
        }

        const maps = new Map<string, Map<string, string>>();
        const incomplete = new Set<string>();
        const find = (name: string): Map<string, string> | undefined => {
            const declaration = declarations.get(name);
            if (!declaration || maps.has(name)) {
                return maps.get(name);
            }
            if (incomplete.has(name)) {
                throw new XPathDynamicError('XTSE1600', `The <xsl:character-map> named "${name}" uses itself.`);
            }
            incomplete.add(name);
            // The characters of the map itself come after the ones of the maps that it uses.
            const map = this.combineCharacterMaps(
                declaration,
                xmlGetAttribute(declaration, 'use-character-maps') ?? '',
                find
            );
            this.readOutputCharacters(declaration, map);
            maps.set(name, map);
            return map;
        };
        Array.from(declarations.keys()).forEach(find);
        return maps;
    }

    /**
     * Reads the `xsl:output-character` elements of a character map.
     * @param declaration The `xsl:character-map` element.
     * @param map The map to add the characters to.
     */
    private readOutputCharacters(declaration: XNode, map: Map<string, string>): void {
        for (const child of declaration.childNodes) {
            if (child.nodeType === DOM_ELEMENT_NODE && this.isXsltElement(child, 'output-character')) {
                const character = this.getRequiredAttribute(child, 'character');
                if (Array.from(character).length !== 1) {
                    throw new XPathDynamicError(
                        'XTSE0020',
                        `<xsl:output-character>: "${character}", in the character attribute, is not one character.`
                    );
                }
                map.set(character, this.getRequiredAttribute(child, 'string'));
            } else if (child.nodeType === DOM_ELEMENT_NODE || (this.isTextNode(child) && this.xsltPassText(child))) {
                throw new XPathDynamicError('XTSE0010', '<xsl:character-map> can only contain <xsl:output-character>.');
            }
        }
    }

    /** Gives an attribute that an element must have. It can be empty. */
    private getRequiredAttribute(element: XNode, name: string): string {
        const value = xmlGetAttribute(element, name);
        if (value === null || value === undefined) {
            throw new XPathDynamicError('XTSE0010', `<${element.nodeName}> requires the attribute "${name}".`);
        }
        return value;
    }

    /**
     * Implements `xsl:decimal-format`, registering the settings in the stylesheet tree.
     * @param context The Expression Context.
     * @param template The template.
     */
    protected xsltDecimalFormat(context: ExprContext, template: XNode) {
        const name = xmlGetAttribute(template, 'name');
        const decimalSeparator = xmlGetAttribute(template, 'decimal-separator');
        const groupingSeparator = xmlGetAttribute(template, 'grouping-separator');
        const infinity = xmlGetAttribute(template, 'infinity');
        const minusSign = xmlGetAttribute(template, 'minus-sign');
        const naN = xmlGetAttribute(template, 'NaN');
        const percent = xmlGetAttribute(template, 'percent');
        const perMille = xmlGetAttribute(template, 'per-mille');
        const zeroDigit = xmlGetAttribute(template, 'zero-digit');
        const digit = xmlGetAttribute(template, 'digit');
        const patternSeparator = xmlGetAttribute(template, 'pattern-separator');
        const formats = this.getStylesheetTree(template)?.decimalFormats;
        if (!formats) {
            return;
        }

        // A named format doesn't take anything from the default one (XSLT 1.0 section 12.3).
        const expandedName = this.expandDeclarationName(template, name ?? '');
        const inherited = formats.get(expandedName) ?? context.decimalFormatSettings;
        formats.set(expandedName, {
            name,
            decimalSeparator: decimalSeparator || inherited.decimalSeparator,
            groupingSeparator: groupingSeparator || inherited.groupingSeparator,
            infinity: infinity || inherited.infinity,
            minusSign: minusSign || inherited.minusSign,
            naN: naN || inherited.naN,
            percent: percent || inherited.percent,
            perMille: perMille || inherited.perMille,
            zeroDigit: zeroDigit || inherited.zeroDigit,
            digit: digit || inherited.digit,
            patternSeparator: patternSeparator || inherited.patternSeparator
        });
    }

    /**
     * Finds the decimal format used by a call to `format-number()`.
     * @param node The instruction with the expression.
     * @param name The third argument of the call, or an empty string for the default format.
     * @returns The format, or `undefined` if the default one was not declared.
     */
    private findDecimalFormat(node: XNode, name: string): XsltDecimalFormatSettings | undefined {
        const formats = this.getStylesheetTree(node)?.decimalFormats;
        const expandedName = this.expandDeclarationName(node, name);
        let settings = formats?.get(expandedName);
        if (!settings && formats && /^[^{]+:/.test(name)) {
            // Some expressions, such as `test` in `xsl:when`, are not evaluated from the element they
            // are written in, so their prefix may not be found. The local name has to be enough.
            const localName = expandedName.split('}').pop();
            settings = Array.from(formats).reverse().find(([key]) => key.split('}').pop() === localName)?.[1];
        }
        if (!settings && expandedName) {
            throw new Error(`format-number(): there is no <xsl:decimal-format> named "${name}".`);
        }
        return settings;
    }

    /**
     * Expands the name of a declaration, such as a decimal format, to `{uri}local`, or just `local` without a namespace.
     * @param node The node with the namespaces in scope.
     * @param name The name: `local`, `prefix:local` or `Q{uri}local`.
     * @returns The expanded name.
     */
    private expandDeclarationName(node: XNode, name: string): string {
        const [, uri, prefix, localName] = /^(?:Q\{([^}]*)\}|([^:]*):)?(.*)$/.exec(name.trim());
        const namespaceUri = uri ?? (prefix && this.resolveNamespaceUriForPrefix(node, prefix));
        return namespaceUri ? `{${namespaceUri}}${localName}` : localName;
    }

    /**
     * Implements `xsl:element`.
     * @param context The Expression Context.
     * @param template The template.
     */
    protected *xsltElement(context: ExprContext, template: XNode, output?: XNode): Task {
        const [name, namespaceUri] = this.getCreatedName(context, template);
        const node = this.outputDocument.createElementNS(namespaceUri, name);
        const destination = output || this.outputDocument;
        if (namespaceUri) {
            this.declareNamespace(node, destination, node.prefix, namespaceUri);
        }

        // Apply attribute sets first (they can be overridden by child attributes)
        const useAttributeSets = xmlGetAttribute(template, 'use-attribute-sets');
        if (useAttributeSets) {
            yield this.applyAttributeSets(context, node, useAttributeSets);
        }

        // node.transformedNodeName = name;

        // Fix for Issue 161: Set siblingPosition to preserve document order
        node.siblingPosition = destination.childNodes.length;

        domAppendChild(destination, node);
        // The element becomes the output node of the source node.
        // context.nodeList[context.position].outputNode = node;
        const clonedContext = context.clone();
        yield this.xsltChildNodes(clonedContext, template, node);
    }

    /**
     * Implements `xsl:accumulator` (XSLT 3.0).
     *
     * Accumulators are a declarative way to compute values during template processing.
     * They consist of rules that are applied as elements are processed.
     *
     * @param context The expression context
     * @param template The xsl:accumulator element
     */
    protected xsltAccumulator(context: ExprContext, template: XNode) {
        const name = xmlGetAttribute(template, 'name');
        if (!name) {
            throw new Error('<xsl:accumulator> requires a "name" attribute');
        }

        const initialValue = xmlGetAttribute(template, 'initial-value') || '()';
        const as = xmlGetAttribute(template, 'as') || 'xs:anyAtomicType*';
        const streamableStr = xmlGetAttribute(template, 'streamable') || 'no';
        const streamable = streamableStr === 'yes' || streamableStr === 'true' || streamableStr === '1';

        const rules: AccumulatorRule[] = [];

        // Process xsl:accumulator-rule children
        for (let i = 0; i < template.childNodes.length; i++) {
            const child = template.childNodes[i];
            if (child.nodeType === DOM_ELEMENT_NODE && child.nodeName === 'accumulator-rule') {
                const match = xmlGetAttribute(child, 'match');
                if (!match) {
                    throw new Error('<xsl:accumulator-rule> requires a "match" attribute');
                }

                const select = xmlGetAttribute(child, 'select');
                if (!select) {
                    throw new Error('<xsl:accumulator-rule> requires a "select" attribute');
                }

                const phase = xmlGetAttribute(child, 'phase');
                rules.push({
                    match,
                    select,
                    phase: (phase === 'start' || phase === 'end') ? phase : undefined
                });
            }
        }

        const definition: AccumulatorDefinition = {
            name,
            initialValue,
            as,
            rules,
            streamable
        };

        // Register the accumulator
        this.accumulatorRegistry.registerAccumulator(definition);

        // Initialize the accumulator value with the initial value expression
        try {
            const initialResult = this.xPath.xPathEval(initialValue, context);
            const state: AccumulatorState = {
                currentValue: initialResult,
                valueStack: [initialResult]
            };
            this.accumulatorRegistry.setAccumulatorState(name, state);
        } catch (e) {
            // If initial-value evaluation fails, use the result as-is
            const state: AccumulatorState = {
                currentValue: null,
                valueStack: [null]
            };
            this.accumulatorRegistry.setAccumulatorState(name, state);
        }
    }

    /**
     * Evaluates all matching accumulator rules for a given node
     * and updates the accumulator state
     *
     * @param context The expression context with current node
     * @param node The current node being processed
     */
    protected evaluateAccumulatorRules(context: ExprContext, node: XNode): void {
        const allAccumulators = this.accumulatorRegistry.getAllAccumulators();

        for (const accumulator of allAccumulators) {
            const state = this.accumulatorRegistry.getAccumulatorState(accumulator.name);
            if (!state) continue;

            // Process each rule
            for (const rule of accumulator.rules) {
                // Check if the pattern matches the current node
                try {
                    // Create a match context for this node
                    const matchContext = context.clone([node], 0);
                    const matchedNodes = this.xsltMatch(rule.match, matchContext);
                    const matchResult = matchedNodes && matchedNodes.length > 0;

                    if (matchResult) {
                        // Pattern matches - evaluate the select expression
                        // The context should include the $value variable with current accumulated value
                        const ruleContext = context.clone([node], 0);

                        // Set $value to current accumulated value
                        ruleContext.setVariable('value', new StringValue(
                            state.currentValue ? String(state.currentValue) : ''
                        ));

                        // Evaluate the select expression
                        const newValue = this.xPath.xPathEval(rule.select, ruleContext);

                        // Update the accumulator state
                        state.currentValue = newValue;
                    }
                } catch (e) {
                    // Pattern matching or evaluation failed - skip this rule
                    // Log warning if configured
                    if (this.warningsCallback) {
                        this.warningsCallback(`Error evaluating accumulator rule for ${accumulator.name}: ${e}`);
                    }
                }
            }
        }
    }

    /**
     * Retrieves the current value of an accumulator
     * Used when accessing accumulators in templates via accumulator-after() or accumulator-before()
     *
     * @param accumulatorName The name of the accumulator
     * @returns The current value of the accumulator, or null if not found
     */
    protected getAccumulatorValue(accumulatorName: string): any {
        const state = this.accumulatorRegistry.getAccumulatorState(accumulatorName);
        return state ? state.currentValue : null;
    }

    /**
     * Implements `xsl:for-each`.
     * @param context The Expression Context.
     * @param template The template.
     * @param output The output.
     */
    protected *xsltForEach(context: ExprContext, template: XNode, output?: XNode): Task {
        const select = xmlGetAttribute(template, 'select');
        const nodes = this.xPath.xPathEvalItems(select, context);
        const onEmpty = this.findConditionalChild(template, 'on-empty');
        const onNonEmpty = this.findConditionalChild(template, 'on-non-empty');

        if (nodes.length === 0) {
            if (onEmpty) {
                yield this.writeSelectOrContent(context.clone(), onEmpty, output, 'XTSE3185');
            }
            return;
        }

        if (onNonEmpty) {
            yield this.writeSelectOrContent(context.clone(), onNonEmpty, output, 'XTSE3185');
            return;
        }

        // TODO: Why do we need this sort, really?
        // I have no idea why this logic is here (it was implemented
        // before Design Liquido taking over), so if it is proven not useful,
        // this entire logic must be removed.
        const sortContext = context.clone(nodes);
        this.xsltSort(sortContext, template, context);

        for (let i = 0; i < sortContext.contextSize(); ++i) {
            yield this.xsltChildNodesExcludingConditional(
                sortContext.clone(sortContext.nodeList, i),
                template,
                output
            );
        }
    }

    /**
     * Implements `xsl:for-each-group` (XSLT 2.0).
     *
     * Groups items from the select expression and processes each group.
     * Supports group-by and group-adjacent grouping methods.
     *
     * @param context The Expression Context.
     * @param template The template.
     * @param output The output.
     */
    protected *xsltForEachGroup(context: ExprContext, template: XNode, output?: XNode): Task {
        const select = xmlGetAttribute(template, 'select');
        const groupBy = xmlGetAttribute(template, 'group-by');
        const groupAdjacent = xmlGetAttribute(template, 'group-adjacent');
        const groupStartingWith = xmlGetAttribute(template, 'group-starting-with');
        const groupEndingWith = xmlGetAttribute(template, 'group-ending-with');
        const onEmpty = this.findConditionalChild(template, 'on-empty');
        const onNonEmpty = this.findConditionalChild(template, 'on-non-empty');

        if (!select) {
            throw new Error('<xsl:for-each-group> requires a select attribute.');
        }

        // Check that exactly one grouping method is specified
        const groupingMethods = [groupBy, groupAdjacent, groupStartingWith, groupEndingWith].filter(m => m);
        if (groupingMethods.length === 0) {
            throw new Error('<xsl:for-each-group> requires one of: group-by, group-adjacent, group-starting-with, or group-ending-with.');
        }
        if (groupingMethods.length > 1) {
            throw new Error('<xsl:for-each-group> can only have one grouping method.');
        }

        // Get the items to group
        const items = this.xPath.xPathEvalItems(select, context);
        if (items.length === 0) {
            if (onEmpty) {
                yield this.writeSelectOrContent(context.clone(), onEmpty, output, 'XTSE3185');
            }
            return;
        }

        // Build groups based on the grouping method
        let groups: { key: any; items: XNode[] }[];

        if (groupBy) {
            groups = this.groupByKey(items, groupBy, context);
        } else if (groupAdjacent) {
            groups = this.groupAdjacent(items, groupAdjacent, context);
        } else if (groupStartingWith) {
            groups = this.groupStartingWith(items, groupStartingWith, context);
        } else if (groupEndingWith) {
            groups = this.groupEndingWith(items, groupEndingWith, context);
        } else {
            return; // Should not reach here
        }

        if (onNonEmpty) {
            yield this.writeSelectOrContent(context.clone(), onNonEmpty, output, 'XTSE3185');
            return;
        }

        // The context items are the first items of the groups (XSLT 2.0 section 14.3).
        const createGroupContexts = (sortedGroups: { key: any; items: XNode[] }[]) => {
            const initialItems = sortedGroups.map(({ items: [first] }) => first);
            return sortedGroups.map((group, i) => {
                const groupContext = context.clone(initialItems, i);
                // Set current group and grouping key for current-group() and current-grouping-key() functions
                groupContext.currentGroup = group.items.map(unwrapItem);
                groupContext.currentGroupingKey = group.key;
                return groupContext;
            });
        };

        const keyContexts = createGroupContexts(groups);
        const sortContext = context.clone(groups.map(({ items: [first] }) => first), 0);
        const order = this.xsltSort(sortContext, template, context, (index) => keyContexts[index]);

        // Process each group
        for (const groupContext of createGroupContexts(order.map((index) => groups[index]))) {
            yield this.xsltChildNodesExcludingConditional(groupContext, template, output);
        }
    }

    /**
     * Group items by a computed key value.
     * Items with the same key are placed in the same group. An item with more than one
     * key is in the group of each, and one without keys is in none.
     */
    private groupByKey(items: XNode[], keyExpr: string, context: ExprContext): { key: any; items: XNode[] }[] {
        // A Map keeps the order of first occurrence.
        const groups = new Map<string, { key: any; items: XNode[] }>();

        for (const item of items) {
            const keys = new Map(this.evaluateGroupingKeys(item, keyExpr, context));
            keys.forEach((key, id) => {
                const group = groups.get(id);
                if (group) {
                    group.items.push(item);
                } else {
                    groups.set(id, { key, items: [item] });
                }
            });
        }

        return Array.from(groups.values());
    }

    /**
     * Evaluates the grouping keys of an item.
     * @returns Pairs of a string that identifies the key, and the key. A number is
     * not equal to a string, even if they look the same.
     */
    private evaluateGroupingKeys(item: XNode, keyExpr: string, context: ExprContext): [string, any][] {
        return this.xPath.xPathEvalSequence(keyExpr, context.clone([item], 0)).map((value) => {
            const key = value instanceof XNode ? xmlValue(value) : value;
            return [`${typeof key} ${this.itemToString(key)}`, key];
        });
    }

    /**
     * Group adjacent items with the same key.
     * A new group starts when the key changes.
     */
    private groupAdjacent(items: XNode[], keyExpr: string, context: ExprContext): { key: any; items: XNode[] }[] {
        const groups: { key: any; items: XNode[] }[] = [];
        let currentId: string | null = null;
        let currentKey: any = null;
        let currentGroup: XNode[] = [];

        for (const item of items) {
            const [id, key] = this.evaluateGroupingKeys(item, keyExpr, context)[0] ?? ['', ''];

            if (id !== currentId) {
                // Start a new group
                if (currentGroup.length > 0) {
                    groups.push({ key: currentKey, items: currentGroup });
                }
                currentId = id;
                currentKey = key;
                currentGroup = [item];
            } else {
                // Add to current group
                currentGroup.push(item);
            }
        }

        // Don't forget the last group
        if (currentGroup.length > 0) {
            groups.push({ key: currentKey, items: currentGroup });
        }

        return groups;
    }

    /**
     * Convert an XSLT pattern to a self:: expression for matching against the current node.
     * For example, "h1" becomes "self::h1", "section[@type]" becomes "self::section[@type]".
     */
    private patternToSelfExpression(pattern: string): string {
        // If it already uses an axis or is a complex expression, wrap it appropriately
        if (pattern.includes('::') || pattern.startsWith('/') || pattern.startsWith('(')) {
            // Already has an axis or is an absolute/complex path
            return pattern;
        }
        // For simple patterns like "h1" or "section", prepend self::
        return `self::${pattern}`;
    }

    /**
     * Checks if an item to group matches the pattern of `group-starting-with` or
     * `group-ending-with`. Only the pattern `.` matches items that aren't nodes.
     */
    private matchesGroupPattern(item: XNode, pattern: string, context: ExprContext): boolean {
        if (isItemPattern(pattern)) {
            return matchesItemPattern(item, pattern, context, this.xPath);
        }
        // Convert pattern to self:: expression for proper matching
        return !(item instanceof ItemNode) &&
            this.xPath.xPathEval(this.patternToSelfExpression(pattern), context.clone([item], 0)).booleanValue();
    }

    /**
     * Group items starting with items that match a pattern.
     * A new group starts when an item matches the pattern.
     */
    private groupStartingWith(items: XNode[], pattern: string, context: ExprContext): { key: any; items: XNode[] }[] {
        const groups: { key: any; items: XNode[] }[] = [];
        let currentGroup: XNode[] = [];
        let groupIndex = 0;

        for (const item of items) {
            const matches = this.matchesGroupPattern(item, pattern, context);

            if (matches && currentGroup.length > 0) {
                // Start a new group (save previous)
                groups.push({ key: groupIndex++, items: currentGroup });
                currentGroup = [item];
            } else if (matches && currentGroup.length === 0) {
                // First item starts a new group
                currentGroup = [item];
            } else {
                // Add to current group
                currentGroup.push(item);
            }
        }

        // Don't forget the last group
        if (currentGroup.length > 0) {
            groups.push({ key: groupIndex, items: currentGroup });
        }

        return groups;
    }

    /**
     * Group items ending with items that match a pattern.
     * A group ends when an item matches the pattern.
     */
    private groupEndingWith(items: XNode[], pattern: string, context: ExprContext): { key: any; items: XNode[] }[] {
        const groups: { key: any; items: XNode[] }[] = [];
        let currentGroup: XNode[] = [];
        let groupIndex = 0;

        for (const item of items) {
            currentGroup.push(item);

            // Check if item matches the pattern (ends the group)
            const matches = this.matchesGroupPattern(item, pattern, context);

            if (matches) {
                // End the current group
                groups.push({ key: groupIndex++, items: currentGroup });
                currentGroup = [];
            }
        }

        // Don't forget the last group (if it didn't end with a match)
        if (currentGroup.length > 0) {
            groups.push({ key: groupIndex, items: currentGroup });
        }

        return groups;
    }

    /**
     * Implements `xsl:iterate` (XSLT 3.0 section 8).
     *
     * Processes the items of a sequence in order. `xsl:next-iteration` gives the values of the
     * parameters for the next item, and `xsl:break` ends the loop. Without `xsl:break`,
     * `xsl:on-completion` is executed after the last item, with the final parameters.
     *
     * @param context The Expression Context.
     * @param template The template.
     * @param output The output.
     */
    protected *xsltIterate(context: ExprContext, template: XNode, output?: XNode): Task {
        const select = xmlGetAttribute(template, 'select');
        if (!select) {
            throw new Error('<xsl:iterate> requires a select attribute.');
        }
        const items = this.xPath.xPathEvalItems(select, context);

        const body: XNode[] = [];
        const paramElements: XNode[] = [];
        let onCompletion: XNode | undefined;
        for (const child of template.childNodes) {
            if (child.nodeType === DOM_ELEMENT_NODE && this.isXsltElement(child, 'param')) {
                paramElements.push(child);
            } else if (child.nodeType === DOM_ELEMENT_NODE && this.isXsltElement(child, 'on-completion')) {
                onCompletion = onCompletion ?? child;
            } else if (child.nodeType !== DOM_ATTRIBUTE_NODE) {
                body.push(child);
            }
        }

        // The initial value of a parameter may use the ones before it
        let parameters = new Map<string, NodeValue>();
        const initialContext = context.clone();
        for (const paramElement of paramElements) {
            const name = xmlGetAttribute(paramElement, 'name');
            if (!name) {
                throw new Error('<xsl:param> in <xsl:iterate> requires a name attribute.');
            }
            parameters.set(name, yield this.computeVariable(initialContext, paramElement));
            initialContext.setVariable(name, parameters.get(name));
        }

        for (let i = 0; i < items.length; i++) {
            const iterationContext = context.clone(items, i);
            parameters.forEach((value, name) => iterationContext.setVariable(name, value));
            const iteration = { isBroken: false, parameters: new Map(parameters) };
            iterationContext.iteration = iteration;

            yield this.xsltSequenceConstructor(iterationContext, body, output);

            if (iteration.isBroken) {
                return;
            }
            parameters = iteration.parameters;
            for (const paramElement of paramElements) {
                const name = xmlGetAttribute(paramElement, 'name');
                parameters.set(name, this.convertValue(parameters.get(name), paramElement, context, 'XTTE0590'));
            }
        }

        if (onCompletion) {
            // It has the context item of the xsl:iterate instruction
            const completionContext = context.clone();
            parameters.forEach((value, name) => completionContext.setVariable(name, value));
            yield this.xsltChildNodes(completionContext, onCompletion, output);
        }
    }

    /**
     * Implements `xsl:next-iteration`: sets the parameters of the next iteration of the
     * `xsl:iterate` around it. The others keep their values.
     * @param context The Expression Context.
     * @param template The `xsl:next-iteration` element.
     */
    protected *xsltNextIteration(context: ExprContext, template: XNode): Task {
        this.checkIsLastInIterate(template);

        // The new values are computed with the current ones
        const { parameters } = context.iteration;
        for (const child of template.childNodes) {
            if (child.nodeType !== DOM_ELEMENT_NODE || !this.isXsltElement(child, 'with-param')) {
                continue;
            }
            const name = xmlGetAttribute(child, 'name');
            if (!name) {
                throw new Error('<xsl:with-param> requires a name attribute.');
            }
            if (!parameters.has(name)) {
                throw new XPathDynamicError(
                    'XTSE3130',
                    `<xsl:next-iteration>: the <xsl:iterate> around it has no parameter "${name}".`
                );
            }
            parameters.set(name, yield this.computeVariable(context, child));
        }
    }

    /**
     * Implements `xsl:break`: writes its content, or the value of `select`, and ends the
     * `xsl:iterate` around it.
     * @param context The Expression Context.
     * @param template The `xsl:break` element.
     * @param output The output.
     */
    protected *xsltBreak(context: ExprContext, template: XNode, output?: XNode): Task {
        this.checkIsLastInIterate(template);

        const { iteration } = context;
        yield this.writeSelectOrContent(context, template, output, 'XTSE3125');
        iteration.isBroken = true;
    }

    /**
     * Writes the value of the `select` attribute of an instruction, or its content.
     * @param errorCode The code of the error if there are both.
     */
    private *writeSelectOrContent(
        context: ExprContext,
        template: XNode,
        output: XNode | undefined,
        errorCode: string
    ): Task {
        const select = xmlGetAttribute(template, 'select');
        if (select) {
            this.rejectSelectWithContent(template, errorCode);
            this.writeItems(context, select, output || this.outputDocument);
        } else {
            yield this.xsltChildNodes(context, template, output);
        }
    }

    /**
     * Checks that `xsl:break` or `xsl:next-iteration` is the last instruction of an
     * `xsl:iterate`. Between them, there can only be conditional instructions and `xsl:try`,
     * where it is also the last one. So there is nothing else to run after it.
     */
    private checkIsLastInIterate(template: XNode): void {
        if (this.lastInstructions.has(template)) {
            return;
        }

        const allowedParents = ['if', 'choose', 'when', 'otherwise', 'try', 'catch', 'iterate'];
        const isAllowedParent = (element: XNode) => element?.nodeType === DOM_ELEMENT_NODE &&
            allowedParents.some((name) => this.isXsltElement(element, name));
        // They may come after the instruction, since they don't run after it
        const alternatives = ['when', 'otherwise', 'catch', 'on-completion', 'fallback'];
        const runsAfter = (node: XNode) => (node.nodeType === DOM_ELEMENT_NODE
            ? !alternatives.some((name) => this.isXsltElement(node, name))
            : this.isTextNode(node) && !isWhitespaceText(node));

        let node = template;
        do {
            for (let next = node.nextSibling; next; next = next.nextSibling) {
                if (runsAfter(next)) {
                    throw new XPathDynamicError(
                        'XTSE3120',
                        `<${template.nodeName}> must be the last instruction of <xsl:iterate>, but there is more after it.`
                    );
                }
            }
            node = node.parentNode;
            if (!isAllowedParent(node)) {
                throw new XPathDynamicError(
                    'XTSE3120',
                    `<${template.nodeName}> must be inside <xsl:iterate>, directly or in conditional instructions.`
                );
            }
        } while (!this.isXsltElement(node, 'iterate'));
        this.lastInstructions.add(template);
    }

    /**
     * Implements `xsl:where-populated` (XSLT 3.0 section 8.4): writes the items that its
     * content gives, except the empty ones, such as an element without children or an empty
     * string. The attributes of an element are not children.
     * @param context The Expression Context.
     * @param template The `xsl:where-populated` element.
     * @param output The output.
     */
    protected *xsltWherePopulated(context: ExprContext, template: XNode, output?: XNode): Task {
        const destination = output || this.outputDocument;
        const fragment = this.createOutputFragment(destination);
        yield this.xsltChildNodes(context, template, fragment);
        this.moveNodes(fragment, destination, (node) => !this.isEmptyNode(node));
    }

    /**
     * Implements `xsl:document` (XSLT 2.0 section 11.5): gives a document with its content.
     * Where a document can't be written, as inside an element, only the content is.
     * @param context The Expression Context.
     * @param template The `xsl:document` element.
     * @param output The output.
     */
    protected *xsltDocument(context: ExprContext, template: XNode, output?: XNode): Task {
        const destination = output || this.outputDocument;
        const isItem = this.sequenceFragments.has(destination);
        const document = domCreateDocumentFragment(this.outputDocument);
        if (!isItem) {
            // The namespaces declared around the output don't need to be declared again
            document.parentNode = destination;
        }
        yield this.xsltChildNodes(context, template, document);

        const attribute = document.childNodes.find((node) => node.nodeType === DOM_ATTRIBUTE_NODE);
        if (attribute) {
            throw new XPathDynamicError(
                'XTDE0420',
                `<${template.nodeName}>: a document can't have attributes, such as "${attribute.nodeName}".`
            );
        }
        // The items are now the text of the document
        document.childNodes.forEach((node) => this.writtenItems.delete(node));

        if (isItem) {
            this.writeSequenceItem(destination, document);
        } else {
            this.moveNodes(document, destination, () => true);
        }
    }

    /**
     * Implements `xsl:map` (XSLT 3.0 section 21.1): joins the maps that its content gives,
     * usually with `xsl:map-entry`, into one.
     * @param context The Expression Context.
     * @param template The `xsl:map` element.
     * @param output The output.
     */
    protected *xsltMap(context: ExprContext, template: XNode, output?: XNode): Task {
        const fragment = this.createSequenceFragment();
        yield this.xsltChildNodes(context, template, fragment);

        const result = Object.assign(Object.create(null), { __isMap: true });
        for (const item of this.getItems(fragment)) {
            if (!item?.__isMap) {
                throw new XPathDynamicError(
                    'XTTE3375',
                    `<${template.nodeName}> can only contain maps, such as the ones of xsl:map-entry.`
                );
            }
            for (const key of getMapKeys(item)) {
                if (key in result) {
                    throw new XPathDynamicError('XTDE3365', `<${template.nodeName}> has more than one entry with the key "${key}".`);
                }
                result[key] = item[key];
            }
        }
        this.writeItem(output || this.outputDocument, this.xPath.createItemNode(result));
    }

    /**
     * Implements `xsl:map-entry` (XSLT 3.0 section 21.2): gives a map with one entry.
     * @param context The Expression Context.
     * @param template The `xsl:map-entry` element.
     * @param output The output.
     */
    protected *xsltMapEntry(context: ExprContext, template: XNode, output?: XNode): Task {
        const keyExpression = xmlGetAttribute(template, 'key');
        if (!keyExpression) {
            throw new XPathDynamicError('XTSE0010', `<${template.nodeName}> requires a key attribute.`);
        }
        const keys = this.xPath.xPathEvalSequence(keyExpression, context);
        if (keys.length !== 1 || this.isMapOrArray(keys[0])) {
            throw new XPathDynamicError('XPTY0004', `<${template.nodeName}>: the key must be a single atomic value.`);
        }

        const select = xmlGetAttribute(template, 'select');
        let items: any[];
        if (select) {
            this.rejectSelectWithContent(template, 'XTSE3280');
            items = this.xPath.xPathEvalSequence(select, context);
        } else {
            const fragment = this.createSequenceFragment();
            yield this.xsltChildNodes(context, template, fragment);
            items = this.takeItems(fragment);
        }

        const entry = Object.assign(Object.create(null), { __isMap: true });
        // The XPath library expects nodes in an array, even if there is only one
        entry[this.itemToString(keys[0])] = items.length === 1 && !(items[0] instanceof XNode) ? items[0] : items;
        this.writeItem(output || this.outputDocument, this.xPath.createItemNode(entry));
    }

    /** The items written to a document or a fragment: nodes, and others such as numbers and maps. */
    private getItems(fragment: XNode): any[] {
        return fragment.childNodes.map((node) => {
            const item = this.writtenItems.get(node);
            return item ? item.item : node;
        });
    }

    /** Gives the items written to a fragment that is no longer needed. The nodes have no parent. */
    private takeItems(fragment: XNode): any[] {
        const items = this.getItems(fragment);
        for (const node of fragment.childNodes) {
            node.parentNode = null;
        }
        return items;
    }

    private isMapOrArray(item: any): boolean {
        return !!(item?.__isMap || item?.__isArray);
    }

    /**
     * Creates a fragment for nodes that are moved to an output node afterwards. The namespaces
     * declared around the output don't need to be declared again.
     */
    private createOutputFragment(destination: XNode): XNode {
        const fragment = domCreateDocumentFragment(this.outputDocument);
        fragment.parentNode = destination;
        if (this.sequenceFragments.has(destination)) {
            this.sequenceFragments.add(fragment);
        }
        return fragment;
    }

    /** Creates a fragment for the items of a sequence, which can have original nodes, not only copies. */
    private createSequenceFragment(): XNode {
        const fragment = domCreateDocumentFragment(this.outputDocument);
        this.sequenceFragments.add(fragment);
        return fragment;
    }

    /** The original node that a node of a sequence fragment stands for, if any, or the node itself. */
    private getOriginalNode(node: XNode): XNode {
        const item = this.writtenItems.get(node)?.item;
        return item instanceof XNode ? item : node;
    }

    /** Moves the nodes of a fragment to the end of an output node, except those that a filter rejects. */
    private moveNodes(fragment: XNode, destination: XNode, filter: (node: XNode) => boolean): void {
        for (const node of fragment.childNodes.filter(filter)) {
            const item = this.writtenItems.get(node);
            if (item?.item instanceof XNode && !this.sequenceFragments.has(destination)) {
                this.xsltCopyOf(destination, item.item);
            } else if (node.nodeType === DOM_ATTRIBUTE_NODE) {
                this.xsltCopy(destination, node);
            } else {
                if (item) {
                    node.nodeValue = this.getItemSeparator(destination) + item.nodeValue;
                }
                node.siblingPosition = destination.childNodes.length;
                domAppendChild(destination, node);
            }
        }
    }

    /** Whether a node has no content: no children, except empty text, or an empty value. */
    private isEmptyNode(node: XNode): boolean {
        node = this.getOriginalNode(node);
        if (node.nodeType !== DOM_ELEMENT_NODE) {
            return !node.nodeValue || this.writtenItems.get(node)?.nodeValue === '';
        }
        return node.childNodes.every(
            (child) => child.nodeType === DOM_ATTRIBUTE_NODE || (this.isTextNode(child) && !child.nodeValue)
        );
    }

    /**
     * Implements `xsl:try`.
     * @param context The Expression Context.
     * @param template The template.
     * @param output The output.
     */
    protected *xsltTry(context: ExprContext, template: XNode, output?: XNode): Task {
        const tryBodyNodes = Array.from(template.childNodes || []).filter(
            (node) => node.nodeType === DOM_ELEMENT_NODE &&
                     !this.isXsltElement(node as XNode, 'catch')
        ) as XNode[];

        const catchElements = Array.from(template.childNodes || []).filter(
            (node) => node.nodeType === DOM_ELEMENT_NODE &&
                     this.isXsltElement(node as XNode, 'catch')
        ) as XNode[];

        try {
            // Execute try body
            for (const bodyNode of tryBodyNodes) {
                yield this.xsltProcessContext(context, bodyNode, output);
            }
        } catch (error: any) {
            const errorCode = this.getErrorCode(error);

            // Try to match against catch blocks
            for (const catchElement of catchElements) {
                const errorsAttr = xmlGetAttribute(catchElement, 'errors');

                // If no errors attribute, catch all errors
                const caught = !errorsAttr || errorsAttr.split(/[\s|]+/).filter(Boolean).some(
                    (pattern) => this.matchesErrorCode(pattern, errorCode, catchElement)
                );

                if (caught) {
                    // Execute catch block body (but not the catch element itself)
                    yield this.xsltChildNodes(context, catchElement, output);
                    return; // Successfully caught, stop processing further catch blocks
                }
            }

            // If no catch block matched, re-throw the error
            if (catchElements.length > 0) {
                throw error;
            }
        }
    }

    /** Finds the code of an error, and its namespace. */
    private getErrorCode(error: any): { name: string; namespaceUri: string } {
        const standardNamespace = 'http://www.w3.org/2005/xqt-errors';
        const message = String(error?.message ?? '');

        let name = 'UNKNOWN';
        if (error?.code) {
            name = String(error.code);
        } else if (/^[A-Z]{4}\d{4}:/.test(message)) {
            name = message.substring(0, 8);
        } else if (message.includes('division by zero') || message.includes('div 0')) {
            name = 'FOAR0001';
        } else if (message.includes('undefined')) {
            name = 'XPDY0002';
        }

        return { name, namespaceUri: error?.namespaceUri ?? standardNamespace };
    }

    /**
     * Checks if the code of an error matches a name test of the `errors` attribute of `xsl:catch`,
     * such as `err:FOER0000`, `err:*`, `*:FOER0000` or `*`. The prefix `err` may be undeclared.
     */
    private matchesErrorCode(
        pattern: string,
        code: { name: string; namespaceUri: string },
        catchElement: XNode
    ): boolean {
        if (pattern === '*') {
            return true;
        }

        const [prefix, name] = pattern.includes(':') ? pattern.split(':') : ['*', pattern];
        if (name !== '*' && name !== code.name) {
            return false;
        }

        const namespaceUri = this.resolveNamespaceUriForPrefix(catchElement, prefix) ??
            (prefix === 'err' ? 'http://www.w3.org/2005/xqt-errors' : null);
        return prefix === '*' || namespaceUri === code.namespaceUri;
    }

    /**
     * Implements `xsl:evaluate` (XSLT 3.0).
     * Dynamically evaluates an XPath expression constructed as a string.
     * @param context The Expression Context.
     * @param template The template.
     * @param output The output.
     */
    protected xsltEvaluate(context: ExprContext, template: XNode, output?: XNode) {
        const xpathAttr = xmlGetAttribute(template, 'xpath');
        if (!xpathAttr) {
            throw new Error('<xsl:evaluate> requires an xpath attribute.');
        }

        // Evaluate the xpath attribute itself (it may contain variables)
        // to get the actual XPath expression to evaluate
        const xpathExpr = this.xPath.xPathEval(xpathAttr, context).stringValue();

        // Get optional context-item attribute
        let contextItem = null;
        const contextItemAttr = xmlGetAttribute(template, 'context-item');
        if (contextItemAttr) {
            const items = this.xPath.xPathEvalItems(contextItemAttr, context);
            if (items.length > 0) {
                contextItem = items[0];
            }
        }

        // Create evaluation context
        // Use context-item if specified, otherwise use current context
        let evalContext: ExprContext;
        if (contextItem) {
            evalContext = context.clone([contextItem], 0);
        } else {
            evalContext = context.clone();
        }

        try {
            this.writeItems(evalContext, xpathExpr, output || this.outputDocument);
        } catch (error: any) {
            // Wrap XPath errors as XSLT dynamic errors
            throw new Error(`Dynamic XPath evaluation error in xsl:evaluate: ${error.message}`);
        }
    }

    /**
     * Implements `xsl:if`.
     * @param context The Expression Context.
     * @param template The template.
     * @param output The output.
     */
    protected *xsltIf(context: ExprContext, template: XNode, output?: XNode): Task {
        const test = xmlGetAttribute(template, 'test');
        if (this.xPath.xPathEval(test, context).booleanValue()) {
            yield this.xsltChildNodes(context, template, output);
        }
    }

    /**
     * Common implementation for `<xsl:import>` and `<xsl:include>`.
     * @param context The Expression Context.
     * @param template The template.
     * @param output The output.
     * @param isImport Whether this is an import (true) or include (false).
     */
    /**
     * Loads everything a stylesheet imports and includes, directly or not, and
     * arranges the declarations by import precedence (XSLT 1.0 section 2.6).
     * This has to be done before processing any declaration, since they may refer to
     * declarations of other modules, in any direction.
     * @param root The root element of the main stylesheet.
     * @returns The stylesheet tree.
     */
    private async loadStylesheetTree(root: XNode): Promise<StylesheetTree> {
        const staticContext = this.createStaticContext(xmlGetAttribute(root, 'version') || this.version);
        const tree: StylesheetTree = { levels: [], staticContext };
        const uri = this.options.stylesheetUri;
        await this.loadStylesheetLevel(root, tree, uri ? [uri] : [], new Map());

        // Levels are added to the tree after the ones they import, so their
        // order is the order of import precedence.
        const mainIndex = tree.levels.length - 1;
        tree.levels.forEach((level, index) => {
            level.importPrecedence = index - mainIndex;
            level.lowestImportedPrecedence -= mainIndex;
            for (const template of level.templates) {
                this.templateLevels.set(template, level);
            }
            for (const moduleRoot of level.roots) {
                this.stylesheetTrees.set(moduleRoot, tree);
            }
        });

        return tree;
    }

    /**
     * Loads a stylesheet module, the modules it includes, and the levels they import,
     * and adds the resulting levels to the tree.
     * @param root The root element of the module.
     * @param tree The tree to add the levels to.
     * @param ancestors The URIs of the modules being loaded, to detect circular references.
     * The last one is the URI of this module. It is empty if the URI of the main one is not known.
     * @param sources The text of the modules fetched so far, by URI.
     */
    private async loadStylesheetLevel(
        root: XNode,
        tree: StylesheetTree,
        ancestors: string[],
        sources: Map<string, string>
    ): Promise<void> {
        const level: StylesheetLevel = {
            importPrecedence: 0,
            lowestImportedPrecedence: tree.levels.length,
            roots: [],
            declarations: [],
            templates: []
        };
        const included = new Set<string>();

        const addModule = async (moduleRoot: XNode, moduleAncestors: string[]): Promise<void> => {
            level.roots.push(moduleRoot);
            let importsDone = false;
            const isUsed = this.isUsed(moduleRoot, tree.staticContext);

            // The elements that are not used are removed from the module.
            for (const child of [...moduleRoot.childNodes]) {
                if (child.nodeType !== DOM_ELEMENT_NODE) {
                    level.declarations.push(child);
                    continue;
                }
                if (!isUsed || !this.applyUseWhen(child, tree.staticContext)) {
                    moduleRoot.removeChild(child);
                    continue;
                }
                this.declareStaticVariable(child, tree.staticContext);

                const isImport = this.isXsltElement(child, 'import');
                // Since XSLT 3.0, it can be after other declarations, such as the static parameters.
                if (isImport && importsDone && tree.staticContext.xsltVersion !== '3.0') {
                    throw new Error('<xsl:import> should be the first child node of <xsl:stylesheet> or <xsl:transform>.');
                }
                importsDone = importsDone || !isImport;

                if (!isImport && !this.isXsltElement(child, 'include')) {
                    level.declarations.push(child);
                    if (this.isXsltElement(child, 'template')) {
                        level.templates.push(child);
                    }
                    continue;
                }

                const elementName = isImport ? 'xsl:import' : 'xsl:include';
                const reference = xmlGetAttribute(child, 'href');
                if (!reference) {
                    throw new Error(`<${elementName}> with no href attribute defined.`);
                }
                const href = resolveUri(reference, moduleAncestors[moduleAncestors.length - 1]);

                if (moduleAncestors.includes(href)) {
                    this.warningsCallback(`XSLT Warning: <${elementName}> ignored: "${href}" imports or includes itself.`);
                    continue;
                }

                if (!isImport) {
                    if (included.has(href)) {
                        // Including the same module again would only duplicate its declarations.
                        continue;
                    }
                    included.add(href);
                }

                // A module imported twice is parsed twice: each copy has its own import precedence.
                const importedRoot = await this.loadStylesheetModule(href, elementName, sources);
                const importedAncestors = [...moduleAncestors, href];
                if (isImport) {
                    await this.loadStylesheetLevel(importedRoot, tree, importedAncestors, sources);
                } else {
                    await addModule(importedRoot, importedAncestors);
                }
            }
        };

        await addModule(root, ancestors);
        tree.levels.push(level);
    }

    /** Whether an element, or one inside it, has a `use-when` attribute. */
    private hasUseWhen(element: XNode): boolean {
        return this.getUseWhen(element) !== undefined ||
            element.childNodes.some((child) => child.nodeType === DOM_ELEMENT_NODE && this.hasUseWhen(child));
    }

    /** Gives the `use-when` of an XSLT element, or the `xsl:use-when` of any other element. */
    private getUseWhen(element: XNode): string | undefined {
        const isInstruction = this.isXsltElement(element);
        return element.childNodes.find(
            (node) => node.nodeType === DOM_ATTRIBUTE_NODE &&
                (isInstruction ? node.nodeName === 'use-when' : this.isXsltElement(node, 'use-when'))
        )?.nodeValue;
    }

    /**
     * Creates the context of the static expressions of a stylesheet, which are evaluated before
     * there is a source document. They can only use the static variables.
     * @param version The version of the stylesheet.
     */
    private createStaticContext(version: string | null): ExprContext {
        const context = new ExprContext([new XDocument()], ['2.0', '3.0'].includes(version) ? version as '2.0' | '3.0' : '1.0');
        context.warningsCallback = this.warningsCallback;
        return context;
    }

    /** Evaluates the `use-when` of an element (XSLT 2.0 section 3.12). */
    private isUsed(element: XNode, context: ExprContext): boolean {
        const useWhen = this.getUseWhen(element);
        if (useWhen === undefined) {
            return true;
        }
        context.instruction = element;
        return this.xPath.xPathEval(useWhen, context).booleanValue();
    }

    /**
     * Removes the elements inside another one that are not used, by their `use-when`.
     * @param element The element.
     * @param context The context of the static expressions.
     * @returns Whether the element itself is used. If it isn't, the caller has to remove it.
     */
    private applyUseWhen(element: XNode, context: ExprContext): boolean {
        if (!this.isUsed(element, context)) {
            return false;
        }

        const unused = element.childNodes.filter(
            (child) => child.nodeType === DOM_ELEMENT_NODE && !this.applyUseWhen(child, context)
        );
        if (unused.length > 0) {
            // Whitespace is stripped before the elements are removed, since it could end up next to other text.
            const stripped = element.childNodes.filter((child) => this.isTextNode(child) && !this.xsltPassText(child));
            [...unused, ...stripped].forEach((child) => element.removeChild(child));
        }
        return true;
    }

    /**
     * Makes a variable or parameter with `static="yes"` available to the static expressions
     * after it (XSLT 3.0 section 9.7).
     * @param declaration A declaration of the stylesheet.
     * @param context The context of the static expressions.
     */
    private declareStaticVariable(declaration: XNode, context: ExprContext): void {
        const isParameter = this.isXsltElement(declaration, 'param');
        if (
            context.xsltVersion !== '3.0' ||
            !(isParameter || this.isXsltElement(declaration, 'variable')) ||
            !this.isYes(xmlGetAttribute(declaration, 'static') ?? 'no')
        ) {
            return;
        }

        const name = xmlGetAttribute(declaration, 'name');
        const given = isParameter && this.options.parameters.find((parameter) => parameter.name === name);
        context.instruction = declaration;
        context.setVariable(
            name,
            given
                ? this.convertValue(this.toNodeValue(given.value), declaration, context, 'XTTE0590')
                : runTask(this.computeVariable(context, declaration))
        );
    }

    /**
     * Fetches and parses a stylesheet module.
     * @param href The URI, already resolved.
     * @param elementName The name of the instruction, for error messages.
     * @param sources The text of the modules fetched so far, by URI.
     * @returns The root element of the module.
     */
    private async loadStylesheetModule(href: string, elementName: string, sources: Map<string, string>): Promise<XNode> {
        if (!sources.has(href)) {
            sources.set(href, await this.fetchFunction(href));
        }

        const root = this.xmlParser.xmlParse(sources.get(href), href).documentElement as XNode | null;
        if (root && (this.isXsltElement(root, 'stylesheet') || this.isXsltElement(root, 'transform'))) {
            return root;
        }

        const version = root ? this.getSimplifiedStylesheetVersion(root) : null;
        if (version === null) {
            throw new Error(
                `<${elementName}>: "${href}" is not a stylesheet. Its root element must be <xsl:stylesheet> or ` +
                '<xsl:transform>, or have an xsl:version attribute.'
            );
        }
        return this.expandSimplifiedStylesheet(root, version);
    }

    /**
     * Reads the version of a simplified stylesheet.
     * @param root The root element of the stylesheet, which is a literal result element.
     * @returns The value of its `xsl:version` attribute, or null if it doesn't have one.
     */
    private getSimplifiedStylesheetVersion(root: XNode): string | null {
        const attribute = root.childNodes.find(
            (n) => n.nodeType === DOM_ATTRIBUTE_NODE && this.isXsltElement(n, 'version')
        );
        return attribute ? attribute.nodeValue : null;
    }

    /**
     * Converts a simplified stylesheet, which is only a literal result element, to the
     * equivalent `<xsl:stylesheet>` with a template for the document node (XSLT 1.0 section 2.3).
     * @param literal The literal result element.
     * @param version The value of its `xsl:version` attribute.
     * @returns The `<xsl:stylesheet>` element.
     */
    private expandSimplifiedStylesheet(literal: XNode, version: string): XNode {
        const stylesheetDocument = this.xmlParser.xmlParse(
            '<xsl:stylesheet xmlns:xsl="http://www.w3.org/1999/XSL/Transform"><xsl:template match="/"/></xsl:stylesheet>'
        );
        stylesheetDocument.documentUri = literal.ownerDocument.documentUri;
        const stylesheet = stylesheetDocument.documentElement as XNode;
        domSetAttribute(stylesheet, 'version', version);

        const template = stylesheet.childNodes.find((n) => n.nodeType === DOM_ELEMENT_NODE);
        domAppendChild(template, literal);

        // The stylesheet of an instruction is found through its owner document.
        const adopt = (node: XNode) => {
            node.ownerDocument = stylesheetDocument;
            node.childNodes.filter((n) => n.nodeType !== DOM_ATTRIBUTE_NODE).forEach(adopt);
        };
        adopt(literal);

        return stylesheet;
    }

    /**
     * Finds the stylesheet tree an instruction belongs to.
     * @param node A node of a stylesheet.
     * @returns The tree, if the stylesheet was loaded by `loadStylesheetTree`.
     */
    private getStylesheetTree(node: XNode): StylesheetTree | undefined {
        return this.stylesheetTrees.get(node.ownerDocument.documentElement);
    }

    /**
     * Collects the template rules of the stylesheet an instruction belongs to, including
     * the ones it imports and includes.
     * @param node A node of the stylesheet.
     * @param mode The mode, or `null` for the default mode.
     * @returns The template rules, with their priority metadata.
     */
    private collectTemplates(node: XNode, mode: string | null): TemplatePriorityInterface[] {
        const tree = this.getStylesheetTree(node);
        const templates = tree
            ? tree.levels.reduce((all: XNode[], level) => all.concat(level.templates), [])
            : node.ownerDocument.documentElement.childNodes;
        return collectAndExpandTemplates(templates, mode, this.xPath, this.templateLevels);
    }

        /**
         * Implements `<xsl:package>` (XSLT 3.0 Section 3.6).
         * Defines a package of XSLT components with controlled visibility.
         * @param context The Expression Context.
         * @param template The xsl:package element.
         * @param output The output node.
         */
        protected async xsltPackage(context: ExprContext, template: XNode, output?: XNode) {
            // Check XSLT version
            const version = xmlGetAttribute(template, 'version') || this.version;
            if (!version || parseFloat(version) < 3.0) {
                throw new Error('<xsl:package> is only supported in XSLT 3.0 or later.');
            }

            // Get package attributes
            const name = xmlGetAttribute(template, 'name');
            const packageVersion = xmlGetAttribute(template, 'package-version');
            const declaredModes = (xmlGetAttribute(template, 'declared-modes') || 'yes') as 'yes' | 'no';
            const inputTypeAnnotations = (xmlGetAttribute(template, 'input-type-annotations') || 'unspecified') as 'preserve' | 'strip' | 'unspecified';

            if (!name) {
                throw new Error('<xsl:package> requires a "name" attribute.');
            }

            // Mark as loading for circular dependency detection (if not already marked by loadAndRegisterPackage)
            const packageKey = packageVersion ? `${name}@${packageVersion}` : name;
            const wasAlreadyLoading = this.packageRegistry.isLoading(packageKey);
            if (!wasAlreadyLoading) {
                this.packageRegistry.beginLoading(packageKey);
            }

            // Create package structure
            const pkg: XsltPackageInterface = {
                name,
                version: packageVersion,
                root: template,
                components: new Map(),
                usedPackages: new Map(),
                isTopLevel: this.currentPackage === null,
                overrides: new Map(),
                modes: new Map(),
                declaredModes,
                inputTypeAnnotations
            };

            // Save previous package context
            const previousPackage = this.currentPackage;
            this.currentPackage = pkg;

            try {
                // Register the package
                this.packageRegistry.register(pkg);

                    // Process package like a stylesheet (templates, variables, keys, etc.)
                    await this.xsltTransformOrStylesheet(context, template, output);
            } finally {
                // Only end loading if we started it (not if loadAndRegisterPackage did)
                if (!wasAlreadyLoading) {
                    this.packageRegistry.endLoading(packageKey);
                }
                // Restore previous package context
                this.currentPackage = previousPackage;
            }
        }

        /**
         * Loads and registers an external package.
         * Creates a temporary context and processes the package document.
         *
         * @param name The package name/URI.
         * @param packageDoc The parsed package document.
         * @param version Optional semantic version string.
         */
        protected async loadAndRegisterPackage(name: string, packageDoc: XNode, version?: string): Promise<void> {
            // Detect circular dependencies
            const packageKey = version ? `${name}@${version}` : name;

            if (!this.packageRegistry.beginLoading(packageKey)) {
                throw new Error(`Circular package dependency detected: "${packageKey}".`);
            }

            try {
                if (packageDoc instanceof XDocument && this.hasUseWhen(packageDoc.documentElement)) {
                    packageDoc = copyDocument(packageDoc);
                }
                // Find the xsl:package root element
                let packageRoot = packageDoc;
                if (packageDoc.nodeType === DOM_DOCUMENT_NODE) {
                    for (const child of packageDoc.childNodes) {
                        if (child.nodeType === DOM_ELEMENT_NODE && this.isXsltElement(child, 'package')) {
                            packageRoot = child;
                            break;
                        }
                    }
                }

                // Process as package
                if (packageRoot && this.isXsltElement(packageRoot, 'package')) {
                    // Override the name and version if provided
                    if (name && !xmlGetAttribute(packageRoot, 'name')) {
                        domSetAttribute(packageRoot, 'name', name);
                    }
                    if (version && !xmlGetAttribute(packageRoot, 'package-version')) {
                        domSetAttribute(packageRoot, 'package-version', version);
                    }

                    // Create a temporary context for processing
                    const tempContext = new ExprContext([packageRoot]);
                    tempContext.documentLoader = this.documentLoader;
                    tempContext.collectionLoader = this.collectionLoader;
                    tempContext.textLoader = this.textLoader;
                    tempContext.findDecimalFormat = this.findDecimalFormat.bind(this);

                    // We don't need output for package registration, just to process the package definition
                    await this.xsltPackage(tempContext, packageRoot);
                } else {
                    throw new Error('Package document does not contain an xsl:package root element.');
                }
            } finally {
                this.packageRegistry.endLoading(packageKey);
            }
        }

        /**
         * Implements `<xsl:use-package>` (XSLT 3.0 Section 3.7).
         * Imports another package and makes its public components available.
         * @param context The Expression Context.
         * @param template The xsl:use-package element.
         * @param output The output node.
         */
        protected async xsltUsePackage(context: ExprContext, template: XNode, output?: XNode) {
            if (!this.currentPackage) {
                throw new Error('<xsl:use-package> can only appear as a child of <xsl:package>.');
            }

            // Get package reference
            const name = xmlGetAttribute(template, 'name');
            const packageVersion = xmlGetAttribute(template, 'package-version');

            if (!name) {
                throw new Error('<xsl:use-package> requires a "name" attribute.');
            }

            // Check for circular dependency - if the package is currently being loaded, it's a circular reference
            const packageKey = packageVersion ? `${name}@${packageVersion}` : name;
            if (this.packageRegistry.isLoading(packageKey)) {
                throw new Error(`Circular package dependency detected: "${packageKey}".`);
            }

            // Try to load the package from registry first
            let usedPackage = this.packageRegistry.get(name, packageVersion);

            // If not found and loader exists, try loading
            if (!usedPackage && this.packageLoader) {
                try {
                    const packageDoc = await this.packageLoader(name, packageVersion);
                    if (packageDoc) {
                        // Parse and register the package
                        await this.loadAndRegisterPackage(name, packageDoc, packageVersion);
                        usedPackage = this.packageRegistry.get(name, packageVersion);
                    }
                } catch (error) {
                    // If this is a circular dependency error, rethrow it
                    if (error instanceof Error && error.message.includes('Circular package dependency')) {
                        throw error;
                    }
                    // Otherwise, continue to error message below
                }
            }

            if (!usedPackage) {
                throw new Error(
                    `Package "${name}"${packageVersion ? `@${packageVersion}` : ''} not found. ` +
                    (this.packageLoader ? 'Package loader failed to load the package.' : 'Packages must be loaded before they can be used.')
                );
            }

            // Create used package entry
            const usedPkg: UsedPackageInterface = {
                package: usedPackage,
                acceptedComponents: new Map()
            };

            // Store in current package
            const key = packageVersion ? `${name}@${packageVersion}` : name;
            this.currentPackage.usedPackages.set(key, usedPkg);

            // Process xsl:accept and xsl:override children
            for (const child of template.childNodes) {
                if (this.isXsltElement(child, 'accept')) {
                    this.xsltAccept(context, child);
                } else if (this.isXsltElement(child, 'override')) {
                    this.xsltOverride(context, child, output);
                }
            }

            // Register accepted variables in the context
            this.registerAcceptedVariables(context);

            // Refresh function registry so accepted/overridden functions are available
            this.registerUserDefinedFunctionsInContext(context);

            // Validate that all abstract components have been overridden (Phase 4.5)
            usedPackage.components.forEach((component, key) => {
                if (component.visibility === 'abstract') {
                    const hasOverride = this.currentPackage!.overrides.has(key);
                    if (!hasOverride) {
                        throw new Error(
                            `Abstract component "${component.name || component.match || key}" from package "${name}" must be overridden.`
                        );
                    }
                }
            });
        }

        /**
         * Implements `<xsl:expose>` (XSLT 3.0 Section 3.8).
         * Marks a component as visible outside the package.
         * @param context The Expression Context.
         * @param template The xsl:expose element.
         */
        protected xsltExpose(context: ExprContext, template: XNode) {
            if (!this.currentPackage) {
                throw new Error('<xsl:expose> can only appear as a child of <xsl:package>.');
            }

            // Get exposure attributes
            const componentType = xmlGetAttribute(template, 'component') as ComponentType;
            const names = xmlGetAttribute(template, 'names');
            const visibility = (xmlGetAttribute(template, 'visibility') || 'public') as ComponentVisibility;

            if (!componentType) {
                throw new Error('<xsl:expose> requires a "component" attribute (template, function, variable, attribute-set, mode).');
            }

            // Parse names (can be space-separated list or wildcard '*')
            const nameList = names === '*' ? ['*'] : (names ? names.split(/\s+/) : []);

            if (nameList.length === 0) {
                throw new Error('<xsl:expose> requires a "names" attribute.');
            }

            // Mark components as exposed
            // For xsl:expose, we need to find the actual component definitions in the package
            // and register them with their actual nodes
            for (const name of nameList) {
                // Find the actual component in the package root
                const actualComponent = this.findComponentInPackageRoot(
                    this.currentPackage.root,
                    componentType,
                    name === '*' ? null : name
                );

                if (actualComponent) {
                    const component: PackageComponentInterface = {
                        type: componentType,
                            name: actualComponent.name || (name !== '*' ? name : undefined),
                        match: actualComponent.match,
                        mode: actualComponent.mode,
                        visibility,
                        overridable: visibility !== 'final',
                        node: actualComponent.node,
                        priority: actualComponent.priority
                    };

                    const key = makeComponentKey(component);
                    this.currentPackage.components.set(key, component);
                } else if (name !== '*') {
                    // Only warn for specific names, not wildcards
                    // Wildcard might not match anything yet
                }
            }
        }

        /**
         * Find a component definition in the package root.
         * @param packageRoot The package root element
         * @param type The component type to find
         * @param name The component name (null for all matching type)
         * @returns Component information or null if not found
         */
        private findComponentInPackageRoot(
            packageRoot: XNode,
            type: ComponentType,
            name: string | null
        ): { node: XNode; name?: string; match?: string; mode?: string | null; priority?: number } | null {
            for (const child of packageRoot.childNodes) {
                if (child.nodeType !== DOM_ELEMENT_NODE) {
                    continue;
                }

                // Match by component type
                if (type === 'template' && this.isXsltElement(child, 'template')) {
                    const templateName = xmlGetAttribute(child, 'name');
                    const match = xmlGetAttribute(child, 'match');
                    const mode = xmlGetAttribute(child, 'mode');

                    // If name is specified, match by name
                    if (name) {
                        if (templateName === name) {
                            return { node: child, name: templateName, match, mode };
                        }
                    } else {
                        // Return first template for wildcard
                        return { node: child, name: templateName, match, mode };
                    }
                } else if (type === 'function' && this.isXsltElement(child, 'function')) {
                    const functionName = xmlGetAttribute(child, 'name');
                    if (!name || functionName === name) {
                        return { node: child, name: functionName };
                    }
                } else if (type === 'variable' && this.isXsltElement(child, 'variable')) {
                    const varName = xmlGetAttribute(child, 'name');
                    if (!name || varName === name) {
                        return { node: child, name: varName };
                    }
                } else if (type === 'attribute-set' && this.isXsltElement(child, 'attribute-set')) {
                    const setName = xmlGetAttribute(child, 'name');
                    if (!name || setName === name) {
                        return { node: child, name: setName };
                    }
                }
            }

            return null;
        }

        /**
         * Implements `<xsl:accept>` (XSLT 3.0 Section 3.9).
         * Accepts and optionally overrides a component from a used package.
         * @param context The Expression Context.
         * @param template The xsl:accept element.
         */
        protected xsltAccept(context: ExprContext, template: XNode) {
            if (!this.currentPackage) {
                throw new Error('<xsl:accept> can only appear as a child of <xsl:use-package>.');
            }

            // Get accept attributes
            const componentType = xmlGetAttribute(template, 'component') as ComponentType;
            const names = xmlGetAttribute(template, 'names');
            const visibilityOverride = xmlGetAttribute(template, 'visibility') as ComponentVisibility | undefined;

            if (!componentType) {
                throw new Error('<xsl:accept> requires a "component" attribute.');
            }

            if (!names) {
                throw new Error('<xsl:accept> requires a "names" attribute.');
            }

            // Parse names
            const nameList = names === '*' ? ['*'] : names.split(/\s+/);

            // Find the parent xsl:use-package to determine which package we're accepting from
            const parentUsePackage = template.parentNode;
            if (!parentUsePackage || !this.isXsltElement(parentUsePackage, 'use-package')) {
                throw new Error('<xsl:accept> must be a child of <xsl:use-package>.');
            }

            const packageName = xmlGetAttribute(parentUsePackage, 'name');
            const packageVersion = xmlGetAttribute(parentUsePackage, 'package-version');
            const key = packageVersion ? `${packageName}@${packageVersion}` : packageName;

            const usedPkg = this.currentPackage.usedPackages.get(key);
            if (!usedPkg) {
                throw new Error(`Internal error: used package "${key}" not found.`);
            }

            // Look up and accept components from the used package
            const componentsToAccept = this.findComponentsInPackage(
                usedPkg.package,
                componentType,
                nameList
            );

            // Validate and accept each component
            for (const component of componentsToAccept) {
                // Check if component is visible (not from the same package, so fromPackage = false)
                if (!isComponentVisible(component, false)) {
                    const componentName = component.name || component.match || 'unnamed';
                    throw new Error(
                        `Cannot accept private component "${componentName}" of type "${componentType}" ` +
                        `from package "${usedPkg.package.name}".`
                    );
                }

                // Create accepted component with tracking information
                const acceptedComponent: PackageComponentInterface = {
                    ...component,
                    sourcePackage: usedPkg.package.name,
                    isAccepted: true,
                    effectiveVisibility: visibilityOverride || component.visibility
                };

                const componentKey = makeComponentKey(acceptedComponent);
                usedPkg.acceptedComponents.set(componentKey, acceptedComponent);
            }
        }

        /**
         * Implements <xsl:override> (XSLT 3.0 Section 3.7.2).
         * Overrides components from a used package.
         */
        protected xsltOverride(context: ExprContext, template: XNode, output?: XNode) {
            if (!this.currentPackage) {
                throw new Error('<xsl:override> can only appear as a child of <xsl:use-package>.');
            }

            // Validate parent is xsl:use-package
            const parentUsePackage = template.parentNode;
            if (!parentUsePackage || !this.isXsltElement(parentUsePackage, 'use-package')) {
                throw new Error('<xsl:override> must be a child of <xsl:use-package>.');
            }

            const packageName = xmlGetAttribute(parentUsePackage, 'name');
            const packageVersion = xmlGetAttribute(parentUsePackage, 'package-version');
            const key = packageVersion ? `${packageName}@${packageVersion}` : packageName;

            const usedPkg = this.currentPackage.usedPackages.get(key);
            if (!usedPkg) {
                throw new Error(`Internal error: used package "${key}" not found.`);
            }

            // Process each child element as an override
            for (let i = 0; i < template.childNodes.length; i++) {
                const child = template.childNodes[i];
                if (child.nodeType !== DOM_ELEMENT_NODE) {
                    continue;
                }

                const localName = child.localName;

                // Determine component type from element name
                let componentType: ComponentType | null = null;
                let componentName: string | null = null;
                let componentMatch: string | null = null;

                switch (localName) {
                    case 'template':
                        componentType = 'template';
                        componentName = xmlGetAttribute(child, 'name');
                        componentMatch = xmlGetAttribute(child, 'match');
                        break;
                    case 'function':
                        componentType = 'function';
                        componentName = xmlGetAttribute(child, 'name');
                        break;
                    case 'variable':
                        componentType = 'variable';
                        componentName = xmlGetAttribute(child, 'name');
                        break;
                    case 'attribute-set':
                        componentType = 'attribute-set';
                        componentName = xmlGetAttribute(child, 'name');
                        break;
                    default:
                        throw new Error(`<xsl:override> does not support <xsl:${localName}> elements.`);
                }

                if (!componentType) {
                    continue;
                }

                // Find the original component in the used package
                // Check both accepted components and the package's own components
                let originalComponent: PackageComponentInterface | undefined;


                // First check accepted components (which we explicitly accepted)
                usedPkg.acceptedComponents.forEach((component) => {
                    if (component.type !== componentType) {
                        return;
                    }

                    // Match by name or match pattern
                    if (componentName && component.name === componentName) {
                        originalComponent = component;
                    } else if (componentMatch && component.match === componentMatch) {
                        originalComponent = component;
                    }
                });

                // If not found in accepted, check the package components directly
                if (!originalComponent) {
                    usedPkg.package.components.forEach((component) => {
                        if (component.type !== componentType) {
                            return;
                        }

                        // Match by name or match pattern
                        if (componentName && component.name === componentName) {
                            originalComponent = component;
                        } else if (componentMatch && component.match === componentMatch) {
                            originalComponent = component;
                        }
                    });
                }

                if (!originalComponent) {
                    const identifier = componentName || componentMatch || 'unnamed';
                    throw new Error(
                        `Cannot override component "${identifier}" of type "${componentType}": ` +
                        `component not found in package "${usedPkg.package.name}".`
                    );
                }

                // Verify it's overridable (not final)
                if (!canOverrideComponent(originalComponent)) {
                    const identifier = componentName || componentMatch || 'unnamed';
                    throw new Error(
                        `Cannot override component "${identifier}" of type "${componentType}": ` +
                        `component is marked as "final" in package "${usedPkg.package.name}".`
                    );
                }

                // Create the overriding component
                const overridingComponent: PackageComponentInterface = {
                    type: componentType,
                    name: componentName || undefined,
                    match: componentMatch || undefined,
                    mode: xmlGetAttribute(child, 'mode') || undefined,
                    visibility: originalComponent.visibility, // Inherit visibility from original
                    overridable: false, // Overrides cannot themselves be overridden (unless explicitly marked)
                    node: child,
                    sourcePackage: this.currentPackage.name,
                    isAccepted: false,
                    effectiveVisibility: originalComponent.visibility
                };

                // Store reference to original component in the overriding component
                // This allows xsl:original to find and call the original
                (overridingComponent as any).originalComponent = originalComponent;
                (overridingComponent.node as any).__originalComponent = originalComponent;

                // Register the override
                const componentKey = makeComponentKey(originalComponent);
                this.currentPackage.overrides.set(componentKey, overridingComponent);

                // Register overriding function definitions so they are available to XPath
                if (componentType === 'function') {
                    this.xsltFunction(child);
                }

                // Do not execute the overriding component during registration.
                // It will be selected/executed during transformation when matched.
            }
        }

        /**
         * Find components in a package matching the given criteria.
         * Used by xsl:accept to locate components from used packages.
         *
         * @param pkg The package to search in
         * @param componentType The type of component to find
         * @param namePatterns Array of name patterns ('*' for all, or specific names)
         * @returns Array of matching components
         */
        private findComponentsInPackage(
            pkg: XsltPackageInterface,
            componentType: ComponentType,
            namePatterns: string[]
        ): PackageComponentInterface[] {
            const results: PackageComponentInterface[] = [];
            const isWildcard = namePatterns.includes('*');

            pkg.components.forEach((component, key) => {
                // Filter by component type
                if (component.type !== componentType) {
                    return;
                }

                // If wildcard, accept all components of this type
                if (isWildcard) {
                    results.push(component);
                    return;
                }

                // Otherwise, match by name
                const componentName = this.getComponentNameForMatching(component);
                if (componentName && namePatterns.includes(componentName)) {
                    results.push(component);
                }
            });

            return results;
        }

        /**
         * Get the name to use when matching components.
         * For named components (functions, variables, attribute-sets), returns the name.
         * For templates, returns the name if present, otherwise returns null (match-based templates).
         *
         * @param component The component to get the name from
         * @returns The component name for matching, or null if unnamed
         */
        private getComponentNameForMatching(component: PackageComponentInterface): string | null {
            switch (component.type) {
                case 'function':
                case 'variable':
                case 'attribute-set':
                case 'mode':
                    return component.name || null;
                case 'template':
                    // Only named templates can be matched by name in xsl:accept
                    return component.name || null;
                default:
                    return null;
            }
        }

        /**
         * Implements <xsl:original> (XSLT 3.0 Section 3.7.2).
         * Calls the original component from within an override.
         */
        protected *xsltOriginal(context: ExprContext, template: XNode, output?: XNode): Task {
            // Check if we're within an override context
            if (!this.currentOverrideContext && this.currentTemplateStack.length > 0) {
                const currentTemplate = this.currentTemplateStack[this.currentTemplateStack.length - 1].template;
                const templateOverrideContext = (currentTemplate as any).__originalComponent as PackageComponentInterface | undefined;
                if (templateOverrideContext) {
                    this.currentOverrideContext = templateOverrideContext;
                }
            }
            if (!this.currentOverrideContext) {
                throw new Error('<xsl:original> can only be used within an overriding component.');
            }

            const originalComponent = this.currentOverrideContext;
            const originalNode = originalComponent.node;

            // Execute the original component based on its type
            switch (originalComponent.type) {
                case 'template':
                    // Execute the original template's children
                    yield this.executeTemplateBody(context, originalNode, output);
                    break;

                case 'function':
                    // For functions, xsl:original would be called from within the override function body
                    // The actual function execution is handled by the function call mechanism
                    throw new Error('<xsl:original> for functions should be called as a function, not as an element.');

                case 'variable':
                    // For variables, execute the original variable definition
                    yield this.xsltVariable(context, originalNode, true);
                    break;

                case 'attribute-set':
                    // For attribute-sets, apply the original attribute set
                    if (originalComponent.name && output) {
                        yield this.applyAttributeSets(context, output, originalComponent.name);
                    }
                    break;

                default:
                    throw new Error(`<xsl:original> does not support component type "${originalComponent.type}".`);
            }
        }

        /**
         * Implements `<xsl:mode>` (XSLT 3.0 Section 3.5).
         * Declares a mode with visibility and other properties.
         * Only valid within an xsl:package.
         */
        protected xsltMode(context: ExprContext, template: XNode): void {
            if (!this.currentPackage) {
                throw new Error('<xsl:mode> can only appear as a child of <xsl:package>.');
            }

            const name = xmlGetAttribute(template, 'name');
            if (!name) {
                throw new Error('<xsl:mode> requires a "name" attribute.');
            }

            // Get mode properties
            const visibility = (xmlGetAttribute(template, 'visibility') || 'public') as ComponentVisibility;
            const streamableAttr = xmlGetAttribute(template, 'streamable');
            const onNoMatch = this.getOnNoMatch(template);
            const onMultipleMatch = xmlGetAttribute(template, 'on-multiple-match');

            const streamable = streamableAttr === 'yes';

            // Initialize modes map if not already done
            if (!this.currentPackage.modes) {
                this.currentPackage.modes = new Map();
            }

            // Register the mode with its properties
            const modeProperties: ModeProperties = {
                name,
                visibility,
                streamable,
                onNoMatch,
                onMultipleMatch
            };

            this.currentPackage.modes.set(name, modeProperties);

            // Also register as a component for tracking
            const componentKey = makeComponentKey({ type: 'mode', name, visibility } as any);
            if (!this.currentPackage.components.has(componentKey)) {
                this.currentPackage.components.set(componentKey, {
                    type: 'mode',
                    name,
                    visibility,
                    overridable: false,
                    node: template
                });
            }
        }

        /**
         * Get the effective component, checking for overrides first.
         * If the component has been overridden in the current package, returns the override.
         * Otherwise, returns the original component.
         * @param component The original component
         * @returns The effective component (override or original)
         */
        private getEffectiveComponent(component: PackageComponentInterface): PackageComponentInterface {
            if (!this.currentPackage) {
                return component;
            }

            const componentKey = makeComponentKey(component);
            const override = this.currentPackage.overrides.get(componentKey);
            return override || component;
        }

        /**
         * Collect templates from accepted components in used packages.
         * @param mode The mode to match (null for default mode)
         * @returns Array of template priority interfaces
         */
        private collectAcceptedTemplates(mode: string | null): TemplatePriorityInterface[] {
            const templates: TemplatePriorityInterface[] = [];

            if (!this.currentPackage) {
                return templates;
            }

            // Iterate through all used packages
            this.currentPackage.usedPackages.forEach((usedPkg, packageKey) => {
                // Look at accepted components
                usedPkg.acceptedComponents.forEach((component, componentKey) => {
                    if (component.type === 'template' && component.isAccepted) {
                        // Check for overrides - use the effective component
                        const effectiveComponent = this.getEffectiveComponent(component);
                        const templateNode = effectiveComponent.node;

                        // If this is an override, store the original for xsl:original
                        const isOverride = effectiveComponent !== component;
                        const originalForContext = isOverride ? component : undefined;

                        // Check if this template matches the requested mode
                        if (!matchesMode(templateNode, mode)) {
                            return;
                        }

                        // Only include templates with match patterns
                        const match = xmlGetAttribute(templateNode, 'match');
                        if (!match) {
                            return;
                        }

                        // Get priority
                        const priorityAttr = xmlGetAttribute(templateNode, 'priority');
                        const explicitPriority = priorityAttr ? parseFloat(priorityAttr) : null;

                        // Calculate default priority - use 0 as a safe default for accepted templates
                        const defaultPriority = component.priority || 0;
                        const effectivePriority = explicitPriority !== null && !isNaN(explicitPriority)
                            ? explicitPriority
                            : defaultPriority;

                        templates.push({
                            template: templateNode,
                            explicitPriority: explicitPriority !== null && !isNaN(explicitPriority) ? explicitPriority : null,
                            defaultPriority,
                            effectivePriority,
                            importPrecedence: 0, // Accepted templates have neutral precedence
                            documentOrder: 0,
                            matchPattern: match,
                            originalComponent: originalForContext // Store original for xsl:original support
                        });
                    }
                });
            });

            return templates;
        }

    /**
     * Implements `<xsl:stream>` (XSLT 3.0 Section 16).
     * Enables streaming processing of large documents.
     * @param context The Expression Context.
     * @param template The xsl:stream element.
     * @param output The output node.
     */
    protected xsltStream(context: ExprContext, template: XNode, output?: XNode): void {
        // Update streaming processor with current version
        this.streamingProcessor.setVersion(this.version);

        // Create child processor callback
        const childProcessor: StreamingChildProcessor = {
            processChildren: (ctx, tmpl, out) => runTask(this.xsltChildNodes(ctx, tmpl, out)),
            isXsltElement: (node, name) => this.isXsltElement(node, name)
        };

        this.streamingProcessor.processStream(context, template, output, childProcessor);
    }

    /**
     * Implements `<xsl:fork>` (XSLT 3.0 Section 17).
     * Creates multiple independent output branches from the input stream.
     * @param context The Expression Context.
     * @param template The xsl:fork element.
     * @param output The output node.
     */
    protected xsltFork(context: ExprContext, template: XNode, output?: XNode): void {
        // Create child processor callback
        const childProcessor: StreamingChildProcessor = {
            processChildren: (ctx, tmpl, out) => runTask(this.xsltChildNodes(ctx, tmpl, out)),
            isXsltElement: (node, name) => this.isXsltElement(node, name)
        };

        this.streamingProcessor.processFork(context, template, output, childProcessor);
    }

    /**
     * Implements `<xsl:merge>` (XSLT 3.0 Section 15).
     * Merges multiple sorted input sequences.
     * @param context The Expression Context.
     * @param template The xsl:merge element.
     * @param output The output node.
     */
    protected xsltMerge(context: ExprContext, template: XNode, output?: XNode): void {
        // Update streaming processor with current version
        this.streamingProcessor.setVersion(this.version);

        // Create child processor callback
        const childProcessor: StreamingChildProcessor = {
            processChildren: (ctx, tmpl, out) => runTask(this.xsltChildNodes(ctx, tmpl, out)),
            isXsltElement: (node, name) => this.isXsltElement(node, name)
        };

        this.streamingProcessor.processMerge(context, template, output, childProcessor);
    }

    /**
     * Implements `xsl:key`. The nodes are only collected when `key()` needs them.
     * @param context The Expression Context.
     * @param template The template.
     */
    protected xsltKey(context: ExprContext, template: XNode): void {
        // `name`, `match`, and `use` are required. Since XSLT 2.0, the content can replace `use`.
        const name: string = xmlGetAttribute(template, 'name');
        const match: string = xmlGetAttribute(template, 'match');
        const use: string = xmlGetAttribute(template, 'use');

        const hasContent = !this.isXslt10(context) && this.hasContent(template);
        if (use && hasContent) {
            throw new XPathDynamicError('XTSE1205', `<${template.nodeName}> must not have both a use attribute and content.`);
        }
        if (!name || !match || !(use || hasContent)) {
            let errorMessage = '<xsl:key> missing required parameters: ';
            if (!name) {
                errorMessage += 'name, ';
            }

            if (!match) {
                errorMessage += 'match, ';
            }

            if (!use) {
                errorMessage += 'use, ';
            }

            errorMessage = errorMessage.slice(0, -2);
            throw new Error(errorMessage);
        }

        if (!context.keys.has(name)) {
            context.keys.set(name, this.createKey(name));
        }
        context.keys.get(name).declarations.push(template);
    }

    /**
     * Creates a key without declarations.
     * @param name The name of the key.
     */
    private createKey(name: string): XsltKey {
        const declarations: XNode[] = [];
        const indexes = new WeakMap<XNode, Map<string, XNode[]>>();
        const incomplete = new Set<XNode>();
        const getIndex = (root: XNode, context: ExprContext) => {
            let index = indexes.get(root);
            if (!index) {
                if (incomplete.has(root)) {
                    throw new XPathDynamicError('XTDE0640', `The key "${name}" depends on itself.`);
                }
                incomplete.add(root);
                try {
                    index = runTask(this.indexKey(root, declarations, context));
                } finally {
                    incomplete.delete(root);
                }
                indexes.set(root, index);
            }
            return index;
        };
        return { declarations, getIndex };
    }

    /**
     * Collects the nodes of a tree that have a key, by key value.
     * @param root The root of the tree.
     * @param declarations The `xsl:key` elements of the key.
     * @param context A context of the transformation.
     */
    private *indexKey(root: XNode, declarations: XNode[], context: ExprContext): Task<Map<string, XNode[]>> {
        const index = new Map<string, XNode[]>();
        // A key can use global variables, but not the ones of the template that calls key().
        const keyContext = (context.globalContext ?? context).clone([root], 0);
        keyContext.root = root;

        // Each node is tested individually against the pattern, which can be relative, as in
        // "City", or absolute, as in "/Response/Content/Cities/City".
        for (const node of [root, ...this.collectAllDescendants(root)]) {
            const values = new Set<string>();
            for (const declaration of declarations) {
                keyContext.instruction = declaration;
                const match = xmlGetAttribute(declaration, 'match');
                if (nodeMatchesPattern(node, match, keyContext, this.matchResolver, this.xPath)) {
                    const use = xmlGetAttribute(declaration, 'use');
                    const nodeContext = keyContext.clone([node], 0);
                    const nodeValues: string[] = use
                        ? this.evaluateKeyValues(use, nodeContext)
                        : yield this.evaluateKeyContent(nodeContext, declaration);
                    nodeValues.forEach((value) => values.add(value));
                }
            }
            values.forEach((value) => {
                if (!index.has(value)) {
                    index.set(value, []);
                }
                index.get(value).push(node);
            });
        }
        return index;
    }

    /**
     * Evaluates the `use` attribute of `xsl:key`. The node has a key value for each node that
     * it gives (XSLT 1.0 section 12.2) or, since XSLT 2.0, for each item.
     */
    private evaluateKeyValues(use: string, context: ExprContext): string[] {
        if (!this.isXslt10(context)) {
            return this.xPath.xPathEvalSequence(use, context).map((item) => this.itemToString(item));
        }

        const result = this.xPath.xPathEval(use, context);
        return result instanceof NodeSetValue
            ? result.nodeSetValue().map((node: XNode) => xmlValue(node, true))
            : [result.stringValue()];
    }

    /** Evaluates the content of `xsl:key`, which gives a key value for each item (XSLT 2.0 section 16.3.1). */
    private *evaluateKeyContent(context: ExprContext, template: XNode): Task<string[]> {
        const fragment = this.createSequenceFragment();
        yield this.xsltChildNodes(context, template, fragment);
        return this.takeItems(fragment).map((item) => this.itemToString(item));
    }

    /**
     * Returns all descendant nodes of the given node, depth-first.
     * @param node The root node to traverse from.
     * @returns All descendant nodes.
     */
    private collectAllDescendants(node: XNode): XNode[] {
        const result: XNode[] = [];
        for (const child of node.childNodes || []) {
            result.push(child);
            result.push(...this.collectAllDescendants(child));
        }
        return result;
    }

    /**
     * Implements `xsl:message`.
     * Outputs a message to the console. If terminate="yes", throws an error to stop processing.
     * @param context The Expression Context.
     * @param template The `<xsl:message>` node.
     */
    protected *xsltMessage(context: ExprContext, template: XNode): Task {
        // The message is the value of `select`, since XSLT 2.0, followed by the content.
        const messageText = yield this.evaluateMessage(context, template);

        // Check the terminate attribute
        const terminate = xmlGetAttribute(template, 'terminate') || 'no';

        // Output the message to console
        console.log(`[xsl:message] ${messageText}`);

        // If terminate="yes", stop processing by throwing an error
        if (terminate === 'yes') {
            throw this.createMessageError(context, template, 'XTMM9000', `xsl:message terminated: ${messageText}`);
        }
    }

    /**
     * Implements `xsl:assert` (XSLT 3.0 section 23.2): stops the transformation if the value of
     * its `test` attribute is false, or can't be computed.
     * @param context The Expression Context.
     * @param template The `<xsl:assert>` node.
     */
    protected *xsltAssert(context: ExprContext, template: XNode): Task {
        const test = xmlGetAttribute(template, 'test');
        if (!test) {
            throw new XPathDynamicError('XTSE0010', `<${template.nodeName}> requires a test attribute.`);
        }

        let failure = '';
        try {
            if (this.xPath.xPathEval(test, context).booleanValue()) {
                return;
            }
        } catch (error) {
            // A static error is a mistake in the expression, not a failed assertion
            if (/^XPST/.test(error?.code)) {
                throw error;
            }
            failure = ` (${error?.message ?? error})`;
        }

        const message = (yield this.evaluateMessage(context, template)) || test;
        throw this.createMessageError(context, template, 'XTMM9001', `xsl:assert failed: ${message}${failure}`);
    }

    /** Evaluates the text of `xsl:message` or `xsl:assert`. */
    private *evaluateMessage(context: ExprContext, template: XNode): Task<string> {
        const select = this.isXslt10(context) ? null : xmlGetAttribute(template, 'select');
        const documentFragment = domCreateDocumentFragment(this.outputDocument);
        yield this.xsltChildNodes(context, template, documentFragment);
        return (select ? this.evaluateSelectText(context, select) : '') + xmlValue(documentFragment);
    }

    /**
     * Creates the error of `xsl:message` or `xsl:assert`, with the code in its `error-code`
     * attribute, which `xsl:catch` can use.
     */
    private createMessageError(context: ExprContext, template: XNode, defaultCode: string, message: string): Error {
        const errorCode = this.evaluateOptionalAttribute(template, 'error-code', context)?.trim();
        const [, uri, prefix, name] = /^(?:Q\{([^}]*)\}|([^:]+):)?([^:]+)$/.exec(errorCode ?? '') ?? [];
        const error = new XPathDynamicError(name ?? defaultCode, message);
        if (name) {
            const namespaceUri = uri ?? (prefix ? this.resolveNamespaceUriForPrefix(template, prefix) : '');
            return Object.assign(error, namespaceUri === null ? {} : { namespaceUri });
        }
        return error;
    }

    /**
     * Implements `xsl:namespace-alias`.
     * Declares that a namespace URI in the stylesheet should be replaced by a different
     * namespace URI in the output.
     * @param template The `<xsl:namespace-alias>` node.
     */
    protected xsltNamespaceAlias(template: XNode) {
        const stylesheetPrefix = xmlGetAttribute(template, 'stylesheet-prefix');
        const resultPrefix = xmlGetAttribute(template, 'result-prefix');

        if (!stylesheetPrefix || !resultPrefix) {
            throw new Error('<xsl:namespace-alias> requires both stylesheet-prefix and result-prefix attributes.');
        }

        // Store the alias mapping
        // "#default" represents the default namespace (no prefix)
        this.namespaceAliases.set(stylesheetPrefix, resultPrefix);
    }

    /**
     * Implements `xsl:number`.
     * Inserts a formatted number into the result tree.
     * @param context The Expression Context.
     * @param template The `<xsl:number>` node.
     * @param output The output node.
     */
    protected xsltNumber(context: ExprContext, template: XNode, output?: XNode) {
        const value = xmlGetAttribute(template, 'value');
        const level = xmlGetAttribute(template, 'level') || 'single';
        const count = xmlGetAttribute(template, 'count');
        const from = xmlGetAttribute(template, 'from');
        if (value && !this.isXslt10(context) && xmlGetAttribute(template, 'select')) {
            throw new XPathDynamicError('XTSE0975', `<${template.nodeName}> must not have both value and select.`);
        }
        const format = this.evaluateOptionalAttribute(template, 'format', context) || '1';
        const formatOptions: NumberFormatOptions = {
            lang: this.evaluateOptionalAttribute(template, 'lang', context),
            letterValue: this.evaluateOptionalAttribute(template, 'letter-value', context),
            groupingSeparator: this.evaluateOptionalAttribute(template, 'grouping-separator', context),
            groupingSize: this.evaluateOptionalAttribute(template, 'grouping-size', context),
            isOrdinal: !this.isXslt10(context) && !!this.evaluateOptionalAttribute(template, 'ordinal', context)
        };

        let numbers: number[];

        if (value) {
            // If value attribute is present, evaluate it as an XPath expression
            numbers = this.evaluateNumbers(value, context);
        } else {
            // Otherwise, count nodes based on level, count, and from attributes
            numbers = this.xsltNumberCount(this.selectNumberedNode(context, template), level, count, from);
        }

        // Format the numbers (handles both single and multiple levels)
        const formattedNumber = this.xsltFormatNumbers(numbers, format, formatOptions);

        // Create text node with the formatted number
        const textNode = domCreateTextNode(this.outputDocument, formattedNumber);
        const targetOutput = output || this.outputDocument;
        textNode.siblingPosition = targetOutput.childNodes.length;
        domAppendChild(targetOutput, textNode);
    }

    /** Evaluates the `value` of `xsl:number`. Since XSLT 2.0, it can have several numbers, as in `1.2.3`. */
    private evaluateNumbers(value: string, context: ExprContext): number[] {
        if (this.isXslt10(context)) {
            return [Math.round(this.xPath.xPathEval(value, context).numberValue())];
        }
        return this.xPath.xPathEvalSequence(value, context).map((item) => {
            const number = typeof item === 'boolean'
                ? Number(item)
                : new StringValue(this.itemToString(item)).numberValue();
            return Math.round(number);
        });
    }

    /**
     * Gives the context to count nodes in: its node is the one that `xsl:number` numbers,
     * which is the one in `select`, or the current one (XSLT 2.0 section 12.2).
     */
    private selectNumberedNode(context: ExprContext, template: XNode): ExprContext {
        const select = this.isXslt10(context) ? null : xmlGetAttribute(template, 'select');
        if (!select) {
            if (context.nodeList[context.position] instanceof ItemNode) {
                throw new XPathDynamicError(
                    'XTTE0990',
                    `<${template.nodeName}> without value or select needs a node, but the current item is not a node.`
                );
            }
            return context;
        }

        const items = this.xPath.xPathEvalSequence(select, context);
        if (items.length !== 1 || !(items[0] instanceof XNode)) {
            throw new XPathDynamicError('XTTE1000', `<${template.nodeName}>: "${select}" must give a single node.`);
        }
        return context.clone(items, 0);
    }

    /**
     * Counts nodes for xsl:number based on level, count, and from attributes.
     * @param context The Expression Context.
     * @param level The counting level: 'single', 'multiple', or 'any'.
     * @param count Pattern to match nodes to count.
     * @param from Pattern to define counting boundary.
     * @returns Array of count values (single element for 'single'/'any', multiple for 'multiple').
     */
    protected xsltNumberCount(context: ExprContext, level: string, count: string | null, from: string | null): number[] {
        const currentNode = context.nodeList[context.position];

        // By default, nodes with the same type and name as the current node are counted
        const isCounted = (node: XNode) => {
            if (count) {
                return this.nodeMatchesPattern(node, count, context);
            }
            return node.nodeType === currentNode.nodeType &&
                (node.localName || node.nodeName) === (currentNode.localName || currentNode.nodeName) &&
                (node.namespaceUri || '') === (currentNode.namespaceUri || '');
        };

        switch (level) {
            case 'single': {
                // Find the first ancestor-or-self that matches count pattern
                // If from is specified, stop at the from boundary
                let node: XNode | null = currentNode;
                while (node) {
                    if (isCounted(node)) {
                        // Count preceding siblings (plus 1 for self) that match
                        let num = 1;
                        let sibling = node.previousSibling;
                        while (sibling) {
                            if (isCounted(sibling)) {
                                num++;
                            }
                            sibling = sibling.previousSibling;
                        }
                        return [num];
                    }
                    // Check if we've hit the from boundary
                    if (from && this.nodeMatchesPattern(node, from, context)) {
                        break;
                    }
                    node = node.parentNode;
                }
                // No ancestor-or-self matches: an empty list (XSLT 1.0 §7.7).
                return [];
            }
            case 'multiple': {
                // Build hierarchical number by walking up ancestor chain
                // Each level counts position among siblings matching count pattern
                const numbers: number[] = [];
                let node: XNode | null = currentNode;

                // First, collect all ancestors matching count pattern (up to from boundary)
                const matchingAncestors: XNode[] = [];
                while (node) {
                    if (isCounted(node)) {
                        matchingAncestors.push(node);
                    }
                    // Check if we've hit the from boundary
                    if (from && this.nodeMatchesPattern(node, from, context)) {
                        break;
                    }
                    node = node.parentNode;
                }

                // Process from outermost to innermost (reverse order)
                for (let i = matchingAncestors.length - 1; i >= 0; i--) {
                    const ancestor = matchingAncestors[i];
                    let num = 1;
                    let sibling = ancestor.previousSibling;
                    while (sibling) {
                        if (isCounted(sibling)) {
                            num++;
                        }
                        sibling = sibling.previousSibling;
                    }
                    numbers.push(num);
                }

                return numbers;
            }
            case 'any': {
                // Count all preceding nodes in document order that match
                // If from is specified, only count nodes after the from boundary
                let num = 0;
                const allNodes = this.getAllPrecedingNodes(currentNode, from, context);

                // Count self if it matches
                if (isCounted(currentNode)) {
                    num = 1;
                }

                for (const node of allNodes) {
                    if (isCounted(node)) {
                        num++;
                    }
                }
                return [num];
            }
            default:
                return [1];
        }
    }

    /**
     * Checks if a node matches a pattern (supports simple names and union patterns).
     * @param node The node to check.
     * @param pattern The pattern (node name, wildcard, or union like "a|b|c").
     * @param context The Expression Context, for the namespaces.
     * @returns True if the node matches.
     */
    protected nodeMatchesPattern(node: XNode, pattern: string, context: ExprContext): boolean {
        // Handle union patterns (e.g., "chapter|section|para")
        if (pattern.includes('|')) {
            const alternatives = pattern.split('|').map(p => p.trim());
            return alternatives.some(alt => this.nodeMatchesSinglePattern(node, alt, context));
        }
        return this.nodeMatchesSinglePattern(node, pattern, context);
    }

    /**
     * Checks if a node matches a single (non-union) pattern.
     * @param node The node to check.
     * @param pattern The pattern (node name or wildcard).
     * @param context The Expression Context, for the namespaces.
     * @returns True if the node matches.
     */
    protected nodeMatchesSinglePattern(node: XNode, pattern: string, context: ExprContext): boolean {
        if (pattern === '*') {
            return node.nodeType === DOM_ELEMENT_NODE;
        }
        if (pattern === 'node()') {
            return true;
        }
        if (pattern === 'text()') {
            return this.isTextNode(node);
        }
        if (pattern === 'comment()') {
            return node.nodeType === DOM_COMMENT_NODE;
        }
        if (pattern.startsWith('processing-instruction')) {
            return node.nodeType === DOM_PROCESSING_INSTRUCTION_NODE;
        }
        return matchesNamePattern(node, pattern, context) ?? false;
    }

    /**
     * Gets the nodes that precede the given node in document order, including its ancestors,
     * as `level="any"` of `xsl:number` requires (XSLT 1.0 section 7.7). Attributes are left out.
     * @param node The reference node.
     * @param fromPattern Optional pattern to define counting boundary. The nodes up to the
     *                    closest match, and the match itself, are left out.
     * @param context The Expression Context, for the namespaces.
     * @returns Array of preceding nodes, closest first.
     */
    protected getAllPrecedingNodes(node: XNode, fromPattern: string | null, context: ExprContext): XNode[] {
        const result: XNode[] = [];

        let current = this.getPreviousNode(node);
        while (current) {
            if (fromPattern && this.nodeMatchesPattern(current, fromPattern, context)) {
                break;
            }
            result.push(current);
            current = this.getPreviousNode(current);
        }

        return result;
    }

    /**
     * Gets the node right before the given node in document order, without attributes.
     * @param node The reference node.
     * @returns The previous node, or null for the first one.
     */
    protected getPreviousNode(node: XNode): XNode | null {
        // The attributes of an element are kept among its children.
        const skipAttributes = (candidate: XNode | null) => {
            while (candidate && candidate.nodeType === DOM_ATTRIBUTE_NODE) {
                candidate = candidate.previousSibling;
            }
            return candidate;
        };

        let previous = node.nodeType === DOM_ATTRIBUTE_NODE ? null : skipAttributes(node.previousSibling);
        if (!previous) {
            return node.parentNode;
        }

        // The last descendant of the previous sibling
        let lastChild = skipAttributes(previous.lastChild);
        while (lastChild) {
            previous = lastChild;
            lastChild = skipAttributes(previous.lastChild);
        }
        return previous;
    }

    /**
     * Formats an array of numbers according to the format string.
     * For level="multiple", numbers like [1, 2, 3] with format "1.1.1" produce "1.2.3".
     * @param numbers The numbers to format.
     * @param format The format string (e.g., "1", "1.1", "1.a.i").
     * @param options The other formatting attributes of `xsl:number`.
     * @returns The formatted number string.
     */
    protected xsltFormatNumbers(numbers: number[], format: string, options: NumberFormatOptions): string {
        // An empty list of numbers (no node matched `count`) formats to nothing.
        if (numbers.length === 0) return '';

        const { prefix, tokens, separators, suffix } = this.parseFormatString(format);

        let result = prefix;
        for (let i = 0; i < numbers.length; i++) {
            // Numbers past the last format token reuse the last token (XSLT 1.0 §7.7.1).
            const tokenIndex = Math.min(i, tokens.length - 1);
            if (i > 0) {
                // A number is separated from the previous one by the separator
                // preceding its format token, or "." for the first format token.
                result += tokenIndex > 0 ? separators[tokenIndex] : '.';
            }
            result += formatNumberWithToken(numbers[i], tokens[tokenIndex], options);
        }

        return result + suffix;
    }

    /**
     * Splits an `xsl:number` format string into alphanumeric format tokens and
     * the non-alphanumeric text around them (XSLT 1.0 §7.7.1).
     * E.g. "(1.a) " -> prefix "(", tokens ["1", "a"], separators[1] ".", suffix ") ".
     * @param format The format string.
     * @returns `separators[k]` is the text preceding `tokens[k]`, for k >= 1.
     */
    protected parseFormatString(format: string): {
        prefix: string;
        tokens: string[];
        separators: string[];
        suffix: string;
    } {
        const parts: { text: string; isToken: boolean }[] = [];
        for (const { character, isToken } of classifyFormatCharacters(format)) {
            const last = parts[parts.length - 1];
            if (last && last.isToken === isToken) {
                last.text += character;
            } else {
                parts.push({ text: character, isToken });
            }
        }

        let prefix = '';
        let suffix = '';
        const tokens: string[] = [];
        const separators: string[] = [];
        let pendingSeparator = '';

        for (const part of parts) {
            if (part.isToken) {
                if (tokens.length === 0) {
                    prefix = pendingSeparator;
                } else {
                    separators[tokens.length] = pendingSeparator;
                }
                tokens.push(part.text);
                pendingSeparator = '';
            } else {
                pendingSeparator = part.text;
            }
        }

        if (tokens.length === 0) {
            // No format token: "1" is used, and the whole string is a prefix.
            prefix = pendingSeparator;
            tokens.push('1');
        } else {
            suffix = pendingSeparator;
        }

        return { prefix, tokens, separators, suffix };
    }

    /**
     * Orders the current node list in the input context according to the
     * sort order specified by xsl:sort child nodes of the current
     * template node. This happens before the operation specified by the
     * current template node is executed.
     * @param context The expression context with the nodes to sort.
     * @param template The template node.
     * @param outerContext The context of the instruction that has the `xsl:sort` elements.
     * The attribute value templates of `xsl:sort` are evaluated in it, once for all nodes.
     */
    protected xsltSort(
        context: ExprContext,
        template: XNode,
        outerContext: ExprContext = context,
        createKeyContext?: (index: number) => ExprContext
    ): number[] {
        const sort: SortKeyDefinition[] = [];

        for (const childNode of template.childNodes) {
            if (childNode.nodeType == DOM_ELEMENT_NODE && this.isXsltElement(childNode, 'sort')) {
                // Without `select`, the sort key is the string-value of the node (XSLT 1.0 §10).
                const select = xmlGetAttribute(childNode, 'select') || '.';
                sort.push({
                    expr: this.xPath.xPathParseWithFallback(select, undefined, context.xsltVersion),
                    type: this.evaluateOptionalAttribute(childNode, 'data-type', outerContext) ||
                        (this.isXslt10(context) ? 'text' : ''),
                    order: this.evaluateOptionalAttribute(childNode, 'order', outerContext) || 'ascending',
                    lang: this.evaluateOptionalAttribute(childNode, 'lang', outerContext),
                    caseOrder: this.evaluateOptionalAttribute(childNode, 'case-order', outerContext)
                });
            }
        }

        return this.xPath.xPathSort(context, sort, createKeyContext);
    }

    /**
     * Evaluates an attribute of an XSLT instruction as an attribute value template.
     * @param element The XSLT instruction.
     * @param name The attribute name.
     * @param context The Expression Context.
     * @returns The value, or null if the element doesn't have the attribute.
     */
    private evaluateOptionalAttribute(element: XNode, name: string, context: ExprContext): string | null {
        const value = xmlGetAttribute(element, name);
        return value ? this.xsltAttributeValue(value, context) : null;
    }

    private resolveNamespaceUriForPrefix(node: XNode, prefix: string | null): string | null {
        const attrName = prefix ? `xmlns:${prefix}` : 'xmlns';
        let current: XNode | null = node;

        while (current) {
            const attributes = current.childNodes.filter(
                (child) => child.nodeType === DOM_ATTRIBUTE_NODE
            );
            for (const attribute of attributes) {
                if (attribute.nodeName === attrName) {
                    return attribute.nodeValue;
                }

                if (prefix && attribute.prefix === 'xmlns' && attribute.localName === prefix) {
                    return attribute.nodeValue;
                }

                if (!prefix && attribute.nodeName === 'xmlns') {
                    return attribute.nodeValue;
                }
            }
            current = current.parentNode;
        }

        return null;
    }

    /**
     * Returns the namespace URIs excluded from the result for a literal result element:
     * the XSLT namespace, and those named by `exclude-result-prefixes` on the stylesheet
     * element or by `xsl:exclude-result-prefixes` on the element and its literal ancestors
     * (XSLT 1.0 section 7.1.1). `#default` names the default namespace; `#all` (XSLT 2.0)
     * names every namespace in scope.
     * @param literalElement The literal result element in the stylesheet.
     * @returns The excluded namespace URIs.
     */
    private getExcludedResultNamespaceUris(literalElement: XNode): Set<string> {
        const excluded = new Set<string>(['http://www.w3.org/1999/XSL/Transform']);

        for (let current: XNode | null = literalElement; current; current = current.parentNode) {
            if (current.nodeType !== DOM_ELEMENT_NODE) {
                continue;
            }

            const isStylesheet = this.isXsltElement(current, 'stylesheet') || this.isXsltElement(current, 'transform');
            const attribute = current.childNodes.find(
                (a: XNode) => a.nodeType === DOM_ATTRIBUTE_NODE && (isStylesheet
                    ? a.nodeName === 'exclude-result-prefixes'
                    : this.isXsltElement(a, 'exclude-result-prefixes'))
            );
            if (!attribute) {
                continue;
            }

            for (const token of attribute.nodeValue.trim().split(/\s+/)) {
                if (token === '#all') {
                    this.addNamespacesInScope(current, excluded);
                    continue;
                }

                const uri = this.resolveNamespaceUriForPrefix(current, token === '#default' ? null : token);
                if (uri) {
                    excluded.add(uri);
                }
            }
        }

        return excluded;
    }

    /**
     * Adds the URIs of all the namespaces declared on the node or its ancestors.
     * @param node The node.
     * @param uris The set that receives the URIs.
     */
    private addNamespacesInScope(node: XNode, uris: Set<string>) {
        for (let current: XNode | null = node; current; current = current.parentNode) {
            for (const child of current.childNodes || []) {
                if (child.nodeType === DOM_ATTRIBUTE_NODE &&
                    (child.nodeName === 'xmlns' || child.nodeName.startsWith('xmlns:')) &&
                    child.nodeValue) {
                    uris.add(child.nodeValue);
                }
            }
        }
    }

    private isNamespaceDeclaredOnAncestor(node: XNode, nsAttr: string, nsUri: string): boolean {
        let current: XNode | null = node;
        while (current) {
            // The closest declaration hides the others
            const value = domGetAttributeValue(current, nsAttr);
            if (value !== null) {
                return value === nsUri;
            }
            current = current.parentNode;
        }
        return false;
    }

    /**
     * Collects the `on-no-match` attributes of the `xsl:mode` declarations. The one with the
     * highest import precedence is used.
     * @param tree The stylesheet, with the imported ones.
     */
    private collectModes(tree: StylesheetTree): void {
        for (const level of tree.levels) {
            const declared = new Map<string, string>();
            for (const declaration of level.declarations) {
                if (declaration.nodeType !== DOM_ELEMENT_NODE || !this.isXsltElement(declaration, 'mode')) {
                    continue;
                }
                const mode = this.getDeclaredMode(declaration);
                const onNoMatch = this.getOnNoMatch(declaration);
                if (!onNoMatch) {
                    continue;
                }
                if ((declared.get(mode) ?? onNoMatch) !== onNoMatch) {
                    throw new XPathDynamicError(
                        'XTSE0545',
                        `<${declaration.nodeName}>: the mode has declarations with different values of on-no-match.`
                    );
                }
                declared.set(mode, onNoMatch);
            }
            declared.forEach((onNoMatch, mode) => {
                // The unnamed mode of a used package is private, and the modes of the main one are chosen first
                const isUsedPackage = this.currentPackage && !this.currentPackage.isTopLevel;
                if (!isUsedPackage || (mode !== '' && !this.onNoMatch.has(mode))) {
                    this.onNoMatch.set(mode, onNoMatch);
                }
            });
        }
    }

    /** The expanded name of the mode that an `xsl:mode` declares. It is empty for the unnamed one. */
    private getDeclaredMode(declaration: XNode): string {
        const name = (xmlGetAttribute(declaration, 'name') ?? '').trim();
        return name === '' || name === '#unnamed' ? '' : expandModeName(name, declaration);
    }

    private getOnNoMatch(declaration: XNode): string | undefined {
        const value = xmlGetAttribute(declaration, 'on-no-match')?.trim();
        const values = ['deep-copy', 'shallow-copy', 'deep-skip', 'shallow-skip', 'text-only-copy', 'fail'];
        if (value && !values.includes(value)) {
            throw new XPathDynamicError(
                'XTSE0020',
                `<${declaration.nodeName}>: "${value}" is not a valid value of on-no-match. It must be one of ${values.join(', ')}.`
            );
        }
        return value || undefined;
    }

    /**
     * Collects the rules of `xsl:strip-space` and `xsl:preserve-space`.
     * @param tree The stylesheet, with the imported ones.
     * @param context The Expression Context.
     * @returns The rules, in the order of the stylesheet.
     */
    private collectWhitespaceRules(tree: StylesheetTree, context: ExprContext): WhitespaceRule[] {
        const rules: WhitespaceRule[] = [];
        tree.levels.forEach((level, importPrecedence) => {
            for (const declaration of level.declarations) {
                const strip = this.isXsltElement(declaration, 'strip-space');
                if (!strip && !this.isXsltElement(declaration, 'preserve-space')) {
                    continue;
                }
                const names = (xmlGetAttribute(declaration, 'elements') ?? '').split(/\s+/).filter((name) => name);
                for (const name of names) {
                    rules.push({ strip, importPrecedence, ...this.parseWhitespaceName(name, declaration, context) });
                }
            }
        });
        return rules;
    }

    private parseWhitespaceName(
        name: string,
        declaration: XNode,
        context: ExprContext
    ): { namespaceUri: string | null; localName: string } {
        if (!name.includes(':')) {
            const namespaceUri = name === '*' ? null : getDefaultElementNamespace(declaration, context);
            return { namespaceUri, localName: name };
        }

        const [prefix, localName] = name.split(':');
        const namespaceUri = prefix === '*' ? null : this.resolveNamespaceUriForPrefix(declaration, prefix);
        if (prefix !== '*' && !namespaceUri) {
            throw new XPathDynamicError(
                'XTSE0280',
                `<${declaration.nodeName}>: the prefix of "${name}" is not declared.`
            );
        }
        return { namespaceUri, localName };
    }

    private isTextNode(node: XNode): boolean {
        return node?.nodeType === DOM_TEXT_NODE || node?.nodeType === DOM_CDATA_SECTION_NODE;
    }

    /**
     * Implements `xsl:template`.
     * @param context The Expression Context.
     * @param template The `<xsl:template>` node.
     * @param output The output. In general, a fragment that will be used by
     *               the caller.
     */
    protected *xsltTemplate(context: ExprContext, template: XNode, output?: XNode): Task {
        // If `<xsl:template>` is executed outside `<xsl:apply-templates>`,
        // only one match is accepted per level (or per context here).
        if (!context.inApplyTemplates && context.baseTemplateMatched) {
            return;
        }

        const match = xmlGetAttribute(template, 'match');
        if (!match) return;

        // XPath doesn't have an axis to select "self and siblings", and
        // the default axis is "child", so to select the correct children
        // in relative path, we force a 'self-and-siblings' axis.
        const nodes = this.xsltMatch(match, context, 'self-and-siblings');
        if (nodes.length > 0) {
            this.firstTemplateRan = true;
            if (!context.inApplyTemplates) {
                context.baseTemplateMatched = true;
            }

            const templateContext = context.clone(nodes, 0);
            yield this.executeTemplateBody(templateContext, template, output);
        }
    }

    protected xsltText(context: ExprContext, template: XNode, output?: XNode) {
        let text = xmlValue(template);
        // Here text is expanded only when the stylesheet asks for it.
        if (this.supportsTextValueTemplates() && this.getExpandText(template)) {
            text = this.xsltTextValueTemplate(text, context);
        }
        const node = domCreateTextNode(this.outputDocument, text);
        // Mark this node as coming from xsl:text so it won't be trimmed during serialization
        node.fromXslText = true;
        const disableOutputEscaping = template.childNodes.filter(
            (a) => a.nodeType === DOM_ATTRIBUTE_NODE && a.nodeName === 'disable-output-escaping'
        );
        if (disableOutputEscaping.length > 0 && disableOutputEscaping[0].nodeValue === 'yes') {
            node.escape = false;
        }
        const destinationTextNode = output || this.outputDocument;
        // Set siblingPosition to preserve insertion order during serialization
        node.siblingPosition = destinationTextNode.childNodes.length;
        destinationTextNode.appendChild(node);
    }

    /**
     * Sets the XSLT version of the stylesheet, and whether it is processed in
     * forwards-compatible mode (XSLT 1.0 section 2.5).
     * @param version The value of the version attribute.
     * @param context The Expression Context, whose version is set too.
     */
    private setStylesheetVersion(version: string, context: ExprContext): void {
        const versionNumber = parseFloat(version);

        if (isNaN(versionNumber) || versionNumber <= 0) {
            throw new Error(
                `XSLT version not defined or invalid. Actual resolved version: ${version || '(none)'}.`
            );
        }

        this.version = version;

        // A version that is not supported enters forwards-compatible mode, so that stylesheets
        // written for future versions can be processed with graceful fallback.
        this.forwardsCompatible = versionNumber > 1.0 && !['2.0', '3.0'].includes(version);
        if (this.forwardsCompatible) {
            // Treat as 1.0 for processing, but remember the original version.
            context.xsltVersion = '1.0';
            this.warningsCallback(
                `XSLT Warning: Stylesheet version "${version}" is not directly supported. ` +
                `Entering forwards-compatible processing mode (XSLT 1.0 Section 2.5).`
            );
        } else {
            context.xsltVersion = version as any;
        }
    }

    /**
     * Validates XSLT stylesheet/transform attributes.
     * According to XSLT specification, validates:
     * - Required version attribute
     * - Valid version values (1.0, 2.0, 3.0)
     * - Valid namespace declarations
     * - Valid values for optional attributes (extension-element-prefixes, exclude-result-prefixes)
     * @param stylesheetElement The `<xsl:stylesheet>` or `<xsl:transform>` element to validate.
     * @param context The Expression Context for namespace access.
     */
    protected validateStylesheetAttributes(stylesheetElement: XNode, context: ExprContext): void {
        const attributes = stylesheetElement.childNodes.filter((n) => n.nodeType === DOM_ATTRIBUTE_NODE);
        const validAttributes = ['version', 'id', 'extension-element-prefixes', 'exclude-result-prefixes', 'default-collation', 'expand-text', 'xpath-default-namespace'];
        const validNamespaceAttributes = ['xmlns']; // xmlns and xmlns:* attributes

        let versionFound = false;

        for (let attribute of attributes) {
            const nodeName = attribute.nodeName;
            const nodeValue = attribute.nodeValue;

            // Check if it's a namespace declaration
            if (attribute.prefix === 'xmlns') {
                // xmlns:prefix namespace declarations are valid
                context.knownNamespaces[attribute.localName] = nodeValue;
                continue;
            }

            // Check if it's the default namespace declaration
            if (nodeName === 'xmlns') {
                context.knownNamespaces[''] = nodeValue;
                continue;
            }

            // Handle version attribute (XSLT 1.0 Section 2.5)
            if (nodeName === 'version') {
                versionFound = true;
                this.setStylesheetVersion(nodeValue, context);
                continue;
            }

            // Validate extension-element-prefixes attribute
            if (nodeName === 'extension-element-prefixes') {
                // Should be a whitespace-separated list of namespace prefixes
                // Validate that prefixes are valid NCNames (basic check)
                const prefixes = nodeValue.split(/\s+/);
                for (const prefix of prefixes) {
                    if (prefix && !/^[a-zA-Z_:][\w:.-]*$/.test(prefix)) {
                        throw new Error(`Invalid prefix in extension-element-prefixes: "${prefix}". Prefixes must be valid QNames.`);
                    }
                }
                continue;
            }

            // Validate exclude-result-prefixes attribute
            if (nodeName === 'exclude-result-prefixes') {
                // Should be a whitespace-separated list of namespace prefixes
                // Special value "#all" is allowed
                if (nodeValue !== '#all') {
                    const prefixes = nodeValue.split(/\s+/);
                    for (const prefix of prefixes) {
                        if (prefix && !/^[a-zA-Z_:][\w:.-]*$/.test(prefix)) {
                            throw new Error(`Invalid prefix in exclude-result-prefixes: "${prefix}". Prefixes must be valid QNames or "#all".`);
                        }
                    }
                }
                continue;
            }

            // Validate default-collation attribute (XSLT 2.0+)
            if (nodeName === 'default-collation') {
                // Should be a URI, basic validation
                if (!nodeValue || nodeValue.trim().length === 0) {
                    throw new Error('The default-collation attribute must contain a URI.');
                }
                continue;
            }

            // Validate id attribute
            if (nodeName === 'id') {
                // id must be an XML NCName
                if (!/^[a-zA-Z_:][\w:.-]*$/.test(nodeValue)) {
                    throw new Error(`Invalid id attribute value: "${nodeValue}". IDs must be valid NCNames.`);
                }
                continue;
            }

            // If attribute is not a known XSLT attribute and not a namespace declaration, it might be valid
            // (like an attribute with a non-XSLT namespace), so we don't throw an error for unknown attributes
        }

        // Note: version attribute is optional in XSLT if a default version is defined in the system
        // However, it's strongly recommended, and we already validate it if provided
    }

    /**
     * Implements `<xsl:stylesheet>` and `<xsl:transform>`, and its corresponding
     * validations.
     * @param context The Expression Context.
     * @param template The `<xsl:stylesheet>` or `<xsl:transform>` node.
     * @param output The output. In general, a fragment that will be used by
     *               the caller.
     */
    protected async xsltTransformOrStylesheet(context: ExprContext, template: XNode, output?: XNode): Promise<void> {
        // Load the imported and included stylesheets
        const tree = await this.loadStylesheetTree(template);

        // Collect attribute sets and user-defined functions, from the lowest to the
        // highest import precedence, so that the main stylesheet has the last word.
        for (const level of tree.levels) {
            this.collectAttributeSets(level.declarations);
            this.collectUserDefinedFunctions(level.declarations);
        }

        // Register user-defined functions in context so they're available to XPath
        this.registerUserDefinedFunctionsInContext(context);

        // Validate stylesheet attributes
        this.validateStylesheetAttributes(template, context);
        this.registerModuleNamespaces(tree, context);

        this.collectModes(tree);

        context.stripWhitespace = createWhitespaceStripper(this.collectWhitespaceRules(tree, context));
        if (context.stripWhitespace && context.root?.nodeType === DOM_DOCUMENT_NODE) {
            const source = context.root;
            context.root = context.stripWhitespace(source);
            context.nodeList = context.nodeList.map((node) => (node === source ? context.root : node));
        }

        // Process the declarations first (output, key, etc.), then the top-level
        // variables and parameters, which may depend on them.
        const contextClone = context.clone();
        const globalVariables: XNode[] = [];
        const isGlobalVariable = (node: XNode) => node.nodeType === DOM_ELEMENT_NODE &&
            (this.isXsltElement(node, 'variable') || this.isXsltElement(node, 'param'));

        tree.levels.forEach((level, index) => {
            // A variable is hidden by one with the same name and a higher import precedence.
            const hiddenNames = new Set<string>();
            for (const higherLevel of tree.levels.slice(index + 1)) {
                for (const variable of higherLevel.declarations.filter(isGlobalVariable)) {
                    hiddenNames.add(xmlGetAttribute(variable, 'name'));
                }
            }
            globalVariables.push(
                ...level.declarations.filter(
                    (node) => isGlobalVariable(node) && !hiddenNames.has(xmlGetAttribute(node, 'name'))
                )
            );
        });

        // Any other declaration, such as a key, may use a decimal format declared after it.
        const isDecimalFormat = (node: XNode) => node.nodeType === DOM_ELEMENT_NODE &&
            this.isXsltElement(node, 'decimal-format');
        tree.decimalFormats = new Map();
        for (const level of tree.levels) {
            for (const child of level.declarations.filter(isDecimalFormat)) {
                this.xsltDecimalFormat(contextClone, child);
            }
        }

        if (this.supportsCharacterMaps()) {
            tree.characterMaps = this.collectCharacterMaps(tree);
        }

        for (const level of tree.levels) {
            for (const child of level.declarations) {
                const isCollected = isGlobalVariable(child) || isDecimalFormat(child) || (
                    child.nodeType === DOM_ELEMENT_NODE &&
                    (this.isXsltElement(child, 'template') || this.isXsltElement(child, 'function'))
                );
                if (!isCollected) {
                    if (child.nodeType === DOM_ELEMENT_NODE && this.isXsltElement(child, 'use-package')) {
                        contextClone.instruction = child;
                        await this.xsltUsePackage(contextClone, child, output);
                    } else {
                        runTask(this.xsltProcessContext(contextClone, child, output));
                    }
                }
            }
        }

        contextClone.globalContext = contextClone;
        runTask(this.xsltGlobalVariables(contextClone, globalVariables, output));

        // The parameters given by the user can also be parameters of the first template.
        const initialParameters = new Map<string, NodeValue>();
        for (const parameter of this.options.parameters) {
            initialParameters.set(parameter.name, this.toNodeValue(parameter.value));
        }
        const initialContext = contextClone.createTemplateScope(initialParameters);

        // Now select and execute the best matching template using priority rules
        if (this.onNoMatch.size > 0 || tree.levels.some((level) => level.templates.length > 0)) {
            const expandedTemplates = this.collectTemplates(template, null);

            // The transformation starts by processing the document node. Only templates that match
            // it are candidates here, such as `match="/"`. Templates for its children, including
            // `match="node()"`, are selected for each child by the built-in template below.
            const rootNode = context.nodeList[context.position];
            const matchCandidates: { priority: TemplatePriorityInterface }[] = [];

            for (const t of expandedTemplates) {
                try {
                    // The prefixes of a pattern are the ones declared around its own template.
                    contextClone.instruction = t.template;
                    // For initial template selection, evaluate patterns from document root
                    // without axis override to ensure consistent matching for all patterns
                    const isMatch = isItemPattern(t.matchPattern) && context.xsltVersion === '3.0'
                        ? matchesItemPattern(rootNode, t.matchPattern, contextClone, this.xPath)
                        : this.xsltMatch(t.matchPattern, contextClone).includes(rootNode);
                    if (isMatch) {
                        matchCandidates.push({ priority: t });
                    }
                } catch (e) {
                    // If pattern parsing fails, skip this template
                    this.warningsCallback(`Failed to match pattern "${t.matchPattern}":`, e);
                }
            }

            if (matchCandidates.length > 0) {
                // Sort by: importPrecedence DESC, effectivePriority DESC, documentOrder DESC
                matchCandidates.sort((a, b) => {
                    if (a.priority.importPrecedence !== b.priority.importPrecedence) {
                        return b.priority.importPrecedence - a.priority.importPrecedence;
                    }
                    if (a.priority.effectivePriority !== b.priority.effectivePriority) {
                        return b.priority.effectivePriority - a.priority.effectivePriority;
                    }
                    return b.priority.documentOrder - a.priority.documentOrder;
                });

                const winner = matchCandidates[0];

                // Detect conflicts
                const conflicts = matchCandidates.filter(t => t.priority.importPrecedence === winner.priority.importPrecedence &&
                    t.priority.effectivePriority === winner.priority.effectivePriority
                );

                if (conflicts.length > 1) {
                    const patterns = conflicts
                        .map(t => `"${t.priority.matchPattern}" (priority: ${t.priority.effectivePriority})`)
                        .join(', ');
                    this.warningsCallback(
                        `XSLT Warning: Ambiguous template match. ` +
                        `Multiple templates match with equal priority: ${patterns}. ` +
                        `Using the last one in document order.`
                    );
                }

                // Execute ONLY the selected template
                this.firstTemplateRan = true;
                contextClone.baseTemplateMatched = true;
                const templateContext = initialContext.clone([rootNode], 0);

                runTask(this.executeTemplateRule(
                    { selectedTemplate: winner.priority.template, selectedRule: winner.priority },
                    null,
                    rootNode,
                    templateContext,
                    output
                ));
            } else {
                // No template matched the root context.
                // Apply the built-in template: recursively process descendants at any depth.
                if (rootNode) {
                    runTask(this.executeBuiltInRule(rootNode, expandedTemplates, null, initialContext, output));
                }
            }
        }
    }

    /**
     * Computes the top-level variables and parameters of a stylesheet.
     *
     * XSLT 1.0 §11.4: a global variable may reference a global variable declared
     * after it, whose value must then be computed first. The declarations are
     * computed in document order; one that references a declaration not computed
     * yet is put off and tried again once the others are done. Declarations that
     * reference each other in a circle are never computed, and their error is thrown.
     * @param context The expression context.
     * @param declarations The top-level `xsl:variable` and `xsl:param` elements, in document order.
     * @param output The output node.
     */
    private *xsltGlobalVariables(context: ExprContext, declarations: XNode[], output?: XNode): Task {
        let pending = declarations;

        while (pending.length > 0) {
            const pendingNames = new Set(pending.map((declaration) => xmlGetAttribute(declaration, 'name')));
            const deferred: XNode[] = [];
            let firstError: unknown = null;

            for (const declaration of pending) {
                try {
                    yield this.xsltProcessContext(context, declaration, output);
                } catch (error) {
                    const match = /Unresolved variable reference: \$(\S+)/.exec(error?.message ?? '');
                    if (error?.code !== 'XPST0008' || !match || !pendingNames.has(match[1])) {
                        throw error;
                    }

                    deferred.push(declaration);
                    firstError = firstError ?? error;
                }
            }

            if (deferred.length === pending.length) {
                // No declaration could be computed: they reference each other in a circle.
                throw firstError;
            }

            pending = deferred;
        }
    }

    /**
     * Implements `xsl:value-of`.
     *
     * XSLT 1.0: the string value of the `select` expression, which for a
     * node-set is the string value of its first node.
     *
     * XSLT 2.0+ (section 11.4.2 of the XSLT 2.0 spec): every item of the
     * sequence, from `select` or from the element's content, is converted to a
     * string, and the strings are joined with `separator`. The separator
     * defaults to a single space with `select`, and to an empty string with
     * content.
     *
     * @param context The expression context.
     * @param template The `xsl:value-of` element.
     * @param output The output node.
     */
    protected *xsltValueOf(context: ExprContext, template: XNode, output?: XNode): Task {
        const select = xmlGetAttribute(template, 'select');
        const value = this.isXslt10(context)
            ? this.valueOf10(context, select)
            : yield this.valueOf20(context, template, select);

        const node = domCreateTextNode(this.outputDocument, value);
        // XSLT 1.0 section 16.4: disable-output-escaping is an attribute of
        // xsl:value-of as well as xsl:text.
        if (xmlGetAttribute(template, 'disable-output-escaping') === 'yes') {
            node.escape = false;
        }
        // Set siblingPosition to preserve insertion order during serialization
        const targetOutput = output || this.outputDocument;
        node.siblingPosition = targetOutput.childNodes.length;
        targetOutput.appendChild(node);
    }

    /**
     * The XSLT 1.0 value of an `xsl:value-of`: the string value of `select`.
     */
    private valueOf10(context: ExprContext, select: string): string {
        if (!select) {
            throw new Error('XTSE0010: xsl:value-of requires a select attribute in XSLT 1.0.');
        }

        return this.evaluateFromDocumentElementIfEmpty(
            context,
            (ctx) => this.xPath.xPathEval(select, ctx),
            (result) => result.stringValue() === '' ||
                (result instanceof NodeSetValue && result.nodeSetValue().length === 0)
        ).stringValue();
    }

    /**
     * The XSLT 2.0+ value of an `xsl:value-of`: every item of the sequence,
     * as a string, joined with the separator.
     */
    private *valueOf20(context: ExprContext, template: XNode, select: string): Task<string> {
        const separator = this.evaluateSeparator(context, template);

        if (select) {
            this.rejectSelectWithContent(template, 'XTSE0870');

            const items = this.evaluateFromDocumentElementIfEmpty(
                context,
                (ctx) => this.xPath.xPathEvalSequence(select, ctx),
                (result) => result.length === 0
            );
            return items.map((item) => this.itemToString(item)).join(separator ?? ' ');
        }

        return yield this.evaluateContentText(context, template, separator);
    }

    /** Whether the stylesheet is processed as version 1.0. */
    private isXslt10(context: ExprContext): boolean {
        return context.xsltVersion === '1.0' || !context.xsltVersion;
    }

    /**
     * Evaluates the `separator` attribute of an instruction.
     * @returns The separator, or `undefined` if the instruction doesn't have one.
     */
    private evaluateSeparator(context: ExprContext, template: XNode): string | undefined {
        const separator = xmlGetAttribute(template, 'separator');
        return separator === undefined || separator === null
            ? undefined
            : this.xsltAttributeValue(separator, context);
    }

    /**
     * Throws an error if an instruction with a `select` attribute has content too.
     * Comments and whitespace are not content.
     * @param template The instruction.
     * @param errorCode The code of the error.
     */
    private rejectSelectWithContent(template: XNode, errorCode: string): void {
        this.rejectContent(
            template,
            `${errorCode}: ${template.nodeName} must not have both a select attribute and content.`
        );
    }

    private rejectContent(template: XNode, message: string): void {
        if (this.hasContent(template)) {
            throw new Error(message);
        }
    }

    private hasContent(template: XNode): boolean {
        return template.childNodes.some(
            (child) => child.nodeType === DOM_ELEMENT_NODE ||
                (this.isTextNode(child) && /[^\t\n\r ]/.test(child.nodeValue))
        );
    }

    /**
     * Evaluates the text of the node created by `xsl:attribute`, `xsl:comment` or
     * `xsl:processing-instruction`. Since XSLT 2.0, it may come from the `select` attribute,
     * whose items are joined with a space, or with the `separator` of `xsl:attribute`.
     * @param context The expression context.
     * @param template The instruction.
     * @param errorCode The code of the error for having both `select` and content.
     * @param toText Gives the text of the content, when there is no `separator`.
     */
    private *evaluateNodeText(
        context: ExprContext,
        template: XNode,
        errorCode: string,
        toText: (content: XNode) => string = xmlValue
    ): Task<string> {
        if (!this.isXslt10(context)) {
            const separator = this.isXsltElement(template, 'attribute')
                ? this.evaluateSeparator(context, template)
                : undefined;
            const select = xmlGetAttribute(template, 'select');
            if (select) {
                this.rejectSelectWithContent(template, errorCode);
                return this.evaluateSelectText(context, select, separator);
            }
            if (separator !== undefined) {
                return yield this.evaluateContentText(context, template, separator);
            }
        }

        const fragment = domCreateDocumentFragment(this.outputDocument);
        yield this.xsltChildNodes(context, template, fragment);
        // Only xsl:attribute doesn't separate the items of its content by default.
        const hasItems = fragment.childNodes.some((child) => this.writtenItems.has(child));
        return hasItems && this.isXsltElement(template, 'attribute')
            ? this.joinContent(fragment, '')
            : toText(fragment);
    }

    /**
     * Evaluates an XPath 2.0+ expression, and joins the strings of its items.
     */
    private evaluateSelectText(context: ExprContext, select: string, separator: string = ' '): string {
        return this.xPath.xPathEvalSequence(select, context).map((item) => this.itemToString(item)).join(separator);
    }

    /**
     * Joins the strings of the items that the content of an instruction gives. Adjacent
     * text nodes make up a single item, and zero-length ones are dropped.
     */
    private *evaluateContentText(context: ExprContext, template: XNode, separator: string = ''): Task<string> {
        const fragment = domCreateDocumentFragment(this.outputDocument);
        yield this.xsltChildNodes(context, template, fragment);
        return this.joinContent(fragment, separator);
    }

    private joinContent(content: XNode, separator: string): string {
        const strings: string[] = [];
        let text = '';
        const endText = () => {
            if (text !== '') {
                strings.push(text);
            }
            text = '';
        };

        for (const child of content.childNodes) {
            const item = this.writtenItems.get(child);
            if (!item && this.isTextNode(child)) {
                text += xmlValue(child);
            } else if (child.nodeType !== DOM_ATTRIBUTE_NODE) {
                endText();
                strings.push(xmlValue(item ?? child));
            }
        }
        endText();

        return strings.join(separator);
    }

    /**
     * Evaluates `evaluate` in the current context. If the result is empty and
     * the current node is the document node, evaluates it again against the
     * document element, which helps with templates written to expect either
     * form.
     */
    private evaluateFromDocumentElementIfEmpty<T>(
        context: ExprContext,
        evaluate: (ctx: ExprContext) => T,
        isEmpty: (result: T) => boolean
    ): T {
        const result = evaluate(context);
        const current = context.nodeList[context.position];
        if (!current || current.nodeName !== '#document' || !isEmpty(result)) {
            return result;
        }

        const docChild = current.childNodes.find((c: XNode) => c.nodeName !== '#dtd-section');
        return docChild ? evaluate(context.clone([docChild], 0)) : result;
    }

    /**
     * Evaluates an expression, and writes copies of its nodes and the text of its other items.
     * @param context The expression context.
     * @param select The expression.
     * @param destination The node to write to.
     * @param copyNamespaces Whether to copy the namespaces that elements declare without using them.
     * @param isCopy Whether the nodes must be copied even where a sequence can have the original ones.
     */
    private writeItems(
        context: ExprContext,
        select: string,
        destination: XNode,
        copyNamespaces = true,
        isCopy = false
    ): void {
        if (this.isXslt10(context)) {
            const value = this.xPath.xPathEval(select, context);
            if (!(value instanceof NodeSetValue)) {
                this.appendText(value.stringValue(), destination);
                return;
            }
        }

        for (const item of this.xPath.xPathEvalItems(select, context)) {
            const isDocument = item.nodeType === DOM_DOCUMENT_NODE || item.nodeType === DOM_DOCUMENT_FRAGMENT_NODE;
            if (isCopy && isDocument && this.sequenceFragments.has(destination)) {
                // A sequence can have a document, not only its children
                const copy = domCreateDocumentFragment(this.outputDocument);
                this.xsltCopyOf(copy, item, copyNamespaces);
                this.writeSequenceItem(destination, copy);
            } else if (isCopy) {
                this.xsltCopyOf(destination, item, copyNamespaces);
            } else {
                this.writeSequenceItem(destination, item, copyNamespaces);
            }
        }
    }

    /**
     * Writes an item of a sequence. A node is copied, unless the destination is the result of a
     * function, which has the original one.
     */
    private writeSequenceItem(destination: XNode, item: XNode, copyNamespaces = true): void {
        if (this.sequenceFragments.has(destination) && !(item instanceof ItemNode)) {
            this.writeItem(destination, new ItemNode(item, ''));
        } else {
            this.xsltCopyOf(destination, item, copyNamespaces);
        }
    }

    /**
     * Writes the text of an item that is not a node. Adjacent ones, even if written by
     * different instructions, are separated by a space (XSLT 2.0 section 5.7.1).
     */
    private writeItem(destination: XNode, item: ItemNode): void {
        const text = this.getItemSeparator(destination) + item.nodeValue;
        this.writtenItems.set(this.appendText(text, destination), item);
    }

    private getItemSeparator(destination: XNode): string {
        const previous = destination.childNodes[destination.childNodes.length - 1];
        return previous && this.writtenItems.has(previous) ? ' ' : '';
    }

    /**
     * Converts an item of an XPath 2.0+ sequence to a string: a node gives
     * its string value, an array the strings of its members, and an atomic
     * value its canonical lexical form.
     */
    private itemToString(item: any): string {
        if (item instanceof XNode) {
            return xmlValue(item);
        }
        if (Array.isArray(item)) {
            return item.map((member) => this.itemToString(member)).join(' ');
        }
        if (item !== null && typeof item === 'object' && (item as any).__isArray) {
            return ((item as any).members ?? [])
                .map((member: any) => this.itemToString(member))
                .join(' ');
        }
        if (item?.__isMap || item?.__isFunctionItem) {
            throw new XPathDynamicError('FOTY0013', `A ${item.__isMap ? 'map' : 'function'} has no string value.`);
        }
        return atomicToString(item);
    }

    /**
     * Implements `xsl:sequence` (XSLT 2.0).
     *
     * Constructs a sequence by evaluating the select expression or processing
     * child content. Unlike xsl:copy-of, xsl:sequence returns nodes by reference
     * and can return atomic values.
     *
     * @param context The expression context.
     * @param template The xsl:sequence element.
     * @param output The output node.
     */
    protected *xsltSequence(context: ExprContext, template: XNode, output?: XNode): Task {
        const select = xmlGetAttribute(template, 'select');

        if (select) {
            this.writeItems(context, select, output || this.outputDocument);
        } else {
            // No select attribute - process child content
            yield this.xsltChildNodes(context, template, output);
        }
    }

    /**
     * Warns, once for each instruction, about a `regex` such as `\d{2}` or `\p{Lu}`. It is an
     * attribute value template, in which these braces have an expression.
     */
    private warnAboutBracesInRegex(template: XNode, regex: string): void {
        const [found] = /\{\d+(,\d*)?\}|\\[pP]\{[A-Za-z][\w-]*\}/.exec(regex.replace(/\{\{|\}\}/g, '')) ?? [];
        if (!found || this.regexesWithWarning.has(template)) {
            return;
        }
        this.regexesWithWarning.add(template);
        const doubled = found.replace('{', '{{').replace('}', '}}');
        this.warningsCallback(
            `The regex attribute of <xsl:analyze-string> is an attribute value template: write "${doubled}" instead of "${found}".`
        );
    }

    /**
     * Implements `xsl:analyze-string` (XSLT 2.0).
     *
     * Processes a string using a regular expression, with separate handling
     * for matching and non-matching substrings.
     *
     * @param context The expression context.
     * @param template The xsl:analyze-string element.
     * @param output The output node.
     */
    protected *xsltAnalyzeString(context: ExprContext, template: XNode, output?: XNode): Task {
        const selectAttr = xmlGetAttribute(template, 'select');
        const regexAttr = xmlGetAttribute(template, 'regex');

        if (!selectAttr) {
            throw new Error('<xsl:analyze-string> requires a select attribute.');
        }
        if (!regexAttr) {
            throw new Error('<xsl:analyze-string> requires a regex attribute.');
        }

        // Evaluate the select expression to get the string to analyze
        const inputValue = this.xPath.xPathEval(selectAttr, context);
        const inputString = inputValue.stringValue();

        // Find xsl:matching-substring and xsl:non-matching-substring children
        let matchingSubstring: XNode | null = null;
        let nonMatchingSubstring: XNode | null = null;

        for (const child of template.childNodes) {
            if (child.nodeType === DOM_ELEMENT_NODE && this.isXsltElement(child)) {
                if (child.localName === 'matching-substring') {
                    matchingSubstring = child;
                } else if (child.localName === 'non-matching-substring') {
                    nonMatchingSubstring = child;
                } else if (child.localName === 'fallback') {
                    // xsl:fallback is allowed but ignored in XSLT 2.0 processors
                    continue;
                }
            }
        }

        this.warnAboutBracesInRegex(template, regexAttr);
        const pattern = this.xsltAttributeValue(regexAttr, context);
        const flags = this.evaluateOptionalAttribute(template, 'flags', context) ?? '';

        let regex: RegExp;
        try {
            regex = createRegex(pattern, flags, 'g');
        } catch (e) {
            const code = e.code === 'FORX0001' ? 'XTDE1145' : 'XTDE1140';
            throw new XPathDynamicError(code, `Invalid regular expression in xsl:analyze-string: ${e.message}`);
        }

        // Process the string, alternating between matches and non-matches
        let lastIndex = 0;
        let match: RegExpExecArray | null;

        while ((match = regex.exec(inputString)) !== null) {
            const matchStart = match.index;
            const matchEnd = matchStart + match[0].length;

            // Process non-matching substring before this match
            if (matchStart > lastIndex && nonMatchingSubstring) {
                const nonMatchText = inputString.substring(lastIndex, matchStart);
                yield this.processAnalyzeStringContent(context, nonMatchingSubstring, output, nonMatchText, null);
            }

            // Process matching substring
            if (matchingSubstring) {
                // match array: [fullMatch, group1, group2, ...]
                const groups = match.slice(0); // Copy the match array
                yield this.processAnalyzeStringContent(context, matchingSubstring, output, match[0], groups);
            }

            lastIndex = matchEnd;

            // Prevent infinite loop on zero-length matches, without splitting a surrogate pair
            if (match[0].length === 0) {
                regex.lastIndex += inputString.codePointAt(matchEnd) > 0xffff ? 2 : 1;
            }
        }

        // Process any remaining non-matching substring after the last match
        if (lastIndex < inputString.length && nonMatchingSubstring) {
            const nonMatchText = inputString.substring(lastIndex);
            yield this.processAnalyzeStringContent(context, nonMatchingSubstring, output, nonMatchText, null);
        }
    }

    /**
     * Helper method to process xsl:matching-substring or xsl:non-matching-substring content.
     * Sets up the context with the current text and regex groups.
     */
    private *processAnalyzeStringContent(
        context: ExprContext,
        template: XNode,
        output: XNode | undefined,
        currentText: string,
        regexGroups: string[] | null
    ): Task {
        // Create a text node to represent the current string being processed
        const textNode = domCreateTextNode(this.outputDocument, currentText);

        // Clone context with the text node as the context node
        const childContext = context.clone([textNode], 0);

        // Set regex groups on the context for regex-group() function
        if (regexGroups) {
            childContext.regexGroups = regexGroups;
        }

        // Process the child content of matching-substring or non-matching-substring
        yield this.xsltChildNodes(childContext, template, output);
    }

    /**
     * Implements `xsl:function` (XSLT 2.0).
     *
     * Declares a stylesheet function that can be called from XPath expressions.
     * Functions are collected during stylesheet initialization and made available
     * to the XPath evaluator.
     *
     * @param context The expression context.
     * @param template The xsl:function element.
     */
    protected xsltFunction(template: XNode): void {
        const name = xmlGetAttribute(template, 'name');
        const asAttr = xmlGetAttribute(template, 'as'); // Return type (optional)
        const overrideAttr = xmlGetAttribute(template, 'override'); // Override imported functions

        if (!name) {
            throw new Error('<xsl:function> requires a "name" attribute.');
        }

        // Function name must be in a non-null namespace (prefixed)
        if (!name.includes(':')) {
            throw new Error(`<xsl:function> name "${name}" must be in a namespace (use a prefixed name like "my:functionName").`);
        }

        // Check if this function already exists
        const override = overrideAttr === 'yes' || overrideAttr === 'true';
        const key = this.getFunctionKey(name, template);
        if (this.userDefinedFunctions.has(key) && !override) {
            // Function already defined, only override if explicitly allowed
            return;
        }

        // Store the function definition
        this.userDefinedFunctions.set(key, template);
    }

    /**
     * Identifies a stylesheet function by its name and number of parameters, as in `f:name#2`.
     */
    private getFunctionKey(name: string, functionDef: XNode): string {
        const parameters = functionDef.childNodes.filter(
            (child) => child.nodeType === DOM_ELEMENT_NODE && this.isXsltElement(child, 'param')
        );
        return `${name}#${parameters.length}`;
    }

    /**
     * Converts a value to the type in the `as` attribute of an element, if it has one.
     * @param items The items of the value.
     * @param element The element, such as `xsl:variable`.
     * @param context The expression context.
     * @param errorCode The code of the error for a value that isn't of the type.
     */
    private convertToDeclaredType(items: any[], element: XNode, context: ExprContext, errorCode: string): any[] {
        const type = xmlGetAttribute(element, 'as');
        if (!type) {
            return items;
        }

        return convertToSequenceType(items, type, {
            createContext: () => {
                const typeContext = context.clone();
                typeContext.instruction = element;
                return typeContext;
            },
            cast: (value, atomicType, typeContext) => {
                typeContext.setVariable('value', this.xPath.toNodeValue(value));
                return this.xPath.xPathEvalSequence(`$value cast as ${atomicType}`, typeContext)[0];
            },
            createError: (reason) => {
                const attribute = xmlGetAttribute(element, 'name') ? 'name' : 'match';
                const subject = this.isXsltElement(element, 'template') ? 'result' : 'value';
                return new XPathDynamicError(
                    errorCode,
                    `The ${subject} of <${element.nodeName} ${attribute}="${xmlGetAttribute(element, attribute)}"> must be of type ${type.trim()}, but ${reason}.`
                );
            }
        });
    }

    /** Converts a value that was already computed, such as one given to a parameter. */
    private convertValue(value: NodeValue, element: XNode, context: ExprContext, errorCode: string): NodeValue {
        if (!this.hasDeclaredType(element, context)) {
            return value;
        }
        const items = value instanceof NodeSetValue
            ? value.nodeSetValue().map(unwrapItem)
            : [(value as any).value];
        return this.xPath.toNodeValue(this.convertToDeclaredType(items, element, context, errorCode));
    }

    /** Whether an element has an `as` attribute, which XSLT 1.0 doesn't have. */
    private hasDeclaredType(element: XNode, context: ExprContext): boolean {
        return !!xmlGetAttribute(element, 'as') && !this.isXslt10(context);
    }

    /**
     * Converts a raw JavaScript value to the appropriate NodeValue type.
     * Detects NodeValue instances, DOM nodes, arrays, numbers, booleans,
     * and falls back to StringValue.
     *
     * @param value The raw value to convert.
     * @returns The wrapped NodeValue.
     */
    protected toNodeValue(value: any): NodeValue {
        if (value && typeof value === 'object' && 'stringValue' in value) {
            return value as NodeValue;
        } else if (value && typeof value === 'object' && 'nodeType' in value) {
            return new NodeSetValue([value as XNode]);
        } else if (Array.isArray(value)) {
            return this.xPath.toNodeValue(value);
        } else if (typeof value === 'number') {
            return new NumberValue(value);
        } else if (typeof value === 'boolean') {
            return new BooleanValue(value);
        }

        // Maps, arrays, functions, dates, etc.
        const converted = this.xPath.toNodeValue(value);
        return converted instanceof NodeSetValue ? new StringValue(String(value ?? '')) : converted;
    }

    /**
     * Executes a stylesheet function, declared with `xsl:function`, for the XPath expression that calls it.
     *
     * @param context The expression context.
     * @param functionDef The xsl:function node.
     * @param args The evaluated arguments passed to the function.
     * @returns The result of the function execution.
     */
    executeUserDefinedFunctionSync(
        context: ExprContext,
        functionDef: XNode,
        args: any[]
    ): any {
        // Create a new context for function execution with its own variable scope
        const functionContext = context.createTemplateScope();
        functionContext.instruction = functionDef;

        // Get xsl:param children to bind arguments
        const params: XNode[] = [];
        for (const child of functionDef.childNodes) {
            if (child.nodeType === DOM_ELEMENT_NODE && this.isXsltElement(child, 'param')) {
                params.push(child);
            }
        }

        // Bind arguments to parameters
        for (let i = 0; i < params.length; i++) {
            const paramName = xmlGetAttribute(params[i], 'name');
            if (paramName) {
                if (i < args.length) {
                    // Use provided argument
                    const value = this.toNodeValue(args[i]);
                    functionContext.setVariable(
                        paramName,
                        this.convertValue(value, params[i], functionContext, 'XTTE0790')
                    );
                } else {
                    // Use default value from parameter definition if available
                    const selectExpr = xmlGetAttribute(params[i], 'select');
                    if (selectExpr) {
                        const defaultValue = this.xPath.xPathEval(selectExpr, functionContext);
                        functionContext.setVariable(paramName, defaultValue);
                    } else {
                        functionContext.setVariable(paramName, new StringValue(''));
                    }
                }
            }
        }

        const body = functionDef.childNodes.filter(
            (child) => child.nodeType !== DOM_ATTRIBUTE_NODE && !params.includes(child)
        );
        const instructions = body.filter(
            (child) => child.nodeType === DOM_ELEMENT_NODE || (this.isTextNode(child) && !isWhitespaceText(child))
        );
        const [first] = instructions;
        const select = first?.nodeType === DOM_ELEMENT_NODE && this.isXsltElement(first, 'sequence')
            ? xmlGetAttribute(first, 'select')
            : null;

        let items: any[];
        if (select && instructions.length === 1) {
            // Most functions are like this. It uses less of the call stack, for functions that call themselves.
            functionContext.instruction = first;
            items = this.xPath.xPathEvalSequence(select, functionContext);
        } else {
            const fragment = this.createSequenceFragment();
            runTask(this.xsltSequenceConstructor(functionContext, body, fragment));
            items = this.takeItems(fragment);
        }

        items = this.convertToDeclaredType(items, functionDef, functionContext, 'XTTE0780');
        return items.length === 1 && !(items[0] instanceof XNode) ? items[0] : items;
    }

    /**
     * Implements `xsl:result-document` (XSLT 2.0).
     *
     * Creates a secondary output document. The output is stored in the
     * resultDocuments map, accessible via getResultDocuments().
     *
     * @param context The expression context.
     * @param template The xsl:result-document element.
     */
    protected *xsltResultDocument(context: ExprContext, template: XNode): Task {
        const hrefExpr = xmlGetAttribute(template, 'href') || '';
        const indentAttr = xmlGetAttribute(template, 'indent');
        const indent = indentAttr ? this.isYes(indentAttr) : this.outputIndent;

        // Evaluate href as attribute value template
        const href = this.xsltAttributeValue(hrefExpr, context);

        if (!href) {
            throw new Error('<xsl:result-document> requires a non-empty "href" attribute.');
        }

        // Check for duplicate result documents
        if (this.resultDocuments.has(href)) {
            throw new Error(`<xsl:result-document>: A document has already been created with href="${href}".`);
        }

        // Create a new output document for this result
        const resultDocument = new XDocument();

        // Process children into the new document
        yield this.xsltChildNodes(context, template, resultDocument);

        const methodAttr = xmlGetAttribute(template, 'method') || this.resolveOutputMethod(resultDocument);

        // Serialize the result document
        const serialized = methodAttr === 'json' ? this.serializeJson(resultDocument) : xmlTransformedText(resultDocument, {
            cData: this.options.cData,
            escape: this.options.escape,
            selfClosingTags: this.options.selfClosingTags,
            outputMethod: methodAttr as 'xml' | 'html' | 'text' | 'xhtml',
            outputVersion: this.outputVersion,
            itemSeparator: this.itemSeparator,
            indent,
            stripWhitespaceOutput: this.options.stripWhitespaceOutput,
            ...this.mergeOutputProperties(this.readOutputProperties(template, context))
        });

        // Store in result documents map
        this.resultDocuments.set(href, serialized);
    }

    /**
     * Get all result documents created by xsl:result-document.
     * @returns A map of href URIs to serialized output strings.
     */
    getResultDocuments(): Map<string, string> {
        return this.resultDocuments;
    }

    /**
     * Sets the package loader callback.
     * The callback is called when a package is referenced via xsl:use-package
     * but is not found in the registry.
     *
     * @param loader A function that loads package documents by URI and optional version.
     *               Returns the parsed package document, or null if not found.
     */
    setPackageLoader(loader: (uri: string, version?: string) => Promise<XNode | null>): void {
        this.packageLoader = loader;
    }

    /**
     * Pre-registers a package for use in transformations.
     * The package is parsed and stored in the internal registry.
     *
     * @param name The package name/URI.
     * @param packageDoc The parsed package document.
     * @param version Optional semantic version string.
     */
    async registerPackage(name: string, packageDoc: XNode, version?: string): Promise<void> {
        await this.loadAndRegisterPackage(name, packageDoc, version);
    }

    /**
     * Implements `xsl:perform-sort` (XSLT 2.0).
     *
     * Sorts a sequence of items without iteration. The sorted sequence
     * is available via xsl:sequence or other sequence-consuming instructions.
     *
     * @param context The expression context.
     * @param template The xsl:perform-sort element.
     * @param output The output node.
     */
    protected *xsltPerformSort(context: ExprContext, template: XNode, output?: XNode): Task {
        const select = xmlGetAttribute(template, 'select');

        // Get items to sort
        let items: XNode[];
        if (select) {
            items = this.xPath.xPathEvalItems(select, context);
        } else {
            // If no select, look for xsl:sequence children to provide items
            const sequenceChildren: XNode[] = [];
            for (const child of template.childNodes) {
                if (child.nodeType === DOM_ELEMENT_NODE && !this.isXsltElement(child, 'sort')) {
                    sequenceChildren.push(child);
                }
            }
            // Evaluate sequence children
            const fragment = this.createSequenceFragment();
            for (const child of sequenceChildren) {
                yield this.xsltProcessContext(context, child, fragment);
            }
            items = fragment.childNodes.map((node) => {
                const original = this.getOriginalNode(node);
                return original === node ? this.writtenItems.get(node) ?? node : original;
            });
        }

        if (items.length === 0) {
            return;
        }

        // Create sort context and apply sorting
        const sortContext = context.clone(items);
        this.xsltSort(sortContext, template, context);

        // Output the sorted items
        const destinationNode = output || this.outputDocument;
        for (const node of sortContext.nodeList) {
            this.writeSequenceItem(destinationNode, node);
        }
    }

    /**
     * Implements `xsl:namespace` (XSLT 2.0).
     *
     * Creates a namespace node in the result tree.
     *
     * @param context The expression context.
     * @param template The xsl:namespace element.
     * @param output The output node.
     */
    protected *xsltNamespace(context: ExprContext, template: XNode, output?: XNode): Task {
        const nameExpr = xmlGetAttribute(template, 'name');
        const selectExpr = xmlGetAttribute(template, 'select');

        if (!nameExpr && nameExpr !== '') {
            throw new Error('<xsl:namespace> requires a "name" attribute.');
        }

        // Evaluate name as attribute value template
        const prefix = this.xsltAttributeValue(nameExpr, context);

        // Get the namespace URI
        let namespaceUri: string;
        if (selectExpr) {
            namespaceUri = this.xPath.xPathEval(selectExpr, context).stringValue();
        } else {
            // Get value from child content
            const fragment = domCreateDocumentFragment(this.outputDocument);
            yield this.xsltChildNodes(context, template, fragment);
            namespaceUri = xmlValue(fragment);
        }

        // Validate namespace URI
        if (!namespaceUri) {
            throw new Error('<xsl:namespace> requires a non-empty namespace URI.');
        }

        // Create the namespace declaration on the output element
        const destinationNode = output || this.outputDocument;
        if (destinationNode.nodeType === DOM_ELEMENT_NODE) {
            if (prefix) {
                domSetAttribute(destinationNode, `xmlns:${prefix}`, namespaceUri);
            } else {
                domSetAttribute(destinationNode, 'xmlns', namespaceUri);
            }
        }
    }

    /**
     * Evaluates a variable or parameter and set it in the current input
     * context. Implements `xsl:variable`, `xsl:param`, and `xsl:with-param`.
     *
     * @param context The expression context.
     * @param template The template node.
     * @param override flag that defines if the value computed here
     * overrides the one already in the input context if that is the
     * case. I.e. decides if this is a default value or a local
     * value. `xsl:variable` and `xsl:with-param` override; `xsl:param` doesn't.
     */
    protected *xsltVariable(context: ExprContext, template: XNode, override: boolean): Task {
        const name = xmlGetAttribute(template, 'name');

        const isRequired = !override && this.isRequiredParameter(context, template);

        // A parameter of a template only takes the values passed to it. Other variables with
        // the same name don't replace its default value.
        if (!override && context.passedParameters) {
            const isTunnel = this.isYes(xmlGetAttribute(template, 'tunnel') ?? 'no');
            const passed = (isTunnel ? context.tunnelParameters : context.passedParameters)?.get(name);
            if (isRequired && !passed) {
                throw new Error(`XTDE0700: The template requires the parameter "${name}", which was not given.`);
            }
            context.setVariable(
                name,
                passed
                    ? this.convertValue(passed, template, context, 'XTTE0590')
                    : yield this.computeVariable(context, template)
            );
            return;
        }

        if (isRequired && !context.getVariable(name) && !this.options.parameters.some((p) => p.name === name)) {
            throw new Error(`XTDE0050: The stylesheet requires the parameter "${name}", which was not given.`);
        }

        const given = override ? null : context.getVariable(name);
        context.setVariable(
            name,
            given
                ? this.convertValue(given, template, context, 'XTTE0590')
                : yield this.computeVariable(context, template)
        );
    }

    /**
     * Whether an `xsl:param` has `required="yes"` (XSLT 2.0). It can't have a default value then.
     */
    private isRequiredParameter(context: ExprContext, template: XNode): boolean {
        if (this.isXslt10(context) || !this.isYes(xmlGetAttribute(template, 'required') ?? 'no')) {
            return false;
        }
        if (xmlGetAttribute(template, 'select')) {
            throw new Error('XTSE0010: xsl:param with required="yes" must not have a select attribute.');
        }
        this.rejectContent(template, 'XTSE0010: xsl:param with required="yes" must not have content.');
        return true;
    }

    /**
     * Computes the value of an `xsl:variable`, `xsl:param` or `xsl:with-param`.
     * @param context The expression context.
     * @param template The element.
     */
    private *computeVariable(context: ExprContext, template: XNode): Task<NodeValue> {
        const name = xmlGetAttribute(template, 'name');
        const select = xmlGetAttribute(template, 'select');

        const hasType = this.hasDeclaredType(template, context);
        const isParameter = this.isXsltElement(template, 'param');
        const typeError = isParameter ? 'XTTE0600' : 'XTTE0570';
        const nonAttributeChildren = template.childNodes.filter((n) => n.nodeType !== DOM_ATTRIBUTE_NODE);
        if (nonAttributeChildren.length > 0) {
            if (hasType) {
                // With `as`, the value is the sequence that the content gives
                const sequence = this.createSequenceFragment();
                yield this.xsltChildNodes(context, template, sequence);
                return this.xPath.toNodeValue(
                    this.convertToDeclaredType(this.takeItems(sequence), template, context, typeError)
                );
            }
            // Without `as`, it is a document (XSLT 2.0 section 9.3)
            const fragment = domCreateDocumentFragment(template.ownerDocument);
            yield this.xsltChildNodes(context, template, fragment);
            return new NodeSetValue([fragment]);
        }
        if (select) {
            return hasType
                ? this.xPath.toNodeValue(this.convertToDeclaredType(
                    this.xPath.xPathEvalSequence(select, context),
                    template,
                    context,
                    typeError
                ))
                : this.xPath.xPathEval(select, context);
        }
        if (!this.isXsltElement(template, 'with-param') && !this.isXsltElement(template.parentNode, 'iterate')) {
            const filteredParameter = this.options.parameters.filter((p) => p.name === name);
            if (filteredParameter.length > 0) {
                return this.convertValue(this.toNodeValue(filteredParameter[0].value), template, context, 'XTTE0590');
            }
        }
        if (hasType) {
            // The default value is an empty sequence. A parameter whose type doesn't allow it is required.
            return this.xPath.toNodeValue(
                this.convertToDeclaredType([], template, context, isParameter ? 'XTDE0610' : typeError)
            );
        }
        return new StringValue('');
    }

    /**
     * Register accepted variables from used packages into the context.
     * Called after processing package use-package declarations.
     * @param context The expression context.
     */
    private registerAcceptedVariables(context: ExprContext) {
        if (!this.currentPackage) {
            return;
        }

        // Iterate through all used packages
        this.currentPackage.usedPackages.forEach((usedPkg, packageKey) => {
            // Look at accepted components
            usedPkg.acceptedComponents.forEach((component, componentKey) => {
                if (component.type === 'variable' && component.name && component.isAccepted) {
                    // Process this variable node to get its value, as seen from its own package
                    const instruction = context.instruction;
                    try {
                        context.instruction = component.node;
                        runTask(this.xsltVariable(context, component.node, false));
                    } finally {
                        context.instruction = instruction;
                    }
                }
            });
        });
    }

    /**
     * Traverses the template node tree. Calls the main processing
     * function with the current input context for every child node of the
     * current template node.
     * @param context Normally the Expression Context.
     * @param template The XSL-T definition.
     * @param output If set, the output where the transformation should occur.
     */
    protected *xsltChildNodes(context: ExprContext, template: XNode, output?: XNode): Task {
        // Clone input context to keep variables declared here local to the
        // siblings of the children.
        const contextClone = context.clone();
        // Skip attribute nodes - they are stored in childNodes but should not be
        // processed as template content. Attributes belong to the element itself.
        const content = template.childNodes.filter((child) => child.nodeType !== DOM_ATTRIBUTE_NODE);
        yield this.xsltSequenceConstructor(contextClone, content, output);
    }

    /**
     * Processes the instructions of a sequence constructor, with `xsl:on-empty` and
     * `xsl:on-non-empty` if there are any.
     * @param context The context. The variables declared by the instructions are added to it.
     * @param content The instructions.
     * @param output The output.
     */
    private *xsltSequenceConstructor(context: ExprContext, content: XNode[], output?: XNode): Task {
        const hasConditional = content.some((node) => {
            const isElement = node.nodeType === DOM_ELEMENT_NODE;
            return isElement && (this.isXsltElement(node, 'on-empty') || this.isXsltElement(node, 'on-non-empty'));
        });
        if (hasConditional) {
            yield this.xsltConditionalContent(context, content, output);
            return;
        }
        for (const node of content) {
            yield this.xsltProcessContext(context, node, output);
        }
    }

    /**
     * Processes instructions that have `xsl:on-empty` or `xsl:on-non-empty` among them (XSLT 3.0
     * section 8.4). The others are processed first. If they write anything, except empty text,
     * `xsl:on-non-empty` is processed, in its place. Otherwise, `xsl:on-empty` is.
     * @param context The context of the instructions.
     * @param content The instructions.
     * @param output The output.
     */
    private *xsltConditionalContent(context: ExprContext, content: XNode[], output?: XNode): Task {
        const destination = output || this.outputDocument;
        const isNotEmptyText = (node: XNode) => !this.isTextNode(this.getOriginalNode(node)) || !this.isEmptyNode(node);

        const parts: { instruction?: XNode; fragment: XNode }[] = [];
        let onEmpty: XNode | undefined;
        let isEmpty = true;
        for (const child of content) {
            const isElement = child.nodeType === DOM_ELEMENT_NODE;
            if (onEmpty && (isElement || (this.isTextNode(child) && !isWhitespaceText(child)))) {
                throw new XPathDynamicError('XTSE0010', `<${onEmpty.nodeName}> must be the last instruction of its parent.`);
            }

            if (isElement && this.isXsltElement(child, 'on-empty')) {
                onEmpty = child;
                continue;
            }
            const fragment = this.createOutputFragment(destination);
            if (isElement && this.isXsltElement(child, 'on-non-empty')) {
                parts.push({ instruction: child, fragment });
                continue;
            }
            yield this.xsltProcessContext(context, child, fragment);
            isEmpty = isEmpty && !fragment.childNodes.some(isNotEmptyText);
            parts.push({ fragment });
        }

        if (isEmpty) {
            if (onEmpty) {
                yield this.writeSelectOrContent(context, onEmpty, output, 'XTSE3185');
            }
            return;
        }
        for (const { instruction, fragment } of parts) {
            if (instruction) {
                yield this.writeSelectOrContent(context, instruction, output, 'XTSE3185');
            } else {
                this.moveNodes(fragment, destination, isNotEmptyText);
            }
        }
    }

    /**
     * Processes child nodes while skipping xsl:on-empty and xsl:on-non-empty.
     * Used by instructions that handle these conditionals explicitly.
     */
    protected *xsltChildNodesExcludingConditional(context: ExprContext, template: XNode, output?: XNode): Task {
        const contextClone = context.clone();
        for (let i = 0; i < template.childNodes.length; ++i) {
            const child = template.childNodes[i];
            if (child.nodeType === DOM_ATTRIBUTE_NODE) {
                continue;
            }
            if (
                child.nodeType === DOM_ELEMENT_NODE &&
                this.isXsltElement(child) &&
                (child.localName === 'on-empty' || child.localName === 'on-non-empty')
            ) {
                continue;
            }
            yield this.xsltProcessContext(contextClone, child, output);
        }
    }

    private findConditionalChild(template: XNode, localName: 'on-empty' | 'on-non-empty'): XNode | null {
        for (const child of template.childNodes) {
            if (child.nodeType === DOM_ELEMENT_NODE && this.isXsltElement(child, localName)) {
                return child;
            }
        }
        return null;
    }

    /**
     * Writes a text node or a CDATA section of the stylesheet to the output.
     * `xsl:strip-space` is not considered: it applies only to the source document
     * (XSLT 1.0 section 3.4).
     * @param context The Expression Context.
     * @param template The text node or CDATA section of the stylesheet.
     * @param output The output.
     */
    private writeTemplateText(context: ExprContext, template: XNode, output: XNode) {
        if (!output) {
            return;
        }

        // Without `expand-text`, text is expanded in version 3.0, but not in a CDATA section:
        // the braces of a script or a style sheet are no expressions.
        const expand = this.getExpandText(template) ?? template.nodeType === DOM_TEXT_NODE;
        this.appendText(
            expand && this.supportsTextValueTemplates()
                ? this.xsltTextValueTemplate(template.nodeValue, context)
                : template.nodeValue,
            output
        );
    }

    private appendText(text: string, output: XNode): XNode {
        const node = domCreateTextNode(this.outputDocument, text);
        // Set siblingPosition to preserve insertion order during serialization
        node.siblingPosition = output.childNodes.length;
        domAppendChild(output, node);
        return node;
    }

    private supportsTextValueTemplates(): boolean {
        return !!this.version && parseFloat(this.version) >= 3.0;
    }

    /**
     * Finds the `expand-text` value in effect for a node of the stylesheet: the one of the
     * nearest element that has it, written `xsl:expand-text` on literal result elements.
     * @see [XSLT 3.0] section 5.6.2
     * @param template The node of the stylesheet.
     * @returns The value, or `undefined` if no element has the attribute.
     */
    private getExpandText(template: XNode): boolean | undefined {
        for (let element = template; element; element = element.parentNode) {
            if (element.nodeType !== DOM_ELEMENT_NODE) {
                continue;
            }

            const isInstruction = this.isXsltElement(element);
            const attribute = element.childNodes.find(
                (a: XNode) => a?.nodeType === DOM_ATTRIBUTE_NODE &&
                    (isInstruction ? a.nodeName === 'expand-text' : this.isXsltElement(a, 'expand-text'))
            );
            if (!attribute) {
                continue;
            }

            const value = attribute.nodeValue.trim();
            if (['yes', 'true', '1'].includes(value)) {
                return true;
            }
            if (['no', 'false', '0'].includes(value)) {
                return false;
            }
            throw new Error(`XTSE0020: Invalid value for expand-text: "${attribute.nodeValue}". It must be "yes" or "no".`);
        }

        return undefined;
    }

    /**
     * Passes template text to the output. The current template node does
     * not specify an XSL-T operation and therefore is appended to the
     * output with all its attributes. Then continues traversing the
     * template node tree.
     * @param context The Expression Context.
     * @param template The XSLT stylesheet or transformation.
     * @param output The output.
     */
    protected *xsltPassThrough(context: ExprContext, template: XNode, output: XNode): Task {
        switch (template.nodeType) {
            case DOM_TEXT_NODE:
            case DOM_CDATA_SECTION_NODE:
                if (this.xsltPassText(template)) {
                    this.writeTemplateText(context, template, output);
                }

                break;
            case DOM_ELEMENT_NODE:
                let node: XNode;
                let elementContext = context;
                // Don't change context based on input document structure
                // The context should remain as provided, unless explicitly changed by XSLT instructions
                node = context.nodeList[context.position];

                let newNode: XNode;
                let qualifiedName = template.nodeName;
                let namespaceUri = template.namespaceUri;
                const templatePrefix = template.prefix || '';
                const aliasPrefix = this.namespaceAliases.get(templatePrefix);
                if (aliasPrefix) {
                    const localName = template.localName || template.nodeName;
                    if (aliasPrefix === '#default') {
                        qualifiedName = localName;
                        namespaceUri = this.resolveNamespaceUriForPrefix(template, null);
                    } else {
                        qualifiedName = `${aliasPrefix}:${localName}`;
                        namespaceUri = this.resolveNamespaceUriForPrefix(template, aliasPrefix);
                    }
                }

                newNode = this.outputDocument.createElementNS(namespaceUri, qualifiedName);

                // Set position based on current number of children in output
                // This preserves document order for literal elements in templates
                // (Issue #158: text nodes before block elements should stay before them)
                // We don't copy siblingPosition from input node because it's from a different document
                newNode.siblingPosition = (output || this.outputDocument).childNodes.length;

                domAppendChild(output || this.outputDocument, newNode);

                if (aliasPrefix) {
                    if (aliasPrefix === '#default') {
                        if (namespaceUri) {
                            domSetAttribute(newNode, 'xmlns', namespaceUri);
                        }
                    } else if (namespaceUri) {
                        domSetAttribute(newNode, `xmlns:${aliasPrefix}`, namespaceUri);
                    }
                } else if (namespaceUri) {
                    const prefix = templatePrefix || (qualifiedName.includes(':') ? qualifiedName.split(':')[0] : null);
                    const nsAttr = prefix ? `xmlns:${prefix}` : 'xmlns';
                    if (!this.isNamespaceDeclaredOnAncestor(output, nsAttr, namespaceUri)) {
                        domSetAttribute(newNode, nsAttr, namespaceUri);
                    }
                }

                // Apply attribute sets from the xsl:use-attribute-sets attribute on literal elements
                // (XSLT 1.0 section 7.1.4). The name without a prefix is accepted too.
                const useAttributeSetsAttr = template.childNodes.find(
                    (a: XNode) => a?.nodeType === DOM_ATTRIBUTE_NODE &&
                        (a.nodeName === 'use-attribute-sets' ||
                            this.isXsltElement(a, 'use-attribute-sets'))
                );
                if (useAttributeSetsAttr) {
                    yield this.applyAttributeSets(elementContext, newNode, useAttributeSetsAttr.nodeValue);
                }

                // Attributes in the XSLT namespace are instructions to the processor,
                // so they are not written to the output (XSLT 1.0 section 7.1.1).
                const templateAttributes = template.childNodes.filter(
                    (a: XNode) => a?.nodeType === DOM_ATTRIBUTE_NODE &&
                        a.nodeName !== 'use-attribute-sets' &&
                        !this.isXsltElement(a)
                );
                let excludedNamespaceUris: Set<string> | null = null;
                for (const attribute of templateAttributes) {
                    const name = attribute.nodeName;
                    if (name === 'xmlns' || name.startsWith('xmlns:')) {
                        // A namespace declared on the literal element is not copied when its
                        // URI is excluded (XSLT 1.0 section 7.1.1). The namespace of the element
                        // or of one of its attributes is still declared where it is used.
                        if (!excludedNamespaceUris) {
                            excludedNamespaceUris = this.getExcludedResultNamespaceUris(template);
                        }
                        if (excludedNamespaceUris.has(attribute.nodeValue)) {
                            continue;
                        }
                    }

                    const value = this.xsltAttributeValue(attribute.nodeValue, elementContext);
                    const attributeUri = isNamespaceDeclaration(attribute) ? null : attribute.namespaceUri || null;
                    this.writeAttribute(newNode, name, value, attributeUri);
                }

                // The content comes last: an xsl:attribute in it replaces an attribute with
                // the same name that is already on the element (XSLT 1.0 section 7.1.3).
                yield this.xsltChildNodes(elementContext, template, newNode);

                break;
            default:
                // This applies also to the DOCUMENT_NODE of the XSL stylesheet,
                // so we don't have to treat it specially.
                yield this.xsltChildNodes(context, template, output);
        }
    }

    /**
     * Determines if a text node in the XSLT template document is to be
     * stripped according to XSLT whitespace stripping rules.
     * @see [XSLT], section 3.4.
     * @param template The XSLT template.
     * @returns False if the text is stripped.
     */
    protected xsltPassText(template: XNode) {
        if (!isWhitespaceText(template)) {
            return true;
        }

        let element = template.parentNode;
        if (this.isXsltElement(element, 'text')) {
            return true;
        }

        while (element && element.nodeType == DOM_ELEMENT_NODE) {
            const xmlspace = domGetAttributeValue(element, 'xml:space');
            if (xmlspace) {
                if (xmlspace == 'default') {
                    return false;
                }

                if (xmlspace == 'preserve') {
                    return true;
                }
            }

            element = element.parentNode;
        }

        return false;
    }

    protected findAttributeInContext(attributeName: string, context: ExprContext): XNode {
        return context.nodeList[context.position].childNodes.find(
            (a: XNode) => a.nodeType === DOM_ATTRIBUTE_NODE && a.nodeName === attributeName
        );
    }

    /**
     * Evaluates an XSL-T attribute value template. Attribute value
     * templates are attributes on XSL-T elements that contain XPath
     * expressions in braces {}. The XSL-T expressions are evaluated in
     * the current input context.
     * @see [XSLT] section 7.6.2
     * @param value The attribute value.
     * @param context The Expression Context.
     * @returns The value with its expressions evaluated.
     */
    protected xsltAttributeValue(value: any, context: ExprContext) {
        return this.expandValueTemplate(
            value,
            (expression) => this.evaluateTemplateExpression(expression, context)
        );
    }

    /**
     * Evaluates text value templates in XSLT 3.0. Text value templates
     * allow XPath expressions in braces {} within text nodes.
     * The expressions are evaluated in the current input context.
     * @param value The text node value to process
     * @param context The expression context
     * @returns The processed text with expressions evaluated
     */
    protected xsltTextValueTemplate(value: string, context: ExprContext): string {
        return this.expandValueTemplate(value, (expression) => {
            try {
                return this.evaluateTemplateExpression(expression, context);
            } catch (e) {
                throw new Error(`Error evaluating text value template expression "${expression}": ${e.message}`);
            }
        });
    }

    /**
     * Evaluates an expression of a value template to a string. Since XSLT 2.0, it has
     * all the items of the sequence, separated by spaces.
     */
    private evaluateTemplateExpression(expression: string, context: ExprContext): string {
        return this.isXslt10(context)
            ? this.xPath.xPathEval(expression, context).stringValue()
            : this.evaluateSelectText(context, expression);
    }

    /**
     * Replaces the expressions in braces of a value template. Outside an expression,
     * `{{` and `}}` stand for literal braces, and an unmatched brace is kept as it is.
     * @param value The value template.
     * @param evaluate Evaluates an expression to a string.
     * @returns The expanded value.
     */
    private expandValueTemplate(value: any, evaluate: (expression: string) => string) {
        if (!value || !/[{}]/.test(value)) {
            return value;
        }

        let result = '';
        let i = 0;
        while (i < value.length) {
            const char = value[i];
            if ((char === '{' || char === '}') && value[i + 1] === char) {
                result += char;
                i += 2;
                continue;
            }

            const end = char === '{' ? this.findExpressionEnd(value, i + 1) : -1;
            if (end < 0) {
                result += char;
                i++;
                continue;
            }

            result += evaluate(value.substring(i + 1, end));
            i = end + 1;
        }

        return result;
    }

    /**
     * Finds the brace that closes an expression of a value template. Braces in string
     * literals don't count, and those of the expression itself, as in `map{'a': 1}`,
     * are matched in pairs.
     * @param value The value template.
     * @param start The index where the expression starts.
     * @returns The index of the closing brace, or -1 if there is none.
     */
    private findExpressionEnd(value: string, start: number): number {
        let depth = 1;
        let quote = '';
        for (let i = start; i < value.length; i++) {
            const char = value[i];
            if (quote) {
                if (char === quote) {
                    quote = '';
                }
            } else if (char === '"' || char === "'" || char === '`') {
                quote = char;
            } else if (char === '{') {
                depth++;
            } else if (char === '}' && --depth === 0) {
                return i;
            }
        }

        return -1;
    }

    /**
     * Evaluates an XPath expression in the current input context as a
     * match.
     * @see [XSLT] section 5.2, paragraph 1
     * @param match TODO
     * @param context The Expression Context.
     * @param axis The XPath axis. Used when the match does not start with the parent.
     * @returns {XNode[]} A list of the found nodes.
     */
    protected xsltMatch(match: string, context: ExprContext, axis?: string): XNode[] {
        const expression = this.xPath.xPathParseWithFallback(match, axis);
        return this.matchResolver.expressionMatch(expression, context);
    }

    /**
     * Creates the context for the templates called by an instruction, with the values
     * of its `xsl:with-param` child nodes. They are computed in the context of the
     * instruction, so they don't see each other.
     * @param context The context of the instruction.
     * @param template The instruction, such as `xsl:call-template`.
     * @returns The context to execute the templates.
     */
    protected *xsltWithParam(context: ExprContext, template: XNode): Task<ExprContext> {
        const passedParameters = new Map<string, NodeValue>();
        const tunnelParameters = new Map(context.tunnelParameters ?? []);
        for (const childNode of template.childNodes) {
            if (childNode.nodeType === DOM_ELEMENT_NODE && this.isXsltElement(childNode, 'with-param')) {
                const isTunnel = this.isYes(xmlGetAttribute(childNode, 'tunnel') ?? 'no');
                const value = yield this.computeVariable(context, childNode);
                (isTunnel ? tunnelParameters : passedParameters).set(xmlGetAttribute(childNode, 'name'), value);
            }
        }
        return context.createTemplateScope(passedParameters, tunnelParameters);
    }

    /**
     * Makes the namespace prefixes declared by the imported and included stylesheets
     * available to their XPath expressions. When modules use the same prefix for
     * different namespaces, the one with the highest import precedence wins.
     * @param tree The stylesheet tree.
     * @param context The expression context, with the namespaces of the main stylesheet.
     */
    private registerModuleNamespaces(tree: StylesheetTree, context: ExprContext) {
        this.registerNamespaces(
            [...tree.levels].reverse().reduce((roots: XNode[], level) => roots.concat(level.roots), []),
            context
        );
    }

    /**
     * Makes the namespace prefixes declared on some elements available to XPath
     * expressions, unless they already are.
     */
    private registerNamespaces(elements: XNode[], context: ExprContext) {
        const attributes = elements
            .reduce((all: XNode[], root) => all.concat(root.childNodes), [])
            .filter((node) => node.nodeType === DOM_ATTRIBUTE_NODE && node.prefix === 'xmlns');
        for (const attribute of attributes) {
            if (!(attribute.localName in context.knownNamespaces)) {
                context.knownNamespaces[attribute.localName] = attribute.nodeValue;
            }
        }
    }

    /**
     * Collect all attribute set definitions from the stylesheet.
     * Called at stylesheet initialization time.
     * @param declarations The top-level nodes of a stylesheet level.
     */
    private collectAttributeSets(declarations: XNode[]) {
        for (const child of declarations) {
            if (
                child.nodeType === DOM_ELEMENT_NODE &&
                this.isXsltElement(child, 'attribute-set')
            ) {
                const name = xmlGetAttribute(child, 'name');
                const attributes = child.childNodes.filter(
                    (n: XNode) => n.nodeType === DOM_ELEMENT_NODE && this.isXsltElement(n, 'attribute')
                );

                if (name) {
                    const existing = this.attributeSets.get(name);
                    if (existing && existing.length) {
                        // Merge attributes from multiple xsl:attribute-set declarations with the same name.
                        this.attributeSets.set(name, [...existing, ...attributes]);
                    } else {
                        this.attributeSets.set(name, attributes);
                    }
                }
            }
        }
    }

    /**
     * Collect all user-defined function definitions of a stylesheet level.
     * They replace the ones with the same name and number of parameters in levels collected before.
     * @param declarations The top-level nodes of the stylesheet level.
     */
    private collectUserDefinedFunctions(declarations: XNode[]) {
        const functions = declarations.filter(
            (node) => node.nodeType === DOM_ELEMENT_NODE && this.isXsltElement(node, 'function')
        );
        for (const node of functions) {
            this.userDefinedFunctions.delete(this.getFunctionKey(xmlGetAttribute(node, 'name'), node));
        }
        for (const node of functions) {
            this.xsltFunction(node);
        }
    }

    /**
     * Register user-defined functions in the expression context.
     * This makes them available to XPath expressions.
     * @param context The expression context.
     */
    private registerUserDefinedFunctionsInContext(context: ExprContext) {
        if (this.userDefinedFunctions.size === 0 && !this.hasAcceptedFunctions()) {
            return;
        }

        const functionsMap = new Map<string, {
            functionDef: XNode;
            executor:(ctx: ExprContext, functionDef: XNode, args: any[]) => any;
        }>();

        // Register user-defined functions from the current stylesheet
        this.userDefinedFunctions.forEach((functionDef, key) => {
            functionsMap.set(key, {
                functionDef,
                executor: (ctx: ExprContext, funcDef: XNode, args: any[]) => this.executeUserDefinedFunctionSync(ctx, funcDef, args)
            });
        });

        // Register functions from accepted components in used packages
        this.registerAcceptedFunctions(functionsMap);

        context.userDefinedFunctions = functionsMap;
    }

    /**
     * Check if there are any accepted functions in used packages.
     */
    private hasAcceptedFunctions(): boolean {
        if (!this.currentPackage) {
            return false;
        }

        let hasAccepted = false;
        this.currentPackage.usedPackages.forEach((usedPkg) => {
            usedPkg.acceptedComponents.forEach((component) => {
                if (component.type === 'function' && component.isAccepted) {
                    hasAccepted = true;
                }
            });
        });
        return hasAccepted;
    }

    /**
     * Register accepted functions from used packages.
     * @param functionsMap The map to register functions into.
     */
    private registerAcceptedFunctions(
        functionsMap: Map<string, {
            functionDef: XNode;
            executor: (ctx: ExprContext, functionDef: XNode, args: any[]) => any;
        }>
    ) {
        if (!this.currentPackage) {
            return;
        }

        // Iterate through all used packages
        this.currentPackage.usedPackages.forEach((usedPkg, packageKey) => {
            // Look at accepted components
            usedPkg.acceptedComponents.forEach((component, componentKey) => {
                if (component.type === 'function' && component.name && component.isAccepted) {
                    // Check for overrides - use the effective component
                    const effectiveComponent = this.getEffectiveComponent(component);
                    // Register this function
                    functionsMap.set(this.getFunctionKey(component.name, effectiveComponent.node), {
                        functionDef: effectiveComponent.node,
                        executor: (ctx: ExprContext, funcDef: XNode, args: any[]) => this.executeUserDefinedFunctionSync(ctx, funcDef, args)
                    });
                }
            });
        });
    }

    /**
     * Apply one or more attribute sets to an element.
     * Parses space-separated attribute set names and applies them.
     * @param context The Expression Context.
     * @param element The element to apply attributes to.
     * @param setNames Space-separated attribute set names.
     */
    protected *applyAttributeSets(
        context: ExprContext,
        element: XNode,
        setNames: string
    ): Task {
        if (!setNames || !setNames.trim()) {
            return;
        }

        // Parse space-separated set names
        const names = setNames.trim().split(/\s+/);
        const processedSets = new Set<string>();

        for (const name of names) {
            yield this.applyAttributeSet(context, element, name, processedSets);
        }
    }

    /**
     * Apply a single attribute set to an element.
     * Handles recursive attribute sets with cycle detection.
     * @param context The Expression Context.
     * @param element The element to apply attributes to.
     * @param setName The name of the attribute set to apply.
     * @param processedSets Set of already-processed attribute set names (for cycle detection).
     */
    private *applyAttributeSet(
        context: ExprContext,
        element: XNode,
        setName: string,
        processedSets: Set<string>
    ): Task {
        // Prevent infinite recursion
        if (processedSets.has(setName)) {
            return;
        }
        processedSets.add(setName);

        const attributeNodes = this.attributeSets.get(setName);
        if (!attributeNodes) {
            // Silently ignore missing attribute set (spec allows)
            return;
        }

        // Apply attributes from this set
        for (const attrNode of attributeNodes) {
            // First, apply any nested attribute sets referenced by the owning attribute-set
            let nestedSets: string | null = null;
            const ownerNode = (attrNode as any).parentNode as XNode | null;
            if (ownerNode) {
                nestedSets = xmlGetAttribute(ownerNode, 'use-attribute-sets');
            }
            if (nestedSets) {
                // XSLT allows a whitespace-separated list of attribute-set names
                for (const nestedName of nestedSets.trim().split(/\s+/)) {
                    if (nestedName) {
                        yield this.applyAttributeSet(context, element, nestedName, processedSets);
                    }
                }
            }

            // Now apply the attribute itself
            yield this.xsltAttribute(context, attrNode, element);
        }
    }

    /**
     * Test if an element is a supported extension.
     * Returns false for unrecognized elements in non-XSLT namespaces.
     * @param node The element to test.
     * @returns True if the element is supported, false if it's an unrecognized extension.
     */
    protected isExtensionElementSupported(node: XNode): boolean {
        if (node.nodeType !== DOM_ELEMENT_NODE) {
            // Only elements can be extension elements; everything else is always supported.
            return true;
        }

        const namespaceUri = node.namespaceUri;

        if (!namespaceUri) {
            // Unqualified elements (no namespace) are treated as literal result elements.
            return true;
        }

        // Elements in the XSLT namespace are XSLT instructions, not extension elements.
        if (this.isXsltElement(node)) {
            return true;
        }

        // Namespaced, non-XSLT elements are considered extension elements. If the
        // namespace is not in the supported set, mark as unsupported so fallback can run.
        if (!this.supportedExtensions.has(namespaceUri)) {
            return false;
        }

        // The element is in a supported extension namespace.
        return true;
    }

    /**
     * Gets the `xsl:fallback` children of an extension element or an unknown instruction.
     * @param node The element.
     * @returns The `xsl:fallback` elements, in document order.
     */
    protected getFallbackElements(node: XNode): XNode[] {
        return node.childNodes.filter(
            (child) => child.nodeType === DOM_ELEMENT_NODE && this.isXsltElement(child, 'fallback')
        );
    }

    /**
     * Executes the content of `xsl:fallback` elements, in sequence (XSLT 1.0 section 15).
     * @param context The Expression Context.
     * @param fallbacks The `xsl:fallback` elements.
     * @param output The output node.
     */
    private *executeFallbacks(context: ExprContext, fallbacks: XNode[], output?: XNode): Task {
        for (const fallback of fallbacks) {
            yield this.xsltChildNodes(context, fallback, output);
        }
    }

    /**
     * Process an extension element with fallback support.
     * If a fallback is defined, executes it; otherwise treats element as literal.
     * @param context The Expression Context.
     * @param element The extension element.
     * @param output The output node.
     */
    protected *xsltExtensionElement(
        context: ExprContext,
        element: XNode,
        output?: XNode
    ): Task {
        const fallbacks = this.getFallbackElements(element);

        if (fallbacks.length > 0) {
            yield this.executeFallbacks(context, fallbacks, output);
        } else {
            // No fallback: treat as literal result element
            // (Copy the element and its content to output)
            yield this.xsltPassThrough(context, element, output);
        }
    }

    /**
     * Test if the given element is an XSLT element, optionally the one with the given name.
     * @param {XNode} element The element.
     * @param {string} opt_wantedName The name for comparison.
     * @returns True, if element is an XSL node. False otherwise.
     */
    protected isXsltElement(element: XNode, opt_wantedName?: string) {
        if (opt_wantedName && element.localName != opt_wantedName) return false;
        if (element.namespaceUri) return element.namespaceUri === 'http://www.w3.org/1999/XSL/Transform';
        return element.prefix === 'xsl'; // backwards compatibility with earlier versions of xslt-processor
    }
}
