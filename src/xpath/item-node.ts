import { DOM_TEXT_NODE } from '../constants';
import { XNode } from '../dom';

/**
 * Stands for an item of an XPath 2.0+ sequence that is not a node, such as a number or a
 * map, in the node lists of this library. Outside XPath expressions it works as a text node
 * with the string of the item. Expressions get the item itself.
 */
export class ItemNode extends XNode {
    readonly item: any;

    /**
     * @param item The item, as the XPath library gives it.
     * @param text The string of the item.
     */
    constructor(item: any, text: string) {
        super(DOM_TEXT_NODE, '#text', text, null);
        this.item = item;
    }
}

/**
 * Converts an atomic value to a string, in its canonical lexical form (XPath 2.0).
 * @param value The atomic value.
 * @returns The string.
 */
export function atomicToString(value: any): string {
    if (value === Infinity) {
        return 'INF';
    }
    if (value === -Infinity) {
        return '-INF';
    }
    return value === null || value === undefined ? '' : String(value);
}

/**
 * Gives the item that XPath expressions see for an entry of a node list.
 * @param node The entry.
 * @returns The original item of an `ItemNode`, or the node itself.
 */
export function unwrapItem(node: XNode): any {
    return node instanceof ItemNode ? node.item : node;
}
