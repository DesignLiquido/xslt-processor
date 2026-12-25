// Based on <http://www.w3.org/TR/2000/REC-DOM-Level-2-Core-20001113/core.html#ID-1950641247>
export const DOM_ELEMENT_NODE = 1;
export const DOM_ATTRIBUTE_NODE = 2;
export const DOM_TEXT_NODE = 3;
export const DOM_CDATA_SECTION_NODE = 4;
export const DOM_ENTITY_REFERENCE_NODE = 5;
export const DOM_ENTITY_NODE = 6;
export const DOM_PROCESSING_INSTRUCTION_NODE = 7;
export const DOM_COMMENT_NODE = 8;
export const DOM_DOCUMENT_NODE = 9;
export const DOM_DOCUMENT_TYPE_NODE = 10;
export const DOM_DOCUMENT_FRAGMENT_NODE = 11;
// From DOM Level 3 XPath: the W3C DOM has no namespace nodes.
export const DOM_NAMESPACE_NODE = 13;
export const DOM_NOTATION_NODE = 12;

// HTML void elements (https://html.spec.whatwg.org/multipage/syntax.html#void-elements):
// they have no end tag and no content. The HTML parser keeps the content after
// them in their parent, and the `html` output method writes them without an end tag.
export const HTML_VOID_ELEMENTS = [
    'area',
    'base',
    'basefont',
    'br',
    'col',
    'embed',
    'frame',
    'hr',
    'img',
    'input',
    'isindex',
    'link',
    'meta',
    'param',
    'source',
    'track',
    'wbr'
];
