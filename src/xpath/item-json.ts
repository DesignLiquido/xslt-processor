import { XNode, xmlTransformedText, xmlValue } from '../dom';
import { DOM_ELEMENT_NODE } from '../constants';
import { XPathDynamicError } from './lib/src/errors';
import { atomicToString } from './item-node';

/** The keys of a map, without the properties that mark it as a map. */
export function getMapKeys(map: any): string[] {
    return Object.keys(map).filter((key) => !key.startsWith('__'));
}

function serializeElement(element: XNode): string {
    const xml = xmlTransformedText(element, { cData: true, escape: true, selfClosingTags: true, outputMethod: 'xml' });
    // The serializer marks the nodes that it wrote, and skips them the next time
    const unmark = (node: XNode) => {
        node.visited = false;
        node.childNodes.forEach(unmark);
    };
    unmark(element);
    return xml;
}

/**
 * Converts an item of an XPath 3.1 sequence, or the sequence, to a value for `JSON.stringify`.
 * Maps give objects, XPath arrays give arrays, and an empty sequence gives `null`. An element
 * gives a string with its XML, and other nodes their values.
 * @param value The item or the sequence.
 * @param isStrict Whether to throw an error for what JSON can't have, as the JSON output method
 *                 does: a sequence with more than one item, or a number such as `NaN`.
 *                 Otherwise they give an array and `null`.
 */
export function toJsonValue(value: any, isStrict = false): any {
    if (value === null || value === undefined) {
        return null;
    }
    if (Array.isArray(value)) {
        if (value.length > 1) {
            if (isStrict) {
                throw new XPathDynamicError('SERE0023', 'A sequence with more than one item cannot be written as JSON. Use an array.');
            }
            return value.map((item) => toJsonValue(item));
        }
        return toJsonValue(value[0], isStrict);
    }
    if (typeof value === 'number') {
        if (isStrict && !isFinite(value)) {
            throw new XPathDynamicError('SERE0020', `The number ${atomicToString(value)} cannot be written as JSON.`);
        }
        return value;
    }
    if (typeof value !== 'object') {
        return typeof value === 'boolean' ? value : String(value);
    }
    if (value.__isMap) {
        const result: Record<string, any> = Object.create(null);
        for (const key of getMapKeys(value)) {
            result[key] = toJsonValue(value[key], isStrict);
        }
        return result;
    }
    if (value.__isArray) {
        return (value.members ?? []).map((member: any) => toJsonValue(member, isStrict));
    }
    if (value instanceof XNode) {
        return value.nodeType === DOM_ELEMENT_NODE ? serializeElement(value) : xmlValue(value);
    }
    if (value.__isFunctionItem && isStrict) {
        throw new XPathDynamicError('SERE0021', 'A function cannot be written as JSON.');
    }
    return atomicToString(value);
}
