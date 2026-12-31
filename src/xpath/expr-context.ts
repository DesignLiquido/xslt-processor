import { DOM_DOCUMENT_NODE } from '../constants';
import { BooleanValue } from './values/boolean-value';
import { NodeSetValue } from './values/node-set-value';
import { NumberValue } from './values/number-value';
import { StringValue } from './values/string-value';
import { MapValue } from './values/map-value';
import { ArrayValue } from './values/array-value';
import { FunctionValue } from './values/function-value';
import { AtomicValue } from './values/atomic-value';
import { TOK_NUMBER } from './tokens';
import { XNode } from '../dom';
import { XsltDecimalFormatSettings } from '../xslt/types';
import { NodeValue } from './values';

/** The `xsl:key` declarations with the same name. */
export interface XsltKey {
    declarations: XNode[];

    /**
     * Gives the nodes of a tree by their key values, in document order. They are collected
     * the first time that the key is used in the tree.
     * @param root The root of the tree.
     * @param context A context of the transformation, which gives the global variables.
     */
    getIndex(root: XNode, context: ExprContext): Map<string, XNode[]>;
}

/**
 * XPath expression evaluation context. An XPath context consists of a
 * DOM node, a list of DOM nodes that contains this node, a number
 * that represents the position of the single node in the list, and a
 * current set of variable bindings. (See XPath spec.)
 *
 *   setVariable(name, expr) -- binds given XPath expression to the
 *   name.
 *
 *   getVariable(name) -- what the name says.
 *
 *   setNode(position) -- sets the context to the node at the given
 *   position. Needed to implement scoping rules for variables in
 *   XPath. (A variable is visible to all subsequent siblings, not
 *   only to its children.)
 *
 *   set/isCaseInsensitive -- specifies whether node name tests should
 *   be case sensitive.  If you're executing xpaths against a regular
 *   HTML DOM, you probably don't want case-sensitivity, because
 *   browsers tend to disagree about whether elements & attributes
 *   should be upper/lower case.  If you're running xpaths in an
 *   XSLT instance, you probably DO want case sensitivity, as per the
 *   XSL spec.
 *
 *   set/isReturnOnFirstMatch -- whether XPath evaluation should quit as soon
 *   as a result is found. This is an optimization that might make sense if you
 *   only care about the first result.
 *
 *   set/isIgnoreNonElementNodesForNTA -- whether to ignore non-element nodes
 *   when evaluating the "node()" any node test. While technically this is
 *   contrary to the XPath spec, practically it can enhance performance
 *   significantly, and makes sense if you a) use "node()" when you mean "*",
 *   and b) use "//" when you mean "/descendant::* /".
 */
export class ExprContext {
    position: number;
    nodeList: XNode[];
    xsltVersion: '1.0' | '2.0' | '3.0';

    variables: { [name: string]: NodeValue };

    /** The `xsl:key` declarations, by name. Shared by the contexts of a transformation. */
    keys: Map<string, XsltKey>;
    knownNamespaces: { [alias: string]: string };

    /**
     * Custom system properties for system-property() function.
     * Overrides the default properties (xsl:version, xsl:vendor, xsl:vendor-url).
     */
    systemProperties?: { [name: string]: string };

    /**
     * Strips the whitespace of a source document, by the `xsl:strip-space` declarations, if
     * there are any. The result may be a copy.
     */
    stripWhitespace?: (document: XNode) => XNode;

    /** Loader for the collection() function. */
    collectionLoader?: (uri?: string) => XNode[] | null;

    /** Loader for the unparsed-text() and unparsed-text-available() functions. */
    textLoader?: (uri: string, encoding?: string) => string | null;

    /**
     * The documents, collections and texts already loaded, by URI. The same URI always gives
     * the same result. Shared by the contexts of a transformation.
     */
    loadedDocuments: Map<string, XNode | null>;
    loadedCollections: Map<string | undefined, XNode[]>;
    loadedTexts: Map<string, { text: string } | { error: string }>;

    /**
     * Document loader function for the document(), doc() and doc-available() functions.
     * Takes a URI and returns an XNode document, or null if loading fails.
     */
    documentLoader?: (uri: string) => XNode | null;

    /**
     * The stylesheet document being processed. Used by the document('') function
     * (XSLT 1.0 Section 12.1), which must resolve the empty string to the
     * stylesheet itself, independently of any documentLoader.
     */
    stylesheetRoot?: XNode;

    /** The location of the main stylesheet, if known. */
    stylesheetUri?: string;

    /**
     * The element of the stylesheet being processed, which has the expressions to evaluate.
     * It gives their static context, such as the base URI.
     */
    instruction?: XNode;

    /**
     * Unparsed entity URIs for the unparsed-entity-uri() function.
     * Maps entity names to their URIs. They take precedence over the ones declared in the
     * internal DTD subset of the source document.
     */
    unparsedEntities?: { [name: string]: string };

    /**
     * The time that current-dateTime() and similar functions return. It is the same
     * during the whole transformation (XPath 2.0 functions, section 16).
     */
    currentDateTime: Date;

    /**
     * Warning callback for non-fatal XPath/XSLT warnings.
     */
    warningsCallback?: (...args: any[]) => void;

    caseInsensitive: any;
    ignoreAttributesWithoutValue: any;
    returnOnFirstMatch: any;
    ignoreNonElementNodesForNTA: any;

    /**
     * The elements with a unique ID, by the root of their tree, for the id() function.
     * Filled when needed, and shared by the contexts of a transformation.
     */
    idIndexes: WeakMap<XNode, Map<string, XNode>>;

    /** The attributes that refer to each ID, as `idIndexes`, for the idref() function. */
    idrefIndexes: WeakMap<XNode, Map<string, XNode[]>>;

    /**
     * The namespaces that each element of the stylesheet has in scope, by prefix. Filled when
     * needed, and shared by the contexts of a transformation.
     */
    declaredNamespaces: WeakMap<XNode, { [prefix: string]: string }>;

    /** The `xpath-default-namespace` in scope for each element of the stylesheet already used. */
    defaultElementNamespaces: WeakMap<XNode, string>;

    /**
     * The context of the global variables, which are the only ones of other templates
     * that a template can use. Not set while the global context itself is created.
     */
    globalContext?: ExprContext;

    /**
     * The context where the variables that this one doesn't have are looked for. It is the
     * parent, except in the context of a template, where it is the global context.
     */
    variableParent: ExprContext | null;

    /**
     * The values given by `xsl:with-param` to the current template, by name.
     * Not set outside templates.
     */
    passedParameters?: Map<string, NodeValue>;

    /**
     * The values given by `xsl:with-param` with `tunnel="yes"`, by name. They go through
     * the templates that don't declare them (XSLT 2.0 section 10.1.2).
     */
    tunnelParameters?: Map<string, NodeValue>;

    parent: ExprContext | null;
    root: XNode;
    decimalFormatSettings: XsltDecimalFormatSettings;

    /**
     * Finds an `xsl:decimal-format` as seen from an instruction of the stylesheet.
     * An empty name is the one of the default format.
     */
    findDecimalFormat?: (instruction: XNode, name: string) => XsltDecimalFormatSettings | undefined;

    inApplyTemplates: boolean;
    baseTemplateMatched: boolean;

    /**
     * Regex groups from xsl:analyze-string for regex-group() function.
     * Index 0 is the full match, 1+ are captured groups.
     */
    regexGroups?: string[];

    /**
     * The iteration of the closest `xsl:iterate`: whether `xsl:break` ended the loop, and the
     * parameters that `xsl:next-iteration` gives to the next one.
     */
    iteration?: { isBroken: boolean; parameters: Map<string, NodeValue> };

    /**
     * Current group from xsl:for-each-group for current-group() function.
     * Contains the nodes/items in the current group being processed.
     */
    currentGroup?: XNode[];

    /**
     * Current grouping key from xsl:for-each-group for current-grouping-key() function.
     * Contains the key value of the current group being processed.
     */
    currentGroupingKey?: any;

    /**
     * User-defined XSLT functions from xsl:function declarations.
     * Maps the name and the number of parameters, as in `f:name#2`, to function definition info.
     */
    userDefinedFunctions?: Map<string, {
        functionDef: XNode;
        executor: (context: ExprContext, functionDef: XNode, args: any[]) => any;
    }>;

    /**
     * Constructor -- gets the node, its position, the node set it
     * belongs to, and a parent context as arguments. The parent context
     * is used to implement scoping rules for variables: if a variable
     * is not found in the current context, it is looked for in the
     * parent context, recursively. Except for node, all arguments have
     * default values: default position is 0, default node set is the
     * set that contains only the node, and the default parent is null.
     *
     * Notice that position starts at 0 at the outside interface;
     * inside XPath expressions this shows up as position()=1.
     * @param nodeList The list of nodes that contains the current node. This is needed to implement the position() and last() functions, and to evaluate predicates.
     * @param xsltVersion The XSLT version in use, which may affect certain function behaviors (e.g. 1.0 vs 2.0).
     * @param opt_position The position of the current node in the nodeList. Defaults to 0.
     * @param opt_parent The parent expression context, used for variable scoping. Defaults to null.
     * @param opt_caseInsensitive Whether node name tests should be case insensitive. Defaults to false.
     * @param opt_ignoreAttributesWithoutValue Whether to ignore attributes that have no value (e.g. <input disabled>) when evaluating XPath expressions. Defaults to false.
     * @param opt_returnOnFirstMatch Whether XPath evaluation should return as soon as the first match is found. Defaults to false.
     * @param opt_ignoreNonElementNodesForNTA Whether to ignore non-element nodes when evaluating the "node()" any node test. Defaults to false.
     */
    constructor(
        nodeList: XNode[],
        xsltVersion: '1.0' | '2.0' | '3.0' = '1.0',
        opt_position?: number,
        opt_decimalFormatSettings?: XsltDecimalFormatSettings,
        opt_variables?: { [name: string]: any },
        opt_knownNamespaces?: { [alias: string]: string },
        opt_parent?: ExprContext,
        opt_caseInsensitive?: any,
        opt_ignoreAttributesWithoutValue?: any,
        opt_returnOnFirstMatch?: any,
        opt_ignoreNonElementNodesForNTA?: any,
        opt_warningsCallback?: (...args: any[]) => void
    ) {
        this.nodeList = nodeList;
        this.xsltVersion = xsltVersion;

        this.position = opt_position || 0;

        this.variables = opt_variables || {};
        this.keys = opt_parent?.keys ?? new Map();
        this.idIndexes = opt_parent?.idIndexes ?? new WeakMap();
        this.idrefIndexes = opt_parent?.idrefIndexes ?? new WeakMap();
        this.declaredNamespaces = opt_parent?.declaredNamespaces ?? new WeakMap();
        this.defaultElementNamespaces = opt_parent?.defaultElementNamespaces ?? new WeakMap();
        this.knownNamespaces = opt_knownNamespaces || {};
        this.stylesheetRoot = opt_parent?.stylesheetRoot;
        this.stylesheetUri = opt_parent?.stylesheetUri;
        this.instruction = opt_parent?.instruction;
        this.stripWhitespace = opt_parent?.stripWhitespace;
        this.documentLoader = opt_parent?.documentLoader;
        this.collectionLoader = opt_parent?.collectionLoader;
        this.textLoader = opt_parent?.textLoader;
        this.loadedDocuments = opt_parent?.loadedDocuments ?? new Map();
        this.loadedCollections = opt_parent?.loadedCollections ?? new Map();
        this.loadedTexts = opt_parent?.loadedTexts ?? new Map();
        this.currentDateTime = opt_parent?.currentDateTime ?? new Date();

        this.parent = opt_parent || null;
        this.variableParent = this.parent;
        this.globalContext = opt_parent?.globalContext;
        this.iteration = opt_parent?.iteration;
        this.passedParameters = opt_parent?.passedParameters;
        this.tunnelParameters = opt_parent?.tunnelParameters;
        this.caseInsensitive = opt_caseInsensitive || false;
        this.ignoreAttributesWithoutValue = opt_ignoreAttributesWithoutValue || false;
        this.returnOnFirstMatch = opt_returnOnFirstMatch || false;
        this.ignoreNonElementNodesForNTA = opt_ignoreNonElementNodesForNTA || false;
        this.findDecimalFormat = opt_parent?.findDecimalFormat;
        this.inApplyTemplates = false;
        this.baseTemplateMatched = false;
        this.warningsCallback = opt_warningsCallback ?? opt_parent?.warningsCallback;

        this.decimalFormatSettings = opt_decimalFormatSettings || {
            decimalSeparator: '.',
            groupingSeparator: ',',
            infinity: 'Infinity',
            minusSign: '-',
            naN: 'NaN',
            percent: '%',
            perMille: '‰',
            zeroDigit: '0',
            digit: '#',
            patternSeparator: ';'
        };

        if (opt_parent) {
            this.root = opt_parent.root;
        } else if (this.nodeList[this.position].nodeType == DOM_DOCUMENT_NODE) {
            // NOTE(mesch): DOM Spec stipulates that the ownerDocument of a
            // document is null. Our root, however is the document that we are
            // processing, so the initial context is created from its document
            // node, which case we must handle here explicitly.
            this.root = this.nodeList[this.position];
        } else {
            this.root = this.nodeList[this.position].ownerDocument;
        }
    }

    /**
     * clone() -- creates a new context with the current context as
     * parent. If passed as argument to clone(), the new context has a
     * different node, position, or node set. What is not passed is
     * inherited from the cloned context.
     * @param opt_nodeList The node list for the new context. If not provided, the new context inherits the node list of the current context.
     * @param opt_position The position for the new context. If not provided, the new context inherits the position of the current context.
     * @returns A new ExprContext instance with the specified node list and position, and the current context as its parent.
     */
    clone(opt_nodeList?: XNode[], opt_position?: number) {
        return new ExprContext(
            opt_nodeList || this.nodeList,
            this.xsltVersion,
            typeof opt_position !== 'undefined' ? opt_position : this.position,
            this.decimalFormatSettings,
            Object.create(this.variables || {}),
            this.knownNamespaces,
            this,
            this.caseInsensitive,
            this.ignoreAttributesWithoutValue,
            this.returnOnFirstMatch,
            this.ignoreNonElementNodesForNTA,
            this.warningsCallback
        );
    }

    /**
     * Creates the context to execute a template or a function. It has the global variables,
     * but not the ones of the caller, and the given parameters.
     * @param passedParameters The values for its `xsl:param` elements.
     * @param tunnelParameters The values for the ones with `tunnel="yes"`.
     */
    createTemplateScope(
        passedParameters: Map<string, NodeValue> = new Map(),
        tunnelParameters: Map<string, NodeValue> = new Map()
    ): ExprContext {
        const scope = this.clone();
        if (this.globalContext) {
            scope.variableParent = this.globalContext;
            scope.variables = Object.create(this.globalContext.variables);
        }
        scope.passedParameters = passedParameters;
        scope.tunnelParameters = tunnelParameters;
        return scope;
    }

    setVariable(name: string, value?: NodeValue | string) {
        if (
            value instanceof StringValue ||
            value instanceof BooleanValue ||
            value instanceof NumberValue ||
            value instanceof NodeSetValue ||
            value instanceof MapValue ||
            value instanceof ArrayValue ||
            value instanceof FunctionValue ||
            value instanceof AtomicValue
        ) {
            this.variables[name] = value;
            return;
        }

        if ('true' === value) {
            this.variables[name] = new BooleanValue(true);
        } else if ('false' === value) {
            this.variables[name] = new BooleanValue(false);
        } else if (TOK_NUMBER.re.test(String(value))) {
            this.variables[name] = new NumberValue(value);
        } else {
            // DGF What if it's null?
            this.variables[name] = new StringValue(value);
        }
    }

    getVariable(name: string): NodeValue | null {
        if (typeof this.variables[name] != 'undefined') {
            return this.variables[name];
        }

        if (this.variableParent) {
            return this.variableParent.getVariable(name);
        }

        return null;
    }

    /**
     * Gets a regex group from xsl:analyze-string context.
     * Searches up the parent chain for regexGroups.
     * @param index Group index (0 = full match, 1+ = captured groups)
     * @returns The group value or empty string if not found
     */
    getRegexGroup(index: number): string {
        if (this.regexGroups && index >= 0 && index < this.regexGroups.length) {
            return this.regexGroups[index] ?? '';
        }

        if (this.parent) {
            return this.parent.getRegexGroup(index);
        }

        return '';
    }

    setNode(position: number) {
        this.position = position;
    }

    contextSize() {
        return this.nodeList.length;
    }

    isCaseInsensitive() {
        return this.caseInsensitive;
    }

    setCaseInsensitive(caseInsensitive: boolean): boolean {
        return (this.caseInsensitive = caseInsensitive);
    }

    isIgnoreAttributesWithoutValue(): boolean {
        return this.ignoreAttributesWithoutValue;
    }

    setIgnoreAttributesWithoutValue(ignore: boolean): boolean {
        return (this.ignoreAttributesWithoutValue = ignore);
    }

    isReturnOnFirstMatch(): boolean {
        return this.returnOnFirstMatch;
    }

    setReturnOnFirstMatch(returnOnFirstMatch: boolean): boolean {
        return (this.returnOnFirstMatch = returnOnFirstMatch);
    }

    isIgnoreNonElementNodesForNTA(): boolean {
        return this.ignoreNonElementNodesForNTA;
    }

    setIgnoreNonElementNodesForNTA(ignoreNonElementNodesForNTA: boolean): boolean {
        return (this.ignoreNonElementNodesForNTA = ignoreNonElementNodesForNTA);
    }
}
