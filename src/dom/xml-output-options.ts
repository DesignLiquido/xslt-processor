export type XmlOutputOptions = {
    cData: boolean;
    escape: boolean;
    selfClosingTags: boolean;
    outputMethod: 'xml' | 'html' | 'text' | 'name' | 'xhtml';
    outputVersion?: string;
    itemSeparator?: string;
    /**
     * Whether to pretty-print the output, corresponding to `xsl:output`'s
     * `indent` attribute. Only elements whose children are exclusively
     * elements, comments and/or processing instructions (i.e. no significant
     * text content) are indented, to avoid corrupting mixed content.
     */
    indent?: boolean;
    /**
     * Whether to leave whitespace-only text nodes out of the output, unless they
     * come from `xsl:text`. Off by default; see `XsltOptions.stripWhitespaceOutput`.
     */
    stripWhitespaceOutput?: boolean;
    /**
     * `false` writes the XML declaration, in the `xml` and `xhtml` output methods. It is not
     * written by default, unlike what the XSLT standard says, unless `standalone` is set.
     */
    omitXmlDeclaration?: boolean;
    standalone?: 'yes' | 'no';
    /**
     * The encoding to declare. The output is a string, so it is not encoded. Text and
     * attribute characters that the encoding doesn't have are written as references.
     */
    encoding?: string;
    /** The media type, for the `meta` element of the `html` output method. */
    mediaType?: string;
    /** `false` adds no `meta` element with the encoding in the `html` output method. */
    includeContentType?: boolean;
    doctypePublic?: string;
    doctypeSystem?: string;
    /** The elements whose text is written in CDATA sections, except in the `html` output method. */
    cdataSectionElements?: { namespaceUri: string; localName: string }[];
    /**
     * The strings that replace characters of text and attributes, from `xsl:character-map`.
     * They are written as they are, without escaping.
     */
    characterMap?: Map<string, string>;
}
