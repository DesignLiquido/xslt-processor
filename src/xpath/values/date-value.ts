import { XNode } from "../../dom";
import { NodeValue } from "./node-value";

/** The value of an `xs:date` or `xs:dateTime`. */
export class DateValue implements NodeValue {
    value: Date;
    type: string;

    constructor(value: Date) {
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
