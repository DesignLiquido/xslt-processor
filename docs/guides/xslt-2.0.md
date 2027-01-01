# XSLT 2.0 Implementation Guide

This document provides comprehensive documentation for the XSLT 2.0 specification implementation in xslt-processor.

**Status**: ✅ Fully Implemented (excluding schema-aware features)  
**Reference**: [W3C XSLT 2.0 Specification](https://www.w3.org/TR/xslt20/)  
**XPath Reference**: [W3C XPath 2.0 Specification](https://www.w3.org/TR/xpath20/)  
**Prerequisites**: XSLT 1.0 Complete

---

## Overview

XSLT 2.0 (published 2007) is a major upgrade from XSLT 1.0, introducing:

- **Grouping** (`xsl:for-each-group`) - Powerful data grouping capabilities
- **Regular expressions** (`xsl:analyze-string`) - Full regex support in XSLT
- **Multiple output documents** (`xsl:result-document`) - Generate multiple files
- **Sequences** (`xsl:sequence`) - First-class sequence support
- **Temporary trees** - Variables can hold result trees directly
- **Schema awareness** - Optional XML Schema validation (Basic vs Schema-Aware)

### XPath 2.0 Integration

- Sequences (ordered collections replacing node-sets)
- New type system with atomic types
- 100+ new functions
- For expressions, if/then/else, quantified expressions
- Type casting and instance-of testing

---

## Current Implementation Status

### What's Implemented

| Category | Status | Details |
|----------|--------|---------|
| Version detection | ✅ Complete | Routes `version="2.0"` correctly |
| XPath 2.0 parser | ✅ Complete | For/if/quantified expressions work |
| String regex functions | ✅ Complete | `matches()`, `replace()`, `tokenize()` |
| Sequence functions | ✅ Complete | `empty()`, `exists()`, `head()`, `tail()`, etc. |
| String functions | ✅ Complete | `upper-case()`, `lower-case()`, `ends-with()` |
| Forwards-compatible mode | ✅ Complete | Graceful handling of version > 1.0 |
| Type constructors | ✅ Complete | All 32 xs:* type constructors |
| Date/time functions | ✅ Complete | Full date/time manipulation |
| QName functions | ✅ Complete | All 7 QName functions |
| URI functions | ✅ Complete | resolve-uri, encode-for-uri, etc. |

### Additional XSLT 2.0 Elements

| Category | Status | Description |
|----------|--------|-------------|
| `xsl:function` | ✅ Complete | User-defined functions callable from XPath |
| `xsl:result-document` | ✅ Complete | Multiple output document support |
| `xsl:perform-sort` | ✅ Complete | Standalone sequence sorting |
| `xsl:namespace` | ✅ Complete | Dynamic namespace node creation |
| `xsl:next-match` | ✅ Complete | Applies the next template that matches the same node |

---

## XSLT 2.0 Elements Reference

### xsl:sequence ✅

Construct a sequence from any items (nodes, atomic values, or mixed).

```xml
<xsl:sequence select="expression"/>
```

**Attributes**:

| Attribute | Required | Description |
|-----------|----------|-------------|
| `select` | No | XPath expression returning sequence |

**Example**:

```xml
<xsl:template name="get-numbers">
  <xsl:sequence select="1 to 10"/>
</xsl:template>
```

**Key Points**:
- Returns the result of evaluating `select` directly
- Does NOT create a document fragment (unlike `xsl:copy-of`)
- Essential for returning atomic values from templates
- Adjacent atomic values are separated by a space: `1 to 3` writes `1 2 3`

---

### xsl:analyze-string ✅

Process a string using regular expressions, with separate handling for matching and non-matching substrings.

```xml
<xsl:analyze-string select="string-expression" regex="pattern" flags="flags?">
  <xsl:matching-substring>
    <!-- Content for matches -->
  </xsl:matching-substring>
  <xsl:non-matching-substring>
    <!-- Content for non-matches -->
  </xsl:non-matching-substring>
</xsl:analyze-string>
```

**Attributes**:

| Attribute | Required | Description |
|-----------|----------|-------------|
| `select` | Yes | String to analyze |
| `regex` | Yes | Regular expression pattern (attribute value template) |
| `flags` | No | Regex flags: s, m, i, x, q (attribute value template) |

Since `regex` is an attribute value template, double the braces of the regular expression, as in `[0-9]{{2}}` and `\p{{Lu}}`. `[0-9]{2}` would be the same as `[0-9]2`.

**Context Functions**:
- `regex-group(n)` - Returns the nth captured group (0 = full match, 1+ = capture groups)

**Example**:

```xml
<xsl:analyze-string select="'hello123world456'" regex="[0-9]+">
  <xsl:matching-substring>
    <number><xsl:value-of select="."/></number>
  </xsl:matching-substring>
  <xsl:non-matching-substring>
    <text><xsl:value-of select="."/></text>
  </xsl:non-matching-substring>
</xsl:analyze-string>
<!-- Output: <text>hello</text><number>123</number><text>world</text><number>456</number> -->
```

---

### xsl:for-each-group ✅

Group items and process each group. The most powerful grouping mechanism in any XSLT version.

```xml
<xsl:for-each-group select="expression" group-by="key-expression">
  <!-- Process each group -->
</xsl:for-each-group>
```

**Grouping Methods** (mutually exclusive):

| Attribute | Description |
|-----------|-------------|
| `group-by` | Group by computed key value |
| `group-adjacent` | Group adjacent items with same key |
| `group-starting-with` | Start new group when pattern matches |
| `group-ending-with` | End group when pattern matches |

**Context Functions**:
- `current-group()` - Returns all items in current group
- `current-grouping-key()` - Returns the key of current group
- `position()` and `last()` - Return the position of the current group and the number of groups

**Sorting**: add `xsl:sort` to sort the groups. Its `select` can use the functions above, as in `<xsl:sort select="count(current-group())"/>`.

**Example: Group by Category**:

```xml
<xsl:for-each-group select="//product" group-by="@category">
  <category name="{current-grouping-key()}">
    <xsl:for-each select="current-group()">
      <product><xsl:value-of select="@name"/></product>
    </xsl:for-each>
  </category>
</xsl:for-each-group>
```

**Example: Group Adjacent**:

```xml
<!-- Group consecutive items with same type -->
<xsl:for-each-group select="item" group-adjacent="@type">
  <group type="{current-grouping-key()}">
    <xsl:copy-of select="current-group()"/>
  </group>
</xsl:for-each-group>
```

---

### The `as` attribute ✅

Declares the type of `xsl:variable`, `xsl:param`, `xsl:with-param`, and the result of `xsl:function` and `xsl:template`.

```xml
<xsl:variable name="total" as="xs:integer" select="@quantity"/>
<xsl:variable name="rows" as="element(row)*">
  <row>1</row>
  <row>2</row>
</xsl:variable>
<xsl:value-of select="$total + count($rows)"/>
```

- Nodes are converted to atomic types, such as `xs:integer` or `xs:date`. A value that can't be converted is an error
- `?`, `*` and `+` after the type allow another number of items than one
- With `as`, content gives a sequence of items. Without it, it gives a document: `$rows/row`
- A parameter without a default value is an empty sequence. If its type doesn't allow it, the parameter is required
- In `xsl:template`, a result of another type is the error `XTTE0505`: with `<xsl:template match="row" as="element(tr)">`, the template must give exactly one `tr`

---

### xsl:function ✅

Define reusable functions callable from XPath expressions.

```xml
<xsl:function name="my:double" as="xs:integer">
  <xsl:param name="n" as="xs:integer"/>
  <xsl:sequence select="$n * 2"/>
</xsl:function>

<!-- Usage in XPath -->
<xsl:value-of select="my:double(5)"/>
<!-- Output: 10 -->
```

**Attributes**:

| Attribute | Required | Description |
|-----------|----------|-------------|
| `name` | Yes | QName of function (must be in non-null namespace) |
| `as` | No | Return type (SequenceType) |
| `override` | No | Whether to override functions from other modules |

**Key Points**:
- Function name must be in a non-default namespace (e.g., `my:functionName`)
- Parameters are defined with `xsl:param` elements
- Functions with the same name and a different number of parameters are different functions
- The body can have any instruction, such as `xsl:variable`, `xsl:choose` or `xsl:for-each`. The result is everything that they give
- `xsl:sequence` gives the original nodes, so `f:find($x)/..` works. `xsl:copy-of` and literal elements give new nodes, without a parent
- With an atomic type in `as`, such as `xs:integer`, nodes are converted to it. Without `as`, text and `xsl:value-of` give text nodes, not strings
- Functions can call themselves a few hundred times. Templates have no such limit: use one for deeper recursion

---

### xsl:result-document ✅

Create additional output documents (multiple file output).

```xml
<xsl:result-document href="chapter{position()}.html" method="html">
  <html>
    <body><xsl:apply-templates/></body>
  </html>
</xsl:result-document>
```

**Attributes**:

| Attribute | Required | Description |
|-----------|----------|-------------|
| `href` | No | URI of the output document |
| `method` | No | Output method (xml, html, text) |
| `format` | No | Reference to xsl:output declaration |

**Key Points**:
- Secondary output documents are stored in a Map accessible via `getResultDocuments()`
- Duplicate hrefs throw an error
- If no href is provided, generates a unique key

---

### xsl:perform-sort ✅

Sort a sequence of items.

```xml
<xsl:perform-sort select="//item">
  <xsl:sort select="@name" order="ascending"/>
</xsl:perform-sort>
```

**Attributes**:

| Attribute | Required | Description |
|-----------|----------|-------------|
| `select` | No | XPath expression selecting items to sort |

**Key Points**:
- Uses `xsl:sort` children to specify sort criteria
- Returns the sorted sequence
- Can sort any sequence, not just node-sets

---

### xsl:namespace ✅

Create a namespace node in the output.

```xml
<xsl:namespace name="ex" select="'http://example.com'"/>
<!-- Or with child content -->
<xsl:namespace name="ex">http://example.com</xsl:namespace>
```

**Attributes**:

| Attribute | Required | Description |
|-----------|----------|-------------|
| `name` | Yes | Namespace prefix (empty for default namespace) |
| `select` | No | XPath expression for namespace URI |

**Key Points**:
- If `select` is not provided, namespace URI comes from child content
- Empty `name` creates a default namespace
- Must be used within an element constructor

---

### xsl:document ✅

Creates a document, which a function, a template or a variable with `as` can give. Inside an element, only its content is written.

```xml
<xsl:variable name="pages" as="document-node()*">
  <xsl:for-each select="page">
    <xsl:document><html><xsl:copy-of select="body"/></html></xsl:document>
  </xsl:for-each>
</xsl:variable>
```

---

### xsl:character-map ✅

Replaces characters of text and attributes when the result is written. The strings are written as they are, without escaping, so they can have entities or markup of other languages:

```xml
<xsl:output method="html" use-character-maps="entities"/>

<xsl:character-map name="entities">
  <xsl:output-character character="&#160;" string="&amp;nbsp;"/>
  <xsl:output-character character="&#8364;" string="&amp;euro;"/>
</xsl:character-map>
```

`use-character-maps` has one or more names, on `xsl:output`, on `xsl:result-document`, or on another `xsl:character-map`. If a character is in several maps, the last one is used.

Characters in comments, in CDATA sections and in text with `disable-output-escaping="yes"` are not replaced. Neither are the ones in the document that `xsltProcessToDocument()` returns, since it is not written as text.

---

### use-when ✅

Leaves out an element of the stylesheet, with everything inside it, before the transformation starts. It is `use-when` on XSLT elements, and `xsl:use-when` on any other.

```xml
<xsl:import href="streaming.xsl" use-when="element-available('xsl:source-document')"/>

<xsl:template match="/">
  <report>
    <debug xsl:use-when="system-property('xsl:version') = '3.0'">...</debug>
  </report>
</xsl:template>
```

The expression is evaluated when the stylesheet is loaded, so it can't use the source document or variables. In XSLT 3.0, it can use the variables and parameters with `static="yes"` that are declared before it:

```xml
<xsl:param name="debug" static="yes" select="false()"/>
<xsl:include href="debug.xsl" use-when="$debug"/>
```

---

### xsl:key and xsl:number ✅

In XSLT 2.0, `xsl:key` can have content instead of `use`. Each item that it gives is a value of the key:

```xml
<xsl:key name="by-size" match="item">
  <xsl:choose>
    <xsl:when test="@width > 100">large</xsl:when>
    <xsl:otherwise>small</xsl:otherwise>
  </xsl:choose>
</xsl:key>
```

The third argument of `key()` is the node where it looks: another document, or an element, to find only the nodes inside it. Without it, `key()` looks in the document of the context node.

```xml
<xsl:value-of select="key('by-id', @ref, document('products.xml'))/name"/>
<xsl:value-of select="count(key('by-size', 'large', ancestor::section[1]))"/>
```

`xsl:number` has these additions:

- `select` numbers another node than the current one: `<xsl:number select="ancestor::chapter[1]"/>`
- `value` can have several numbers: `<xsl:number value="2, 1" format="1.a"/>` writes `2.a`
- `ordinal="yes"` writes `1st`, and the formats `w`, `W` and `Ww` write words, such as `one`, `ONE` and `One`. Together, they write `first`. Both are only available in English

---

### xsl:next-match ✅

Applies to the current node the template that would have been chosen if the current one didn't exist: the next one by import precedence, by priority, and by position in the stylesheet. If there is none, the built-in template is used.

```xml
<xsl:template match="note">
  <p><xsl:apply-templates/></p>
</xsl:template>

<!-- Has a higher priority, because of the predicate -->
<xsl:template match="note[@important]">
  <div class="important"><xsl:next-match/></div>
</xsl:template>
```

Parameters are passed with `xsl:with-param`. Inside `xsl:for-each` and other instructions that change the current node, it is an error (XTDE0560).

---

## Default Namespace of Names ✅

`xpath-default-namespace` gives the namespace of the element names without a prefix in expressions and patterns. It applies to the element that has it and to its descendants. On a literal result element, write it as `xsl:xpath-default-namespace`.

```xml
<xsl:stylesheet version="2.0" xmlns:xsl="http://www.w3.org/1999/XSL/Transform"
                xpath-default-namespace="http://www.w3.org/2005/Atom">
  <xsl:template match="feed">
    <xsl:value-of select="entry/title"/>
  </xsl:template>
</xsl:stylesheet>
```

It doesn't apply to attributes, whose names without a prefix are in no namespace, nor to the elements that the stylesheet writes.

---

## XPath 2.0 Functions Reference

### Type Constructor Functions ✅

All 32 type constructors are implemented:

| Function | Description |
|----------|-------------|
| `xs:string` | Convert to string |
| `xs:boolean` | Convert to boolean |
| `xs:decimal` | Convert to decimal |
| `xs:float` | Convert to float |
| `xs:double` | Convert to double |
| `xs:integer` | Convert to integer |
| `xs:date` | Convert to date |
| `xs:time` | Convert to time |
| `xs:dateTime` | Convert to dateTime |
| `xs:duration` | Convert to duration |
| `xs:anyURI` | Convert to URI |
| `xs:QName` | Convert to QName |

**Example**:

```xml
<xsl:value-of select="xs:integer('42') * 2"/>
<!-- Output: 84 -->

<xsl:value-of select="xs:date('2024-01-15') + xs:dayTimeDuration('P7D')"/>
<!-- Output: 2024-01-22 -->
```

---

### Numeric Functions ✅

| Function | Signature | Description |
|----------|-----------|-------------|
| `abs` | `fn:abs($arg as numeric?)` | Absolute value |
| `round-half-to-even` | `fn:round-half-to-even($arg, $precision?)` | Banker's rounding |
| `avg` | `fn:avg($arg as xs:anyAtomicType*)` | Average of sequence |
| `min` | `fn:min($arg, $collation?)` | Minimum value |
| `max` | `fn:max($arg, $collation?)` | Maximum value |

---

### Date/Time Functions ✅

All date/time component extraction and timezone functions are implemented:

| Function | Description |
|----------|-------------|
| `current-dateTime()` | Current date and time |
| `current-date()` | Current date |
| `current-time()` | Current time |
| `dateTime($date, $time)` | Join a date and a time |
| `year-from-dateTime()` | Extract year component |
| `month-from-dateTime()` | Extract month component |
| `day-from-dateTime()` | Extract day component |
| `hours-from-dateTime()` | Extract hours component |
| `minutes-from-dateTime()` | Extract minutes component |
| `seconds-from-dateTime()` | Extract seconds component |
| `adjust-dateTime-to-timezone()` | Adjust timezone |

**Example**:

```xml
<xsl:value-of select="year-from-date(xs:date('2024-06-15'))"/>
<!-- Output: 2024 -->

<xsl:value-of select="format-date(current-date(), '[MNn] [D], [Y]')"/>
<!-- Output: June 15, 2024 -->
```

---

### Duration Functions ✅

| Function | Signature | Description |
|----------|-----------|-------------|
| `years-from-duration` | `fn:years-from-duration($arg)` | Extract years |
| `months-from-duration` | `fn:months-from-duration($arg)` | Extract months |
| `days-from-duration` | `fn:days-from-duration($arg)` | Extract days |
| `hours-from-duration` | `fn:hours-from-duration($arg)` | Extract hours |
| `minutes-from-duration` | `fn:minutes-from-duration($arg)` | Extract minutes |
| `seconds-from-duration` | `fn:seconds-from-duration($arg)` | Extract seconds |

---

### QName Functions ✅

| Function | Description |
|----------|-------------|
| `QName($uri, $qname)` | Construct a QName |
| `local-name-from-QName($arg)` | Get local name part |
| `namespace-uri-from-QName($arg)` | Get namespace URI |
| `prefix-from-QName($arg)` | Get prefix |
| `resolve-QName($qname, $element)` | Resolve QName in context |
| `in-scope-prefixes($element)` | Get all in-scope prefixes |
| `namespace-uri-for-prefix($prefix, $element)` | Get namespace for prefix |

---

### URI Functions ✅

| Function | Description |
|----------|-------------|
| `resolve-uri($relative, $base?)` | Resolve relative URI |
| `encode-for-uri($uri)` | Percent-encode for URI |
| `iri-to-uri($iri)` | Convert IRI to URI |
| `escape-html-uri($uri)` | Escape for HTML attribute |

---

### Node Functions (Enhanced) ✅

| Function | Description |
|----------|-------------|
| `root($arg?)` | Get document root |
| `base-uri($arg?)` | Location of the document that has the node, with the changes made by `xml:base`. Empty if it is not known |
| `document-uri($arg?)` | Location of a document: the one given to `xmlParse()`, or the URI given to `documentLoader`. Empty for other nodes, or if it is not known |
| `nilled($arg?)` | Check if element is nilled |
| `node-name($arg?)` | Get node name as QName |
| `data($arg)` | Atomize to typed values |
| `lang($testlang, $node?)` | Test language |

---

### String, Comparison and Document Functions ✅

| Function | Description |
|----------|-------------|
| `codepoints-to-string($arg)` | String of the given Unicode code points |
| `string-to-codepoints($arg)` | Unicode code points of a string |
| `compare($a, $b, $collation?)` | -1, 0 or 1 |
| `normalize-unicode($arg, $form?)` | Unicode normalization: `NFC` by default, `NFD`, `NFKC` or `NFKD` |
| `codepoint-equal($a, $b)` | Whether two strings have the same code points |
| `default-collation()` | URI of the default collation, which is always the codepoint one |
| `deep-equal($a, $b)` | Whether two sequences have the same content |
| `doc($uri)` | Document given by the `documentLoader` option. It is an error if there is none. A relative URI is resolved against `static-base-uri()` |
| `doc-available($uri)` | Whether `doc()` can give the document |
| `collection($uri?)` | Nodes given by the `collectionLoader` option |
| `unparsed-text($uri, $encoding?)` | Text given by the `textLoader` option. It is an error if there is none |
| `unparsed-text-available($uri, $encoding?)` | Whether `unparsed-text()` can give the text |
| `static-base-uri()` | Location of the stylesheet module, if `stylesheetUri` is given, with the changes made by `xml:base` |
| `idref($ids, $node?)` | Attributes that refer to an ID. The internal DTD subset must declare them as `IDREF` or `IDREFS` |
| `type-available($name)` | Whether a schema type, such as `xs:integer`, can be used |
| `trace($value, $label?)` | Writes a value to the console, and returns it |
| `error($code?, $description?, $object?)` | Stops the transformation, unless `xsl:catch` handles the error |

### Cardinality Functions ✅

| Function | Description |
|----------|-------------|
| `unordered($src)` | Return items in implementation-defined order |
| `zero-or-one($arg)` | Assert 0 or 1 items |
| `one-or-more($arg)` | Assert 1 or more items |
| `exactly-one($arg)` | Assert exactly 1 item |

---

## Regular Expression Functions

### Regular Expression Syntax ✅

`matches()`, `replace()`, `tokenize()` and `xsl:analyze-string` use the [XPath syntax](https://www.w3.org/TR/xpath-functions-31/#regex-syntax). Differences from JavaScript:

- `\i` and `\c` match the first and the other characters of an XML name. `\I` and `\C` match the characters that are not one.
- `[a-z-[aeiou]]` matches the characters of the first set that are not in the second.
- `\p{L}` matches a Unicode category, and `\p{IsGreek}` a Unicode block.
- `\d` and `\w` match digits and letters of all scripts. `\w` doesn't match punctuation, such as `_`.
- `$` in a replacement is written as `\$`, and `\` as `\\`.

These flags can be given together, as in `matches($text, 'a.b', 'si')`:

| Flag | Description |
|------|-------------|
| `i` | Ignore case |
| `m` | `^` and `$` match the start and the end of each line |
| `s` | `.` matches line endings too |
| `x` | Ignore whitespace in the expression |
| `q` | The expression is plain text, without special characters |

### matches() ✅

Test if a string matches a regular expression.

```xml
<xsl:if test="matches($email, '^[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}$')">
  <valid-email/>
</xsl:if>
```

### replace() ✅

Replace matches in a string.

```xml
<xsl:value-of select="replace('hello world', 'world', 'XSLT')"/>
<!-- Output: hello XSLT -->

<!-- With capture groups -->
<xsl:value-of select="replace('John Smith', '(\w+) (\w+)', '$2, $1')"/>
<!-- Output: Smith, John -->
```

### tokenize() ✅

Split a string using a regular expression.

```xml
<xsl:for-each select="tokenize('apple,banana,cherry', ',')">
  <fruit><xsl:value-of select="."/></fruit>
</xsl:for-each>
```

---

## Sequence Operations

### Sequence Construction

```xml
<!-- Comma-separated values form a sequence -->
<xsl:variable name="numbers" select="1, 2, 3, 4, 5"/>

<!-- Range expression -->
<xsl:variable name="range" select="1 to 10"/>

<!-- Empty sequence -->
<xsl:variable name="empty" select="()"/>
```

### Sequence Functions

| Function | Description |
|----------|-------------|
| `empty($arg)` | Test if sequence is empty |
| `exists($arg)` | Test if sequence is non-empty |
| `head($arg)` | First item in sequence |
| `tail($arg)` | All items except first |
| `insert-before($target, $position, $inserts)` | Insert items |
| `remove($target, $position)` | Remove item at position |
| `reverse($arg)` | Reverse sequence order |
| `subsequence($src, $start, $length?)` | Extract subsequence |
| `distinct-values($arg)` | Remove duplicates |
| `index-of($seq, $search)` | Find positions of value |

---

## API Usage

### Using xsl:for-each-group

```typescript
import { Xslt, XmlParser } from 'xslt-processor';

const xslt = new Xslt();
const parser = new XmlParser();

const xml = parser.xmlParse(`
  <products>
    <product category="electronics" name="Phone"/>
    <product category="books" name="XSLT Guide"/>
    <product category="electronics" name="Laptop"/>
    <product category="books" name="XPath Manual"/>
  </products>
`);

const xsl = parser.xmlParse(`
  <xsl:stylesheet version="2.0" xmlns:xsl="http://www.w3.org/1999/XSL/Transform">
    <xsl:template match="products">
      <categories>
        <xsl:for-each-group select="product" group-by="@category">
          <category name="{current-grouping-key()}" count="{count(current-group())}">
            <xsl:for-each select="current-group()">
              <item><xsl:value-of select="@name"/></item>
            </xsl:for-each>
          </category>
        </xsl:for-each-group>
      </categories>
    </xsl:template>
  </xsl:stylesheet>
`);

const result = await xslt.xsltProcess(xml, xsl);
```

### Using xsl:analyze-string

```typescript
const xsl = parser.xmlParse(`
  <xsl:stylesheet version="2.0" xmlns:xsl="http://www.w3.org/1999/XSL/Transform">
    <xsl:template match="text">
      <parsed>
        <xsl:analyze-string select="." regex="\\d+">
          <xsl:matching-substring>
            <number><xsl:value-of select="."/></number>
          </xsl:matching-substring>
          <xsl:non-matching-substring>
            <text><xsl:value-of select="."/></text>
          </xsl:non-matching-substring>
        </xsl:analyze-string>
      </parsed>
    </xsl:template>
  </xsl:stylesheet>
`);
```

---

## Best Practices

### 1. Use Sequences Instead of Node-Sets

```xml
<!-- XSLT 2.0 sequences are more flexible -->
<xsl:variable name="values" select="1, 'text', xs:date('2024-01-01')"/>
```

### 2. Leverage Regular Expressions

```xml
<!-- Complex string parsing made simple -->
<xsl:analyze-string select="$phone" regex="(\d{{3}})-(\d{{3}})-(\d{{4}})">
  <xsl:matching-substring>
    <area-code><xsl:value-of select="regex-group(1)"/></area-code>
    <exchange><xsl:value-of select="regex-group(2)"/></exchange>
    <number><xsl:value-of select="regex-group(3)"/></number>
  </xsl:matching-substring>
</xsl:analyze-string>
```

### 3. Use Type Constructors for Data Validation

```xml
<xsl:variable name="date" select="xs:date($input)"/>
<!-- Throws error if $input is not a valid date format -->
```

---

## See Also

- [XSLT 1.0 Implementation Guide](./xslt-1.0.md)
- [XSLT 3.0 Implementation Guide](./xslt-3.0.md)
- [API Reference](../api/README.md)
