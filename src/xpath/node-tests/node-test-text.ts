import { DOM_CDATA_SECTION_NODE, DOM_TEXT_NODE } from "../../constants";
import { ExprContext } from "../expr-context";
import { BooleanValue } from "../values/boolean-value";
import { NodeTest } from "./node-test";

export class NodeTestText implements NodeTest {
    evaluate(ctx: ExprContext) {
        return new BooleanValue([DOM_TEXT_NODE, DOM_CDATA_SECTION_NODE].includes(ctx.nodeList[ctx.position].nodeType));
    }
}
