import { XNode } from "../../dom";
import type { XPathTime } from "../lib/src/types";
import { NodeValue } from "./node-value";

/** The value of an `xs:date`, `xs:dateTime` or `xs:time`. */
export class DateValue implements NodeValue {
    value: Date | XPathTime;
    type: string;

    constructor(value: Date | XPathTime) {
        this.value = value;
        this.type = 'date';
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
