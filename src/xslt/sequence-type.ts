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
import { XNode, xmlValue } from '../dom';
import { ExprContext } from '../xpath';
import { atomicToString } from '../xpath/item-node';
import { XPathDynamicError } from '../xpath/lib/src/errors';
import { getNamespacesInScope, matchesNamePattern } from '../xpath/namespaces';

const SCHEMA_NAMESPACE = 'http://www.w3.org/2001/XMLSchema';

/** The types whose values are strings here. */
const STRING_TYPES = [
    'string', 'normalizedString', 'token', 'language', 'Name', 'NCName', 'NMTOKEN', 'ID', 'IDREF', 'ENTITY', 'anyURI'
];

const DECIMAL_TYPES = ['double', 'float', 'decimal', 'numeric'];

const INTEGER_TYPES = [
    'integer', 'nonPositiveInteger', 'negativeInteger', 'long', 'int', 'short', 'byte', 'nonNegativeInteger',
    'unsignedLong', 'unsignedInt', 'unsignedShort', 'unsignedByte', 'positiveInteger'
];

const NODE_TYPES: { [test: string]: number[] } = {
    element: [DOM_ELEMENT_NODE],
    attribute: [DOM_ATTRIBUTE_NODE],
    text: [DOM_TEXT_NODE, DOM_CDATA_SECTION_NODE],
    comment: [DOM_COMMENT_NODE],
    'processing-instruction': [DOM_PROCESSING_INSTRUCTION_NODE],
    'namespace-node': [DOM_NAMESPACE_NODE],
    'document-node': [DOM_DOCUMENT_NODE, DOM_DOCUMENT_FRAGMENT_NODE]
};

/** What the conversion of a value to the type of an `as` attribute needs. */
export interface TypeConversion {
    /** Creates the context with the namespaces of the element that has the attribute. */
    createContext: () => ExprContext;
    /** Converts a value to an atomic type, such as `xs:date`, as `cast as` does. */
    cast: (value: any, type: string, context: ExprContext) => any;
    /** Creates the error for a value that isn't of the type. */
    createError: (reason: string) => Error;
}

/**
 * Converts a value to the sequence type of an `as` attribute, such as `xs:integer?`
 * (XSLT 2.0 section 5.4.3, XPath 2.0 section 2.5.3).
 *
 * If the type is atomic, nodes and arrays are atomized, and the values are converted. This
 * accepts more than the standard, because strings from nodes, which must be converted, can't be
 * told apart from others. Other types are only checked.
 * @param items The items of the value.
 * @param type The sequence type.
 * @param conversion How to convert and report errors.
 * @returns The converted items.
 */
export function convertToSequenceType(items: any[], type: string, conversion: TypeConversion): any[] {
    const [, itemType, occurrence] = /^\s*([\s\S]*?)\s*([?*+]?)\s*$/.exec(type);
    const isEmptyType = /^empty-sequence\(\s*\)$/.test(itemType);

    const converted = /^(?:[\w-]+:)?[\w-]+$/.test(itemType)
        ? convertToAtomicType(items, itemType, conversion)
        : checkItemType(items, isEmptyType ? 'item()' : itemType, conversion);

    const { length } = converted;
    if (isEmptyType ? length > 0 : length === 0 && (occurrence === '' || occurrence === '+')) {
        throw conversion.createError(isEmptyType ? 'it must be empty' : 'it is empty');
    }
    if (length > 1 && (occurrence === '' || occurrence === '?')) {
        throw conversion.createError(`it has ${length} items`);
    }
    return converted;
}

function convertToAtomicType(items: any[], type: string, conversion: TypeConversion): any[] {
    if (items.length === 0) {
        return items;
    }

    let context: ExprContext | undefined;
    const getContext = () => {
        context = context ?? conversion.createContext();
        return context;
    };

    const [, prefix, name] = /^(?:([\w-]+):)?([\w-]+)$/.exec(type);
    if (prefix && prefix !== 'xs' && getNamespacesInScope(getContext())[prefix] !== SCHEMA_NAMESPACE) {
        throw new XPathDynamicError('XPST0051', `"${type}" is not a known type.`);
    }

    return atomize(items, conversion).map((value) => {
        if (name === 'anyAtomicType' || name === 'untypedAtomic') {
            return value;
        }
        if (STRING_TYPES.includes(name)) {
            return typeof value === 'string' ? value : atomicToString(value);
        }

        const isInteger = INTEGER_TYPES.includes(name);
        if (typeof value === 'number') {
            if (DECIMAL_TYPES.includes(name) || (name === 'integer' && Number.isInteger(value))) {
                return value;
            }
            if (isInteger && !Number.isInteger(value)) {
                throw conversion.createError(`${atomicToString(value)} is not an integer`);
            }
        }
        if (name === 'boolean' && typeof value === 'boolean') {
            return value;
        }
        try {
            return conversion.cast(value, `xs:${name === 'numeric' ? 'double' : name}`, getContext());
        } catch (error) {
            if (/Unknown atomic type/.test(error?.message)) {
                throw new XPathDynamicError('XPST0051', `"${type}" is not a known type.`);
            }
            throw conversion.createError(`"${atomicToString(value)}" cannot be converted`);
        }
    });
}

/** Gives the atomic values of a sequence: strings for nodes, and the values in arrays. */
function atomize(items: any[], conversion: TypeConversion): any[] {
    const values: any[] = [];
    for (const item of items) {
        if (item instanceof XNode) {
            values.push(xmlValue(item));
        } else if (Array.isArray(item) || item?.__isArray) {
            for (const value of atomize(Array.isArray(item) ? item : item.members, conversion)) {
                values.push(value);
            }
        } else if (item?.__isMap || item?.__isFunctionItem) {
            throw conversion.createError(`it has a ${item.__isMap ? 'map' : 'function'}`);
        } else {
            values.push(item);
        }
    }
    return values;
}

function checkItemType(items: any[], type: string, conversion: TypeConversion): any[] {
    const [, test, argument] = /^([\w-]+)\s*\(\s*([\s\S]*?)\s*\)(?:\s+as\s[\s\S]+)?$/.exec(type) ?? [];
    const isKnown = test in NODE_TYPES || /^(item|node|map|array|function|schema-(element|attribute))$/.test(test);
    if (!isKnown) {
        throw new XPathDynamicError('XPST0051', `"${type}" is not a known type.`);
    }

    let context: ExprContext | undefined;
    for (const item of test === 'item' ? [] : items) {
        if (argument) {
            context = context ?? conversion.createContext();
        }
        if (!matchesItemType(item, test, argument, context)) {
            throw conversion.createError(`it has ${describeItem(item)}`);
        }
    }
    return items;
}

function matchesItemType(item: any, test: string, argument: string, context?: ExprContext): boolean {
    if (!(item instanceof XNode)) {
        // The types of keys, members and arguments are not checked
        return test === 'function'
            ? !!(item?.__isFunctionItem || item?.__isMap || item?.__isArray)
            : (test === 'map' && !!item?.__isMap) || (test === 'array' && !!item?.__isArray);
    }
    if (test === 'node') {
        return true;
    }

    // Schemas are not supported, so only the kind of the node is checked
    const kind = test.replace(/^schema-/, '');
    if (!NODE_TYPES[kind]?.includes(item.nodeType)) {
        return false;
    }
    if (!argument || kind !== test) {
        return true;
    }
    if (test === 'processing-instruction') {
        return item.nodeName === argument.replace(/^(['"])(.*)\1$/, '$2');
    }
    if (test === 'document-node') {
        const [, elementTest, name] = /^([\w-]+)\s*\(\s*([\s\S]*?)\s*\)$/.exec(argument) ?? [];
        const elements = item.childNodes.filter((node) => node.nodeType === DOM_ELEMENT_NODE);
        return elements.length === 1 && matchesItemType(elements[0], elementTest, name, context);
    }

    // The type annotation, as in `element(e, xs:integer)`, needs a schema
    const name = argument.split(',')[0].trim();
    return matchesNamePattern(withNamespace(item, context), `${test === 'attribute' ? '@' : ''}${name}`, context) === true;
}

/**
 * Gives an element with its namespace. The ones that the stylesheet creates only have the
 * declaration, or a prefix of the stylesheet.
 */
function withNamespace(node: XNode, context: ExprContext): XNode {
    if (node.namespaceUri || node.nodeType !== DOM_ELEMENT_NODE) {
        return node;
    }
    const declaration = node.getNamespaceNodes().find(({ nodeName }) => nodeName === (node.prefix ?? ''));
    const namespaceUri = declaration?.nodeValue ?? (node.prefix && getNamespacesInScope(context)[node.prefix]);
    return namespaceUri ? Object.create(node, { namespaceUri: { value: namespaceUri } }) : node;
}

function describeItem(item: any): string {
    if (item instanceof XNode) {
        const isDocument = item.nodeType === DOM_DOCUMENT_NODE || item.nodeType === DOM_DOCUMENT_FRAGMENT_NODE;
        return isDocument ? 'a document' : `the node "${item.nodeName}"`;
    }
    if (item?.__isMap || item?.__isArray || item?.__isFunctionItem) {
        return item.__isMap ? 'a map' : item.__isArray ? 'an array' : 'a function';
    }
    return `the value "${atomicToString(item)}"`;
}
