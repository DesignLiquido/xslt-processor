import { XsltParameter } from "./xslt-parameter"
import { XNode } from "../dom"

/**
 * According to https://www.w3schools.com/xml/ref_xsl_el_decimal-format.asp:
 *
 * @property {string} name: Optional. Specifies a name for this format.
 * @property {string} decimalSeparator: Optional. Specifies the decimal point character. Default is ".".
 * @property {string} groupingSeparator: Optional. Specifies the thousands separator character. Default is ",".
 * @property {string} infinity: Optional. Specifies the string used to represent infinity. Default is "Infinity".
 * @property {string} minusSign: Optional. Specifies the character to represent negative numbers. Default is "-".
 * @property {string} naN: Optional. Specifies the string used when the value is not a number". Default is "NaN".
 * @property {string} percent: Optional. Specifies the percentage sign character. Default is "%".
 * @property {string} perMille: Optional. Specifies the per thousand sign character. Default is "‰".
 * @property {string} zeroDigit: Optional. Specifies the digit zero character. Default is "0".
 * @property {string} digit: Optional. Specifies the character used to indicate a place where a digit is required. Default is #.
 * @property {string} patternSeparator: Optional. Specifies the character used to separate positive and negative subpatterns in a format pattern. Default is ";".
 */
export type XsltDecimalFormatSettings = {
   name?: string,
   decimalSeparator: string,
   groupingSeparator: string,
   infinity: string,
   minusSign: string,
   naN: string,
   percent: string,
   perMille: string,
   zeroDigit: string,
   digit: string,
   patternSeparator: string
}


export type XsltOptions = {
    cData: boolean,
    escape: boolean,
    selfClosingTags: boolean,
    outputMethod?: 'xml' | 'html' | 'text' | 'xhtml' | 'json' | 'adaptive',
    parameters?: XsltParameter[],
    fetchFunction?: (uri: string) => Promise<string>,
    /**
     * The location of the main stylesheet. The `href` of its `xsl:import` and `xsl:include`
     * is resolved against it. Without it, they are given to `fetchFunction` as they are written.
     */
    stylesheetUri?: string,
    /**
     * Loader used by the XPath functions `document()` (XSLT 1.0 Section 12.1), `doc()` and
     * `doc-available()` to resolve external document URIs. Takes the URI given to them
     * and returns the parsed document as an `XNode`, or `null`/`undefined` if it
     * can't be loaded. Must be synchronous, since XPath expressions are evaluated
     * synchronously. It is called once for each URI in a transformation.
     */
    documentLoader?: (uri: string) => XNode | null,
    /**
     * Loader used by the `collection()` XPath function. Takes the URI of the collection, or
     * `undefined` for the default one, and returns its nodes, which are usually documents,
     * or `null`/`undefined` if there is no such collection. Must be synchronous. It is
     * called once for each URI in a transformation.
     */
    collectionLoader?: (uri?: string) => XNode[] | null,
    /**
     * Loader used by the XPath functions `unparsed-text()` and `unparsed-text-available()`.
     * Takes the URI of a text, resolved against the location of the stylesheet if it is
     * known, and the encoding given to the function, if any. Returns the text, or
     * `null`/`undefined` if it can't be loaded. Must be synchronous. It is called once for
     * each URI and encoding in a transformation.
     */
    textLoader?: (uri: string, encoding?: string) => string | null,
    /**
     * When `true`, whitespace-only text nodes are left out of the serialized output
     * unless they come from `xsl:text`. This was the default behaviour before
     * version 6. By default (`false`), they are written, as the XSLT standard requires;
     * use `xsl:strip-space` to remove whitespace from the source document instead.
     */
    stripWhitespaceOutput?: boolean
}
