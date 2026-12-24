import { XNode } from "../../dom";
import type { XPathAtomicObject, XPathTime } from "../lib/src/types";
import { NodeValue } from "./node-value";

/** The value of an atomic type that is an object: a date, time, duration, `xs:QName`, etc. */
export class AtomicValue implements NodeValue {
    value: Date | XPathTime | XPathAtomicObject;
    type: string;

    constructor(value: Date | XPathTime | XPathAtomicObject) {
        this.value = value;
        this.type = 'atomic';
    }

    stringValue(): string {
        return String(this.value);
    }

    booleanValue(): boolean {
        return true;
    }

    numberValue(): number {
        return NaN;
    }

    nodeSetValue(): XNode[] {
        return [];
    }
}
