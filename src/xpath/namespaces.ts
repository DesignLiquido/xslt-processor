import { DOM_ATTRIBUTE_NODE, DOM_ELEMENT_NODE } from '../constants';
import { XNode } from '../dom/xnode';
import { ExprContext } from './expr-context';
import { extractLocalName, matchesNameTest } from './lib/src/expressions/node-utils';

const XSLT_NAMESPACE = 'http://www.w3.org/1999/XSL/Transform';

/** The namespaces that the expressions of the current instruction can use, by prefix. */
export function getNamespacesInScope(context: ExprContext): { [prefix: string]: string } {
    return { ...context.knownNamespaces, ...getDeclaredNamespaces(context.instruction, context) };
}

/** The namespaces declared in an element of the stylesheet and around it, by prefix. */
function getDeclaredNamespaces(element: XNode | null, context: ExprContext): { [prefix: string]: string } {
    if (element?.nodeType !== DOM_ELEMENT_NODE) {
        return {};
    }

    let namespaces = context.declaredNamespaces.get(element);
    if (!namespaces) {
        namespaces = getDeclaredNamespaces(element.parentNode, context);
        const declarations = element.childNodes.filter(
            (node) => node.nodeType === DOM_ATTRIBUTE_NODE && node.nodeName.startsWith('xmlns:')
        );
        if (declarations.length > 0) {
            namespaces = { ...namespaces };
            for (const declaration of declarations) {
                namespaces[declaration.nodeName.slice('xmlns:'.length)] = declaration.nodeValue;
            }
        }
        context.declaredNamespaces.set(element, namespaces);
    }
    return namespaces;
}

/**
 * The namespace of the element names without a prefix in expressions and patterns: the
 * closest `xpath-default-namespace` attribute (XSLT 2.0 section 5.2), or none. On elements
 * that are not in the XSLT namespace, it is `xsl:xpath-default-namespace`.
 * @param element An element of the stylesheet.
 */
export function getDefaultElementNamespace(element: XNode | null | undefined, context: ExprContext): string {
    if (element?.nodeType !== DOM_ELEMENT_NODE) {
        return '';
    }

    let namespace = context.defaultElementNamespaces.get(element);
    if (namespace === undefined) {
        const attributeNamespace = element.namespaceUri === XSLT_NAMESPACE ? '' : XSLT_NAMESPACE;
        const attribute = element.childNodes.find(
            (node) => node.nodeType === DOM_ATTRIBUTE_NODE &&
                extractLocalName(node.nodeName) === 'xpath-default-namespace' &&
                (node.namespaceUri || '') === attributeNamespace
        );
        namespace = attribute
            ? String(attribute.nodeValue ?? '').trim()
            : getDefaultElementNamespace(element.parentNode, context);
        context.defaultElementNamespaces.set(element, namespace);
    }
    return namespace;
}

/**
 * Whether a node matches a pattern that only has a name, such as `e`, `p:e`, `p:*` or `@a`,
 * by the namespaces of the current instruction.
 * @returns The result, or undefined if the pattern is of another kind.
 */
export function matchesNamePattern(node: XNode, pattern: string, context: ExprContext): boolean | undefined {
    const match = /^(@?)((?:[^\s:@*/()[\]|.$'"]+:)?(?:[^\s:@*/()[\]|$'"]+|\*))$/.exec(pattern);
    if (!match) {
        return undefined;
    }

    const [, at, name] = match;
    if (node.nodeType !== (at ? DOM_ATTRIBUTE_NODE : DOM_ELEMENT_NODE)) {
        return false;
    }

    // The names are compared first: most patterns are for other nodes
    const localName = extractLocalName(name);
    if (name === '*' || (localName !== '*' && (node.localName || extractLocalName(node.nodeName)) !== localName)) {
        return name === '*';
    }
    return matchesNameTest(node, name, {
        namespaces: getNamespacesInScope(context),
        defaultElementNamespace: getDefaultElementNamespace(context.instruction, context)
    });
}
