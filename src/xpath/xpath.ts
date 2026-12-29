// Copyright 2023-2026 Design Liquido
// XPath adapter that uses the new lexer/parser implementation
// while maintaining backward compatibility with the existing XSLT API.

import { ItemNode } from './item-node';
import { XNode } from '../dom';
import { XPathLexer } from './lib/src/lexer';
import { createXPathParser } from './lib/src/parser';
import { XPathExpression, XPathLocationPath, XPathUnionExpression } from './lib/src/expressions';
import { ExprContext } from './expr-context';
import { NodeValue } from './values/node-value';
import { NodeSetValue } from './values/node-set-value';
import { NumberValue } from './values/number-value';
import { XPathVersion } from './lib/src/xpath-version';
import { NodeConverter } from './expressions/node-converter';
import { Expression } from './expressions/expression';
import { LocationExpr } from './expressions/location-expr';
import { UnionExpr } from './expressions/union-expr';

/**
 * A sort key, as defined by an `xsl:sort` element.
 */
export interface SortKeyDefinition {
    expr: Expression;
    /**
     * `number` or `text`. Any other value stands for the type of the keys: they are compared
     * as numbers if all of them are numbers, and as text otherwise (XSLT 2.0).
     */
    type: string;
    /** `descending`, or `ascending` for any other value. */
    order: string;
    lang?: string | null;
    /** `upper-first` or `lower-first`. */
    caseOrder?: string | null;
}

/**
 * XPath class that uses the new lexer/parser implementation
 * while maintaining API compatibility with the old implementation.
 */
export class XPath {
    private lexers: Map<string, XPathLexer> = new Map();
    private parsers: Map<string, any> = new Map();
    private nodeConverter: NodeConverter;
    private parseCache: Map<string, Expression> = new Map();
    private fallbackParseCache: Map<string, Expression> = new Map();

    constructor() {
        this.nodeConverter = new NodeConverter();
    }

    private getLexer(version: XPathVersion): XPathLexer {
        const v = version || '1.0';
        if (!this.lexers.has(v)) {
            this.lexers.set(v, new XPathLexer({ version: v as any }));
        }
        return this.lexers.get(v)!;
    }

    private getParser(version: XPathVersion): any {
        const v = version || '1.0';
        if (!this.parsers.has(v)) {
            this.parsers.set(v, createXPathParser(v as any, { enableNamespaceAxis: true }));
        }
        return this.parsers.get(v)!;
    }

    /**
     * Parse an XPath expression and return an Expression object.
     * @param expression The XPath expression string.
     * @param axis Optional axis override for relative paths.
     * @param version Optional XPath version (defaults to 1.0).
     */
    xPathParse(expression: string, axis?: string, version: XPathVersion = '1.0'): Expression {
        const cacheKey = `${expression}:${axis || ''}:${version}`;

        if (this.parseCache.has(cacheKey)) {
            return this.parseCache.get(cacheKey)!;
        }

        const lexer = this.getLexer(version);
        const parser = this.getParser(version);

        const tokens = lexer.scan(expression);
        const xpathExpr = parser.parse(tokens);

        const wrappedExpr = this.wrapExpression(xpathExpr, axis);
        this.parseCache.set(cacheKey, wrappedExpr);

        return wrappedExpr;
    }

    /**
     * Parse an XPath expression as XPath 1.0, or as a later version if it isn't valid 1.0.
     * Used for match patterns and sort keys, where names reserved by later versions,
     * such as `map`, are accepted as element names.
     * @param expression The XPath expression string.
     * @param axis Optional axis override for relative paths.
     * @param version The version to use if the expression isn't valid XPath 1.0.
     */
    xPathParseWithFallback(expression: string, axis?: string, version: XPathVersion = '3.1'): Expression {
        const cacheKey = `${expression}:${axis || ''}:${version}`;
        if (this.fallbackParseCache.has(cacheKey)) {
            return this.fallbackParseCache.get(cacheKey)!;
        }

        let parsed: Expression;
        try {
            parsed = this.xPathParse(expression, axis);
        } catch {
            parsed = this.xPathParse(expression, axis, version);
        }
        this.fallbackParseCache.set(cacheKey, parsed);
        return parsed;
    }

    /**
     * Parse and evaluate an XPath expression.
     * @param select The XPath expression string.
     * @param context The expression context.
     */
    xPathEval(select: string, context: ExprContext): NodeValue {
        const version = (context.xsltVersion as XPathVersion) || '1.0';
        // For XSLT 3.0, use XPath 3.1 to get Maps and Arrays support which are often expected
        const effectiveVersion = version === '3.0' ? '3.1' : version;

        const expression = this.xPathParse(select, undefined, effectiveVersion);
        return expression.evaluate(context);
    }

    /**
     * Parse and evaluate an XPath expression, returning its result as a
     * sequence of items (see `Expression.evaluateSequence`).
     * @param select The XPath expression string.
     * @param context The expression context.
     */
    xPathEvalSequence(select: string, context: ExprContext): any[] {
        const version = (context.xsltVersion as XPathVersion) || '1.0';
        const effectiveVersion = version === '3.0' ? '3.1' : version;

        const expression = this.xPathParse(select, undefined, effectiveVersion);
        return expression.evaluateSequence(context);
    }

    /**
     * Parse and evaluate an XPath expression, returning the items to process one by one.
     * Since XPath 2.0, an item that isn't a node is an item too, and gives an `ItemNode`.
     * @param select The XPath expression string.
     * @param context The expression context.
     */
    xPathEvalItems(select: string, context: ExprContext): XNode[] {
        const value = this.xPathEval(select, context);
        const isXPath10 = !context.xsltVersion || context.xsltVersion === '1.0';
        if (value instanceof NodeSetValue || isXPath10) {
            return value.nodeSetValue();
        }
        return [this.nodeConverter.createItemNode((value as any).value)];
    }

    /**
     * Creates the entry of a node list for an item that is not a node, such as a map.
     * @param item The item.
     */
    createItemNode(item: any): ItemNode {
        return this.nodeConverter.createItemNode(item);
    }

    /**
     * Converts a result of the XPath library, or a sequence of them, to a `NodeValue`.
     * @param result The result.
     */
    toNodeValue(result: any): NodeValue {
        return this.nodeConverter.wrapResult(result);
    }

    /**
     * Sort nodes in context according to sort specifications.
     * @param context The expression context with nodes to sort.
     * @param sort Array of sort specifications.
     * @param createKeyContext Creates the context to evaluate the keys of the node at an index.
     * @returns The previous indexes of the nodes, in their new order.
     */
    xPathSort(
        context: ExprContext,
        sort: SortKeyDefinition[],
        createKeyContext: (index: number) => ExprContext = (index) => context.clone(context.nodeList, index)
    ): number[] {
        if (sort.length === 0) {
            return context.nodeList.map((_node, index) => index);
        }

        const sortList: { node: XNode; index: number; keys: any[] }[] = [];

        for (let i = 0; i < context.contextSize(); ++i) {
            const node = context.nodeList[i];
            const keyContext = createKeyContext(i);
            const keys = sort.map((definition) => {
                const value = definition.expr.evaluate(keyContext);
                const isNumber = definition.type === 'number' ||
                    (definition.type !== 'text' && value instanceof NumberValue);
                return isNumber ? value.numberValue() : value.stringValue();
            });
            sortList.push({ node, index: i, keys });
        }

        const comparators = sort.map((definition, i) => {
            const isNumeric = sortList.every(({ keys }) => typeof keys[i] === 'number');
            if (!isNumeric) {
                sortList.forEach((entry) => {
                    entry.keys[i] = String(entry.keys[i]);
                });
            }
            return this.createSortComparator(definition, isNumeric);
        });

        sortList.sort((a, b) => {
            for (let i = 0; i < comparators.length; ++i) {
                const result = comparators[i](a.keys[i], b.keys[i]);
                if (result !== 0) {
                    return result;
                }
            }
            // Nodes with equal keys stay in their original order.
            return a.index - b.index;
        });

        const nodes: XNode[] = [];
        for (let i = 0; i < sortList.length; ++i) {
            const node = sortList[i].node;
            node.siblingPosition = i;
            nodes.push(node);
        }

        context.nodeList = nodes;
        context.setNode(0);
        return sortList.map(({ index }) => index);
    }

    /**
     * Creates the function that compares two values of a sort key.
     *
     * Text is compared by the rules of a language only if `lang` or `case-order` asks for it.
     * Otherwise it is compared by code units, so that the order doesn't depend on the system.
     */
    private createSortComparator(definition: SortKeyDefinition, isNumeric: boolean): (a: any, b: any) => number {
        const direction = definition.order === 'descending' ? -1 : 1;

        if (isNumeric) {
            return (a: number, b: number) => {
                // NaN comes before all other numbers (XSLT 1.0 section 10).
                if (isNaN(a) || isNaN(b)) {
                    return (Number(isNaN(b)) - Number(isNaN(a))) * direction;
                }
                return a === b ? 0 : (a < b ? -1 : 1) * direction;
            };
        }

        if (definition.lang || definition.caseOrder) {
            const collator = this.createCollator(definition.lang, definition.caseOrder);
            return (a: string, b: string) => collator.compare(a, b) * direction;
        }

        return (a: string, b: string) => (a === b ? 0 : (a < b ? -1 : 1) * direction);
    }

    private createCollator(lang?: string | null, caseOrder?: string | null): Intl.Collator {
        const options: Intl.CollatorOptions = {};
        if (caseOrder === 'upper-first') {
            options.caseFirst = 'upper';
        } else if (caseOrder === 'lower-first') {
            options.caseFirst = 'lower';
        }

        // English is the default because the language of the system would make the order depend on it.
        const defaultLanguage = 'en';
        try {
            return new Intl.Collator([lang || defaultLanguage, defaultLanguage], options);
        } catch {
            // `lang` is not a valid language tag.
            return new Intl.Collator(defaultLanguage, options);
        }
    }

    /**
     * Wrap a new XPath expression in the backward-compatible Expression class.
     */
    private wrapExpression(xpathExpr: XPathExpression, axis?: string): Expression {
        if (xpathExpr instanceof XPathLocationPath) {
            // Apply axis override if specified
            if (axis && xpathExpr.steps.length > 0 && !xpathExpr.absolute) {
                xpathExpr.steps[0].axis = axis as any;
            }
            return new LocationExpr(xpathExpr, this.nodeConverter);
        }

        if (xpathExpr instanceof XPathUnionExpression) {
            const expr1 = this.wrapExpression(xpathExpr.left, axis);
            const expr2 = this.wrapExpression(xpathExpr.right, axis);
            return new UnionExpr(xpathExpr, this.nodeConverter, expr1, expr2);
        }

        return new Expression(xpathExpr, this.nodeConverter);
    }

    /**
     * Clear parse cache (useful for testing or memory management).
     */
    clearCache() {
        this.parseCache.clear();
        this.nodeConverter.clearCache();
    }
}

// Re-export expression classes for backward compatibility
export { Expression, LocationExpr, UnionExpr };
