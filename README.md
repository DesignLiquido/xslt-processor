# XSLT-processor

_A JavaScript XSLT processor without native library dependencies._

  <p align="center">
    <a href="https://github.com/DesignLiquido/xslt-processor/issues" target="_blank">
      <img src="https://img.shields.io/github/issues/DesignLiquido/xslt-processor" />
    </a>
    <img src="https://img.shields.io/github/stars/Designliquido/xslt-processor" />
    <img src="https://img.shields.io/github/forks/Designliquido/xslt-processor" />
    <a href="https://www.npmjs.com/package/xslt-processor" target="_blank">
      <img src="https://img.shields.io/npm/v/xslt-processor" />
    </a>
    <img src="https://img.shields.io/npm/dw/xslt-processor" />
    <img src="https://img.shields.io/github/license/DesignLiquido/xslt-processor" />
    <a href="https://github.com/sponsors/leonelsanchesdasilva" target="_blank">
      <img src="https://img.shields.io/github/sponsors/leonelsanchesdasilva" />
    </a>
    <a href="https://buymeacoffee.com/leonelsanches" target="_blank">
      <img src="https://img.shields.io/badge/Buy%20Me%20a%20Coffee-orange?logo=buy-me-a-coffee" />
    </a>
  </p>

## Interactive Demos

Try the XSLT and XPath processors directly in your browser:

**[🚀 Visit Interactive Demos](https://designliquido.github.io/xslt-processor/)**

## How to

Install xslt-processor using [npm](https://docs.npmjs.com/about-npm), [ohpm](https://ohpm.openharmony.cn/#/en/home) or [yarn](https://yarnpkg.com):

```sh
npm install xslt-processor
```

```sh
ohpm install xslt-processor
```

```sh
yarn add xslt-processor
```

Within your ES2015+ code, import the `Xslt` class, the `XmlParser` class and use it this way:

```js
import { Xslt, XmlParser } from 'xslt-processor'

// xmlString: string of xml file contents
// xsltString: string of xslt file contents
// outXmlString: output xml string.
const xslt = new Xslt();
const xmlParser = new XmlParser();
// Either
const outXmlString = await xslt.xsltProcess(
	xmlParser.xmlParse(xmlString),
	xmlParser.xmlParse(xsltString)
);
// Or
xslt.xsltProcess(
	xmlParser.xmlParse(xmlString),
	xmlParser.xmlParse(xsltString)
).then(output => {
  // `output` is equivalent to `outXmlString` (a string with XML).
});
```

If you write pre-2015 JS code, make adjustments as needed.

### Working with browser DOM and XDocument output

Feature available in v5 (next major) of this library. 

If you already have a browser DOM `Document` or `Node`, convert it to an `XDocument` without re-parsing XML strings:

```js
import { domDocumentToXDocument } from 'xslt-processor'

const parser = new DOMParser();
const nativeDoc = parser.parseFromString('<root>hello</root>', 'text/xml');
const xDoc = domDocumentToXDocument(nativeDoc);
```

You can also run XSLT and get the output as an `XDocument` tree instead of a serialized string:

```js
import { Xslt, XmlParser } from 'xslt-processor'

const xmlParser = new XmlParser();
const xslt = new Xslt();

const xmlDoc = xmlParser.xmlParse('<root><item>hello</item></root>');
const styleDoc = xmlParser.xmlParse(
  '<xsl:stylesheet version="1.0" xmlns:xsl="http://www.w3.org/1999/XSL/Transform">' +
  '  <xsl:template match="/">' +
  '    <output><xsl:value-of select="/root/item"/></output>' +
  '  </xsl:template>' +
  '</xsl:stylesheet>'
);

const outDoc = await xslt.xsltProcessToDocument(xmlDoc, styleDoc);
// outDoc is an XDocument you can traverse or serialize with xmlTransformedText.
```

### `Xslt` class options

You can pass an `options` object to `Xslt` class:

```js
const options = {
  escape: false,
  selfClosingTags: true,
  parameters: [{ name: 'myparam', value: '123' }],
  outputMethod: 'xml'
};
const xslt = new Xslt(options);
```

- `cData` (`boolean`, default `true`): resolves CDATA elements in the output. Content under CDATA is resolved as text. This overrides `escape` for CDATA content.
- `escape` (`boolean`, default `true`): replaces symbols like `<`, `>`, `&` and `"` by the corresponding [HTML/XML entities](https://www.tutorialspoint.com/xml/xml_character_entities.htm). Can be overridden by `disable-output-escaping`, that also does the opposite, unescaping `&gt;` and `&lt;` by `<` and `>`, respectively. Ignored by the `text` output method, which always writes characters as they are.
- `selfClosingTags` (`boolean`, default `true`): Self-closes tags that don't have inner elements, if `true`. For instance, `<test></test>` becomes `<test/>`. The `html` output method ignores it for HTML elements, which are always written as in `<p></p>` or `<br>`.
- `outputMethod` (`string`): Specifies the default output method. Without it, the method is `html` if the document element of the result is `html`, in no namespace, and `xml` otherwise. If `<xsl:output>` is declared in your XSLT file, this will be overridden. Valid values: `xml`, `html`, `text`, `xhtml`, `json`, `adaptive`.
- `parameters` (`array`, default `[]`): external parameters that you want to use.
    - `name`: the parameter name;
    - `namespaceUri` (optional): the namespace;
    - `value`: the value. The type is preserved automatically:
        - **string** values become `StringValue`;
        - **number** values become `NumberValue` (usable in XPath arithmetic);
        - **boolean** values become `BooleanValue` (usable in `xsl:if`/`xsl:when` tests);
        - Note: in XPath/XSLT, any non-empty string is truthy, so the string "false" still behaves as true in tests;
        - **`NodeSetValue`** instances are kept as-is (useful for passing additional documents);
        - DOM nodes (objects with `nodeType`) are wrapped in a `NodeSetValue`;
        - arrays of nodes are wrapped in a `NodeSetValue`.
- `stripWhitespaceOutput` (`boolean`, default `false`): leaves whitespace-only text nodes out of the serialized output, unless they come from `xsl:text`. This was the behaviour before version 6; see [Whitespace Handling](#whitespace-handling).

**`parameters` examples:**

```js
import { Xslt, XmlParser } from 'xslt-processor'

// String parameter (default behavior)
const xslt = new Xslt({ parameters: [
  { name: 'title', value: 'Hello' }
] });

// Number parameter — works in XPath arithmetic ($count + 1 = 43)
const xslt = new Xslt({ parameters: [
  { name: 'count', value: 42 }
] });

// Boolean parameter — works in xsl:if / xsl:when tests
const xslt = new Xslt({ parameters: [
  { name: 'debug', value: true }
] });

// Node-set parameter — pass an additional document for cross-document lookups
import { NodeSetValue } from 'xslt-processor/xpath/values'

const xmlParser = new XmlParser();
const lookupDoc = xmlParser.xmlParse('<lookup><entry key="a">Alpha</entry></lookup>');

const xslt = new Xslt({ parameters: [
  { name: 'lookup', value: new NodeSetValue([lookupDoc]) }
] });
// In XSLT: <xsl:value-of select="$lookup/lookup/entry[@key='a']"/>
```

- `fetchFunction` (`(uri: string) => Promise<string>`, optional): a custom function for loading external resources referenced by `<xsl:import>` and `<xsl:include>`. Receives the URI, already resolved against the location of the stylesheet that contains it, and must return the fetched content as a string. Defaults to the global `fetch` API, and rejects responses with an HTTP error status. This is useful for:
    - Denying external loading entirely;
    - Loading from the local filesystem or other non-HTTP sources;
    - Transforming or remapping URIs before fetching.

**`fetchFunction` examples:**

```js
import { readFileSync } from 'fs';

// Deny all external loading
const xslt = new Xslt({
  fetchFunction: async (uri) => {
    throw new Error(`External loading is not allowed: ${uri}`);
  }
});

// Load from local filesystem
const xslt = new Xslt({
  fetchFunction: async (uri) => {
    return readFileSync(uri, 'utf-8');
  }
});

// Remap URIs before fetching
const xslt = new Xslt({
  fetchFunction: async (uri) => {
    const remapped = uri.replace('https://example.com/', '/local/stylesheets/');
    const response = await fetch(remapped);
    if (!response.ok) {
      throw new Error(`Could not load ${remapped}: HTTP status ${response.status}`);
    }
    return response.text();
  }
});
```

- `stylesheetUri` (`string`, optional): the location of the main stylesheet, such as `https://example.com/styles/main.xsl` or `styles/main.xsl`. The `href` of its `<xsl:import>` and `<xsl:include>` is resolved against it, and so are the relative URIs in its XPath expressions, as in `document('a.xml')`. Without it, they are given to `fetchFunction` and to the loaders below as they are written.
- `documentLoader` (`(uri: string) => XNode | null`, optional): resolves URIs passed to the XPath functions `document()` ([XSLT 1.0 §12.1](https://www.w3.org/TR/1999/REC-xslt-19991116#document)), `doc()` and `doc-available()`. It is called once for each URI in a transformation. Receives the URI, already resolved (see below), and must return a parsed `XNode` document, or `null`/`undefined` if it can't be loaded (in which case `document()` returns an empty node-set). Not set by default — without it, `document()` only resolves the empty-string URI (`document('')`, the stylesheet module that has the expression); any other URI returns an empty node-set. `doc()` fails with the error `FODC0002` instead of returning an empty node-set.
    - A relative URI is resolved against the location of the stylesheet module, if it is known, and the `xml:base` attributes around the expression. If the argument of `document()` is a node, as in `document(@href)`, its URI is resolved against the location of the document that has the node, given to the parser as in `xmlParser.xmlParse(text, 'https://example.com/a.xml')`. A URI is given as it is written if there is no known location.
    - **Must be synchronous** — `document()` is evaluated synchronously during XPath evaluation, so it can't `await` a fetch. Pre-load and cache documents ahead of time if they come from an async source.
    - Inherited automatically by nested contexts (e.g. inside `xsl:for-each`, `xsl:apply-templates`), so it only needs to be set once on the `Xslt` constructor.
- `collectionLoader` (`(uri?: string) => XNode[] | null`, optional): resolves the URI passed to the XPath `collection()` function, or `undefined` for the default collection. A relative URI is resolved first, as for `documentLoader`. Must return the nodes of the collection, usually parsed documents, or `null`/`undefined` if there is no such collection, which is an error (`FODC0002`). Like `documentLoader`, it must be synchronous. Not set by default.
- `textLoader` (`(uri: string, encoding?: string) => string | null`, optional): resolves the URI passed to the XPath functions `unparsed-text()` and `unparsed-text-available()`. A relative URI is resolved first against the location of the stylesheet module, if `stylesheetUri` is given. Must return the text, or `null`/`undefined` if it can't be loaded, which is an error (`FOUT1170`) in `unparsed-text()`. The encoding is the second argument of the function, if there is one. Like `documentLoader`, it must be synchronous. It is called once for each URI and encoding in a transformation. Not set by default.

**`documentLoader` examples:**

```js
import { Xslt, XmlParser } from 'xslt-processor';

const xmlParser = new XmlParser();

// Load from an in-memory map (documents already parsed ahead of time)
const documents = new Map([
  ['catalog.xml', xmlParser.xmlParse('<catalog><item>Widget</item></catalog>')]
]);

const xslt = new Xslt({
  documentLoader: (uri) => documents.get(uri) ?? null
});
// In XSLT: <xsl:value-of select="document('catalog.xml')/catalog/item"/>

// Load from the local filesystem
import { readFileSync } from 'fs';

const xslt = new Xslt({
  documentLoader: (uri) => xmlParser.xmlParse(readFileSync(uri, 'utf-8'))
});

// Pre-fetch over HTTP, then serve synchronously from cache
const response = await fetch('https://example.com/catalog.xml');
const cached = xmlParser.xmlParse(await response.text());

const xslt = new Xslt({
  documentLoader: (uri) => (uri === 'https://example.com/catalog.xml' ? cached : null)
});
```

#### JSON Output Format

When using `outputMethod: 'json'`, the XSLT processor will convert the resulting XML document to JSON format. This is useful for APIs and modern JavaScript applications.

**Example:**

```js
const xslt = new Xslt({ outputMethod: 'json' });
const xmlParser = new XmlParser();

const xmlString = `<root>
  <users>
    <user>Alice</user>
    <user>Bob</user>
  </users>
</root>`;

const xsltString = `<?xml version="1.0"?>
  <xsl:stylesheet version="1.0" xmlns:xsl="http://www.w3.org/1999/XSL/Transform">
    <xsl:template match="/">
      <xsl:copy-of select="root"/>
    </xsl:template>
  </xsl:stylesheet>`;

const result = await xslt.xsltProcess(
  xmlParser.xmlParse(xmlString),
  xmlParser.xmlParse(xsltString)
);

// result will be a JSON string:
// {"root":{"users":{"user":["Alice","Bob"]}}}

const parsed = JSON.parse(result);
console.log(parsed.root.users.user); // ["Alice", "Bob"]
```

**JSON Structure Rules:**

- Each element becomes a property in a JSON object
- Text-only elements become string values
- Elements with multiple children of the same name become arrays
- Empty elements are omitted from the output
- Attributes are prefixed with `@` (when present in the output)
- Mixed text and element content uses the `#text` property for text nodes

If the result is a map or an array (XSLT 3.0), as given by `<xsl:map>` or `<xsl:sequence select="map{'a': 1}"/>`, it is written as it is: `{"a":1}`.

#### Adaptive Output Format

When using `outputMethod: 'adaptive'`, the XSLT processor automatically detects the most appropriate output format based on the transformation result. This implements XSLT 3.1 adaptive output behavior.

**Detection Rules:**

- If the output contains only text nodes (no elements), it returns as plain text
- If the output contains one or more elements, it returns as XML

**Example:**

```js
const xslt = new Xslt({ outputMethod: 'adaptive' });
const xmlParser = new XmlParser();

// Example 1: Pure text output
const xmlString1 = `<root><value>Hello World</value></root>`;
const xsltString1 = `<?xml version="1.0"?>
  <xsl:stylesheet version="1.0" xmlns:xsl="http://www.w3.org/1999/XSL/Transform">
    <xsl:template match="/">
      <xsl:value-of select="root/value"/>
    </xsl:template>
  </xsl:stylesheet>`;

const result1 = await xslt.xsltProcess(
  xmlParser.xmlParse(xmlString1),
  xmlParser.xmlParse(xsltString1)
);
console.log(result1); // "Hello World" (plain text)

// Example 2: XML output
const xmlString2 = `<root><user>John</user></root>`;
const xsltString2 = `<?xml version="1.0"?>
  <xsl:stylesheet version="1.0" xmlns:xsl="http://www.w3.org/1999/XSL/Transform">
    <xsl:template match="/">
      <users><xsl:copy-of select="root/user"/></users>
    </xsl:template>
  </xsl:stylesheet>`;

const result2 = await xslt.xsltProcess(
  xmlParser.xmlParse(xmlString2),
  xmlParser.xmlParse(xsltString2)
);
console.log(result2); // "<users><user>John</user></users>" (XML)
```

### Direct use in browsers

You can simply add a tag like this:

```html
<script type="application/javascript" src="https://unpkg.com/xslt-processor@latest/dist/umd/xslt-processor.global.js"></script>
```

All the exports will live under `globalThis.XsltProcessor` and `window.XsltProcessor`. [See a usage example here](https://github.com/DesignLiquido/xslt-processor/blob/main/interactive-tests/xslt.html).

## XPath Parser

To access the XPath parser, you can use the instance present at `Xslt` class:

```js
const xslt = new Xslt();
const xPath = xslt.xPath;
```

Or you can import it like this:

```js
import { XPath } from 'xslt-processor'

const xPath = new XPath();
```

`XPath` class is an external dependency, [living in its own repository](https://github.com/DesignLiquido/xpath).

## Introduction

XSLT-processor contains an implementation of XSLT in JavaScript. Because XSLT uses XPath, it also contains an implementation of XPath that can be used independently of XSLT. This implementation has the advantage that it makes XSLT uniformly available whenever the browser's native `XSLTProcessor()`
is not available such as in Node.js or in web workers.

XSLT-processor builds on Google's [AJAXSLT](https://github.com/4031651/ajaxslt) which was written before `XSLTProcessor()` became available in browsers, but the code base has been updated to comply with ES2015+ and to make it work outside of browsers.

This implementation of XSLT operates at the DOM level on its input documents. It internally uses a DOM implementation to create the output document, but usually returns the output document as text stream. The DOM to construct the output document can be supplied by the application, or else an internal minimal DOM implementation is used. This DOM comes with a minimal XML parser that can be used to generate a suitable DOM representation of the input documents if they are present as text.

## Building from source

The XPath engine lives in a Git submodule at `src/xpath/lib`. A regular `git clone` does **not** fetch it automatically, so the build will fail unless the submodule is initialised.

### Fresh clone

```sh
git clone --recurse-submodules https://github.com/DesignLiquido/xslt-processor.git
cd xslt-processor
yarn install
yarn build
```

### Already cloned without submodules

```sh
git submodule update --init --recursive
yarn install
yarn build
```

### Updating the submodule to the latest commit

```sh
git submodule update --remote src/xpath/lib
```

## Tests and usage examples

New tests are written in Jest and can be run by calling: `yarn test`.

The files `xslt.html` and `xpath.html` in the directory `interactive-tests` are interactive tests. They can be run directly from the file system; no HTTP server is needed.

Both interactive tests and automatic tests demonstrate the use of the library functions.

## Conformance

A few features that are required by the XSLT and XPath standards were left out (but patches to add them are welcome).

See our [TODO](TODO.md) for a list of missing features that we are aware of (please add more items by means of PRs).

So far, we have implemented XQuery functions for versions 1.0 and 2.0, but this is not complete yet.

The DOM implementation is minimal so as to support the XSLT processing, and not intended to be complete.

In XPath expressions and match patterns, a name without a prefix, such as `item`, only matches elements in no namespace. For a document with a default namespace, such as `<feed xmlns="http://www.w3.org/2005/Atom">`, declare a prefix in the stylesheet and use it, as in `atom:feed`, or give the namespace in an `xpath-default-namespace` attribute of `<xsl:stylesheet>`. The attribute is accepted in all versions, but other processors require version 2.0.

[There are a few nonstandard XPath functions](https://github.com/search?q=repo%3ADesignLiquido%2Fxslt-processor%20ext-&type=code).

On a literal result element, the standard way to use attribute sets is `xsl:use-attribute-sets="..."`. As an extension kept for backwards compatibility, this library also accepts `use-attribute-sets="..."` without the prefix, and does not copy it to the output. Other processors copy that unprefixed form as an ordinary attribute, so prefer the prefixed form in portable stylesheets.

### HTML Conformance

HTML per se is not strict XML. Because of that, starting on version 2.0.0, this library handles HTML differently than XML:

- For a document to be treated as HTML, it needs to have a `<!DOCTYPE>` tag defined with one of the following valid formats:
  - `<!DOCTYPE html>` (for HTML5);
  - `<!DOCTYPE HTML PUBLIC "-//W3C//DTD HTML 4.01 Transitional//EN" "http://www.w3.org/TR/html4/loose.dtd">` (for HTML4);
  - `<!DOCTYPE html PUBLIC "-//W3C//DTD XHTML 1.1//EN" "http://www.w3.org/TR/xhtml11/DTD/xhtml11.dtd">` (for XHTML 1.1).
- Void elements (`area`, `base`, `br`, `col`, `embed`, `hr`, `img`, `input`, `link`, `meta`, `param`, `source`, `track` and `wbr`) don't need to be closed: the content after them belongs to their parent. The output for these tags doesn't close them (adding a `/` before the tag closes, or a corresponding close tag);
  - This rule doesn't apply for XHTML, which is strict XML.
- Element names are case-insensitive, and are kept in lower case: `<BR>` and `<Body>` become `br` and `body`, so `/html/body` selects them.
- An end tag closes the nearest open element with its name, and the elements left open inside it. An end tag that matches no open element, such as `</br>` or `</img>`, is ignored.

### Whitespace Handling

This library supports `xsl:strip-space` and `xsl:preserve-space` for controlling whitespace in the input document.

#### `xsl:strip-space`

Use `<xsl:strip-space>` to remove whitespace-only text nodes from specified elements in the input document, and in the documents loaded with `document()`, `doc()` and `collection()`. Expressions don't see them, and your documents are not changed:

```xml
<xsl:stylesheet version="1.0" xmlns:xsl="http://www.w3.org/1999/XSL/Transform">
    <!-- Strip whitespace from all elements -->
    <xsl:strip-space elements="*"/>

    <!-- Or strip from specific elements -->
    <xsl:strip-space elements="book chapter section"/>

    <!-- ... templates ... -->
</xsl:stylesheet>
```

The `elements` attribute accepts:
- `*` - matches all elements
- `name` - matches elements with the specified name, in no namespace or in the one of `xpath-default-namespace`
- `prefix:*` - matches all elements in a namespace
- `prefix:name` - matches a specific element in a namespace
- Multiple patterns separated by whitespace (e.g., `"book chapter section"`)

#### `xsl:preserve-space`

Use `<xsl:preserve-space>` to preserve whitespace in specific elements, overriding `xsl:strip-space`:

```xml
<xsl:stylesheet version="1.0" xmlns:xsl="http://www.w3.org/1999/XSL/Transform">
    <xsl:strip-space elements="*"/>
    <!-- Preserve whitespace in pre and code elements -->
    <xsl:preserve-space elements="pre code"/>

    <!-- ... templates ... -->
</xsl:stylesheet>
```

#### Precedence Rules

1. The closest `xml:space="preserve"` attribute takes highest precedence
2. A declaration of the main stylesheet is before those of the stylesheets it imports
3. A name is before `prefix:*`, which is before `*`
4. If there is still more than one match, the last declaration applies
5. By default (no declarations), whitespace is preserved

#### Whitespace in the output

Since version 6, whitespace-only text nodes that reach the result tree are written to the output, as the XSLT standard requires. For example, the whitespace between elements of the source document is copied by `xsl:copy-of` and by the built-in template for text nodes. Whitespace-only text in the stylesheet itself is still ignored, unless it is inside `xsl:text`. When the output is indented (`<xsl:output indent="yes"/>`), the indentation replaces whitespace-only text between elements.

To get rid of the source document's whitespace, use `xsl:strip-space`. To restore the behaviour before version 6, pass `stripWhitespaceOutput: true` to the `Xslt` constructor.

### Text Value Templates

In a version 3.0 stylesheet, XPath expressions in braces are evaluated in text, as in `<p>Hello, {name}!</p>`. Use `{{` and `}}` for literal braces. Text of the source document is never evaluated.

The `expand-text` attribute (`xsl:expand-text` on literal result elements) turns this on or off for an element and its content:

| `expand-text` | Text | `xsl:text` and CDATA sections |
|---|---|---|
| `yes` | evaluated | evaluated |
| `no` | not evaluated | not evaluated |
| not set | evaluated | not evaluated |

The XSLT 3.0 standard doesn't evaluate text when `expand-text` is not set. This library does, so set `expand-text="no"` in the stylesheet if its text has braces that are not expressions.

### Breaking Changes

Breaking changes are usually documented at every major release, but we also keep a short version of them below.

#### Version 6

Whitespace-only text nodes are no longer dropped from the output. Source whitespace between elements now appears in the result, as it does in other XSLT processors. Use `<xsl:strip-space elements="*"/>` in the stylesheet, or the `stripWhitespaceOutput: true` option, to get the output of version 5. See [Whitespace in the output](#whitespace-in-the-output).

Since version 6.0.2, the `text` output method (`<xsl:output method="text"/>`) no longer escapes text, as the XSLT standard requires: `&`, `<` and `>` are written as they are, not as `&amp;`, `&lt;` and `&gt;`. Before, they were escaped whenever the `escape` option was on, which is the default. The `xml` and `html` output methods are unchanged.

Since version 6.2.0, `cData`, `escape` and `selfClosingTags` are `true` unless you set them to `false`, as documented in [`Xslt` class options](#xslt-class-options). Before, passing any options object to `Xslt` turned off the ones it did not mention. If you relied on that, set them to `false` explicitly.

After version 6.2.0:

- The `href` of `<xsl:import>` and `<xsl:include>` in an imported or included stylesheet is resolved against the location of that stylesheet, as the XSLT standard requires. If `a/main.xsl` includes `b.xsl`, `fetchFunction` receives `a/b.xsl`, not `b.xsl`.
- With `<xsl:output method="html" encoding="..."/>`, a `meta` element with the encoding is added to `head`, if it doesn't have one. Add `include-content-type="no"` to `<xsl:output>` to leave it out.
- In the `html` output method, the content of `script` and `style` is not escaped.
- `<xsl:apply-imports/>` uses the built-in templates when no imported template matches. Before, it did nothing.
- `<xsl:output>` attributes that had no effect are now used: `cdata-section-elements`, `doctype-public`, `doctype-system`, `encoding`, `omit-xml-declaration`, `standalone`, and `indent` without `method`. The XML declaration is only written with `omit-xml-declaration="no"` or `standalone`. The standard says to write it by default, but that would change the output of most stylesheets.

- A template only sees the global variables and the parameters passed to it, as the XSLT standard requires. Before, it also saw the variables and parameters of the templates that called it, which replaced the default values of its own parameters. A template that uses a variable of its caller now fails with `Unresolved variable reference`: pass it with `<xsl:with-param>`, or, in XSLT 2.0, `<xsl:with-param tunnel="yes">`.
- In XSLT 1.0 stylesheets, the built-in templates don't pass parameters on. In XSLT 2.0 and later, they do.
- Values of the `parameters` option are for global parameters, and for the parameters of the first template. They no longer replace the default values of the parameters of other templates.
- `<xsl:sort>` uses `lang` and `case-order`. Without both, text is still compared by character code, so uppercase letters come before lowercase ones. With `data-type="number"`, values that are not numbers come first.
- `<xsl:number>` writes numbers in the script of the format token, such as `α`, `א`, `あ`, `一` or `١`. Before, these were taken as text or as `1`. Alphabetic sequences are the default, and `letter-value="traditional"` selects the traditional numerals of Greek, Cyrillic, Hebrew, Arabic, Armenian and Georgian. `format="a"` writes zero as `0`, not as nothing, and `grouping-separator` only applies to digits.
- The attributes of `<xsl:sort>` and `<xsl:number>` that the standard defines as attribute value templates, such as `order` and `format`, are evaluated as such: write `{{` for a literal brace.
- `<xsl:fallback>` in an unknown `xsl:*` instruction also runs in stylesheets with version 2.0 or 3.0. All `<xsl:fallback>` children run, not only the first one, and in an instruction that is supported they do nothing. Before, that was an error.
- In stylesheets with a version other than 1.0, 2.0 and 3.0, an unknown `xsl:*` instruction without `<xsl:fallback>` is an error. Before, it was ignored. Unknown top-level elements are still ignored.
- The `xsl:version` attribute of a simplified stylesheet, whose root is a literal result element, is used. Before, these stylesheets were always processed as version 1.0.
- Without `<xsl:output method="..."/>` and the `outputMethod` option, a result whose document element is `html`, in no namespace, is written with the `html` method, as the XSLT standard requires: `<br>`, not `<br/>`. Use `method="xml"` to keep the output as before.
- The `html` output method writes empty elements such as `<p>` and `<script>` with an end tag, `<p></p>`. Before, it wrote `<p/>`, which browsers take as an element that is not closed. Elements in other namespaces, such as those of SVG, are still written as in XML.
- With an `encoding` in `<xsl:output>`, the characters that the encoding doesn't have are written as references, for all encodings that [`TextDecoder`](https://developer.mozilla.org/en-US/docs/Web/API/TextDecoder) knows. Before, only US-ASCII and ISO-8859-1 were supported.
- The entities and the default attribute values declared in the internal DTD subset of a document are used. A document whose entities expand to more than 10 million characters is rejected.
- `unparsed-entity-uri()` resolves relative URIs against the location of the document. Give it to the parser, as in `xmlParser.xmlParse(text, 'https://example.com/a.xml')`. For documents loaded with `document()`, it is the URI given to `documentLoader`.
- In a template with `mode="#all"`, `<xsl:apply-imports/>` keeps the current mode. Before, it only found templates that also have `mode="#all"`.
- `<xsl:next-match>` is supported, so its `<xsl:fallback>` no longer runs.
- In XSLT 2.0 and later, `<xsl:attribute>`, `<xsl:comment>`, `<xsl:processing-instruction>` and `<xsl:message>` use `select`, and `<xsl:attribute>` also uses `separator`. Before, they were ignored. Except in `<xsl:message>`, having both `select` and content is an error.
- `<xsl:comment>` writes `--` as `- -`, and `<xsl:processing-instruction>` writes `?>` as `? >`, as the standard requires. Before, text from the source document could end the comment or the processing instruction.
- `mode` of `<xsl:template>` may be a list of modes, and `<xsl:apply-templates>` accepts `#current` and `#default`. Modes with a prefix are compared by namespace.
- Templates with `mode="#all"` also match when `<xsl:apply-templates>` has no mode, as the XSLT standard requires. Before, they only matched when it had one.
- In XSLT 2.0 and later, sequences may have items that are not nodes, such as numbers and strings:
  - `<xsl:for-each>`, `<xsl:for-each-group>`, `<xsl:iterate>`, `<xsl:perform-sort>` and `<xsl:apply-templates>` go through them. Before, each one became an empty `<element/>`, and a single one was an error.
  - `<xsl:sequence>`, `<xsl:copy-of>` and `<xsl:copy>` separate adjacent ones with a space, even if different instructions write them: `<xsl:sequence select="1"/><xsl:sequence select="2"/>` writes `1 2`. Use `<xsl:value-of>` to write them together.
  - Attribute and text value templates write all the items of a sequence, separated by a space, as `<xsl:value-of>` does. `{/a/b}` has the text of every `b`: write `{/a/b[1]}` for the first one only.
  - Without `data-type`, `<xsl:sort>` compares keys as numbers if all of them are numbers, as those of `select="number(@price)"` are.
  - In `<xsl:for-each-group>`, an item is in the group of each key that `group-by` gives, and in none if it gives no key. `current-grouping-key()` keeps the type of the key.
  - `<xsl:function>` returns maps, arrays and dates as they are. Before, they were converted to strings.
- `<xsl:sort>` in `<xsl:for-each-group>` sorts the groups. Before, it was ignored. Inside the instruction, `position()` and `last()` are the position of the group and the number of groups. Before, they were 1 and the number of items in the group.
- In the `select` of `<xsl:sort>`, `position()` is the position of the node before sorting, and `last()` is the number of nodes. Before, both were always 1.
- `<xsl:function>` elements with the same name and a different number of parameters are different functions. Calling a function with a number of arguments that no definition has is an error. Before, missing arguments were empty strings, and extra ones were ignored.
- In XSLT 2.0 and later, not giving a value to an `<xsl:param>` with `required="yes"` is an error, and so is having `select` or content in it.
- In XPath 2.0 and later, `for`, `some` and `every` don't change the context: `.`, `position()` and relative paths mean the same inside and outside them. Use the variable, as in `for $x in item return $x/@id`, which gave nothing before when the variable had a node.
- `documentLoader` is called once for each URI in a transformation, so `document()` always gives the same nodes for the same URI.
- The `errors` attribute of `<xsl:catch>` matches the codes of all errors, by namespace, as in `err:FODC0002`. Before, most codes were only matched without the prefix. It accepts lists separated by spaces, and `*:name`.
- Regular expressions follow the XPath syntax, in `matches()`, `replace()`, `tokenize()` and `<xsl:analyze-string>`. `\d` and `\w` match digits and letters of all scripts, and `\w` doesn't match `_`. What only JavaScript has, such as `\b` and lookaheads, still works.
- `tokenize()` gives an empty string for a separator at the start or at the end, and between two separators together, as the standard requires. Before, it left them out. To ignore them, use `tokenize($text)`, which splits at whitespace, or add the predicate `[. != '']`.
- `replace()` and `tokenize()` fail if the regular expression matches the empty string, and `replace()` fails if the replacement has a `$` that is not before a digit. Write it as `\$`.
- In XPath 2.0 and later, text that is not a number is an error in `sum()` and `avg()`, and also in `max()` and `min()` if it comes from a node or is together with numbers. Before, the result was `NaN`.
- `element-available()` and `function-available()` know all the instructions and functions that are supported. `element-available()` gives `false` for names that are not in the XSLT namespace, such as `if` without a prefix.
- XPath expressions and match patterns use the namespace prefixes declared around them, anywhere in the stylesheet. Before, they only used the ones of the root elements, and a prefix with different namespaces in two modules had the same meaning in both.
- A prefix that is not declared is an error in `xs:QName()` and in `cast as xs:QName`.
- `QName()`, `resolve-QName()` and `node-name()` give `xs:QName` values, which are compared by namespace, not strings. Compare them with other names, as in `node-name(.) eq xs:QName('p:item')`, or use `name(.) = 'p:item'` to compare strings.
- `document()`, `doc()`, `doc-available()` and `collection()` resolve relative URIs before giving them to `documentLoader` and `collectionLoader`. Before, the loaders received them as they are written, and they still do if the location isn't known:
  - URIs in the stylesheet are resolved against the module that has them. With `stylesheetUri: 'https://example.com/main.xsl'`, `document('a.xml')` asks for `https://example.com/a.xml`.
  - URIs that come from nodes, as in `document(@href)`, are resolved against the document that has the node, if its location was given to `xmlParse()` or it was loaded with `documentLoader`.
- `document()` loads the document of each item of its first argument, and uses its second argument, the node that relative URIs are resolved against. Before, it only used the first item. `document('')` gives the stylesheet module that has the expression, not always the main one.
- The `regex` and `flags` attributes of `<xsl:analyze-string>` are attribute value templates, as the standard requires. Double the braces of the regular expression: write `[0-9]{{2}}` instead of `[0-9]{2}`, and `\p{{Lu}}` instead of `\p{Lu}`. There is a warning when they are not doubled.
- `base-uri()` and `document-uri()` give the location of a document, if it was given to `xmlParse()` or the document was loaded with `documentLoader`, and that of the stylesheet for its own nodes. Before, `document-uri()` gave nothing, and `base-uri()` only gave the value of `xml:base`, without resolving it. An argument that is not a node is an error.
- In XPath expressions and match patterns, names without a prefix only match elements and attributes in no namespace, as the standard requires. Before, `item` also matched `p:item`, and items in a default namespace, `<item xmlns="...">`. If a stylesheet no longer finds the elements of a document, give their namespace in `<xsl:stylesheet xpath-default-namespace="...">`, or use a prefix. Elements of HTML documents converted with `domDocumentToXDocument()` are still found without a prefix.
- In match patterns, attribute names with a prefix, such as `@p:id`, are compared by namespace. Before, the prefix was ignored. `<xsl:number>` also compares names by namespace.
- `xpath-default-namespace` is supported. Before, it was ignored.
- `<xsl:apply-templates select="@id"/>` writes the value of the attribute if no template matches it, as the standard requires. Before, it wrote nothing. To keep that, add `<xsl:template match="@*"/>`. Documents without a template, as in `<xsl:apply-templates select="document('a.xml')"/>`, are also processed.
- `<xsl:strip-space>` removes whitespace before the transformation, from the source document and from the ones loaded with `document()`, `doc()` and `collection()`. So `count(text())`, `position()` and `string()` no longer see it. Before, it was only left out of the output. The documents that you give to `xsltProcess()` are not changed.
- `<xsl:strip-space>` doesn't apply to the content of variables, and a prefix that is not declared in it is an error. A name is chosen before a wildcard: with `<xsl:strip-space elements="p"/>` and `<xsl:preserve-space elements="*"/>`, whitespace in `p` is stripped.
- The `stripSpacePatterns` and `preserveSpacePatterns` properties of `Xslt` were removed. Use `<xsl:strip-space>` and `<xsl:preserve-space>` in the stylesheet.
- `<xsl:mode on-no-match="...">` is supported. Before, it was ignored, and the text of nodes without a template was copied.
- `<xsl:copy>` copies the namespace declarations of the element, as the standard requires, unless it has `copy-namespaces="no"`, which `<xsl:copy-of>` also supports. Before, it only copied the one that the name of the element uses.
- `@*` doesn't include namespace declarations, such as `xmlns:p="..."`, as the standard requires. To read them, use the `namespace` axis, as in `namespace::p`.
- With `outputMethod: 'json'`, the attributes of elements are written, prefixed with `@`. Before, they were left out. So an element with attributes and text is an object with a `#text` property, not a string.
- `<xsl:function>` runs all the instructions in it, and gives all their results. Before, it only gave the first `<xsl:sequence>` or `<xsl:value-of>` with `select`, and ignored the others.
  - `<xsl:value-of>` in a function gives a text node, as the standard requires, not a string. To get a string, declare it: `<xsl:function name="f:name" as="xs:string">`. Nodes are converted to the atomic type in `as`.
  - A function that writes nothing gives an empty sequence, not an empty string.
- `as` works in `<xsl:variable>`, `<xsl:param>`, `<xsl:with-param>` and `<xsl:template>`, and checks the values in `<xsl:function>`. Before, it was mostly ignored. In version 1.0 stylesheets, it still is.
  - With `as`, content gives a sequence, not a document: with `<xsl:variable name="v" as="element()*"><a/><b/></xsl:variable>`, write `$v`, not `$v/*`.
  - Values are converted to atomic types. A value that can't be converted, or with the wrong number of items, is an error, such as `XTTE0570`.
  - A template with an atomic type, such as `as="xs:string"`, gives atomic values, not text nodes. Two that are written one after the other are separated by a space, as those of `<xsl:sequence>` are.
  - Without `select` or content, the value is an empty sequence, not an empty string. If the type doesn't allow it, as in `<xsl:param name="p" as="xs:string"/>`, the parameter is required.
- The elements and attributes that a stylesheet creates or copies have their namespace in XPath expressions and match patterns, as the standard requires. Before, they had none. This matters for variables without `select`, such as `<xsl:variable name="v"><p:item/></xsl:variable>`:
  - `$v/p:item` finds the element, and `$v/item` no longer does.
  - If the stylesheet has a default namespace, as in `<xsl:stylesheet xmlns="...">`, literal elements without a prefix are in it. To find them, declare a prefix for that namespace, or use `xpath-default-namespace`.
- `<xsl:element>` uses its `namespace` attribute, and declares the namespace of its prefix, or the default namespace of the stylesheet. Before, it did neither.
- In `<xsl:attribute>`, `namespace` is an attribute value template, and also works if the name has no prefix: the attribute gets one, such as `ns0`. Before, it was ignored in that case. A prefix that the element uses for another namespace is replaced.
- In XSLT 2.0 and later, `<xsl:number>` supports `select` and `ordinal`, and `value` can have several numbers: `<xsl:number value="1, 2" format="1.1"/>` writes `1.2`. Before, only the first one was used. An empty `value` writes nothing, not `NaN`. Without `value` and `select`, it is an error if the current item is not a node.
- In `<xsl:number>`, the formats `w`, `W` and `Ww` write numbers in words, in English. Before, they wrote digits.
- `<xsl:document>` is supported in XSLT 2.0 and later, so its `<xsl:fallback>` no longer runs.
- `key()` only finds nodes in the document of the context node, or in the tree of its third argument, which must be one node. Before, it always looked in the whole source document.
- The `match` and `use` of `<xsl:key>` can use global variables. They are only evaluated when `key()` is used, so an error in a key that is never used is not reported.
- `use-when` is supported: `<xsl:template use-when="false()">` and `<p xsl:use-when="false()">` are left out of the stylesheet. Before, it was ignored. It can't use the source document or the variables of the stylesheet, except the ones with `static="yes"` in XSLT 3.0.
- In XSLT 3.0, `<xsl:import>` can be after other declarations.
- `<xsl:character-map>` is supported in XSLT 2.0 and later. Before, it was an error, and `use-character-maps` was ignored.
- In `<xsl:result-document>`, `cdata-section-elements` is added to the one of `<xsl:output>`. Before, it replaced it.
- In XPath, `document-node()` also matches the tree of a variable, as in `$tree/self::document-node()`, and `document-node(element(name))` needs exactly one element at the top of the document. A failed `treat as` has the error code `err:XPDY0050`.
- The `protected` methods of `Xslt` that process instructions, such as `xsltChildNodes()`, are no longer `async`: most of them are generators. This only matters for classes that extend `Xslt`. In them, write `*xsltIf(...)` instead of `async xsltIf(...)`, and `yield` instead of `await`. `xsltProcess()` and `xsltProcessToDocument()` still return promises.
- In `<xsl:iterate>`, `position()` and `last()` are the position of the item and the number of items. Before, both were always 1.
- `<xsl:next-iteration>` must be the last instruction of `<xsl:iterate>`, or of an `<xsl:if>`, `<xsl:choose>` or `<xsl:try>` inside it, and can only have the parameters that `<xsl:iterate>` declares. Anything else is an error, as the standard requires.
- No-break spaces are not whitespace: `<td>&#160;</td>` in a stylesheet writes the space. Before, it was removed.

#### Version 2

Until version 2.3.1, use like the example below:

```js
import { Xslt, XmlParser } from 'xslt-processor'

// xmlString: string of xml file contents
// xsltString: string of xslt file contents
// outXmlString: output xml string.
const xslt = new Xslt();
const xmlParser = new XmlParser();
const outXmlString = xslt.xsltProcess( // Not async.
	xmlParser.xmlParse(xmlString),
	xmlParser.xmlParse(xsltString)
);
```

Version 3 received `<xsl:include>` which relies on Fetch API, which is asynchronous. Version 2 doesn't support `<xsl:include>`.

If using Node.js older than version v17.5.0, please use version 3.2.3, that uses `node-fetch` package. Versions 3.3.0 onward require at least Node.js version v17.5.0, since they use native `fetch()` function.

#### Version 1

Until version 1.2.8, use like the example below:

```js
import { Xslt, xmlParse } from 'xslt-processor'

// xmlString: string of xml file contents
// xsltString: string of xslt file contents
// outXmlString: output xml string.
const xslt = new Xslt();
const outXmlString = xslt.xsltProcess(
	xmlParse(xmlString),
	xmlParse(xsltString)
);
```

#### Version 0

Until version 0.11.7, use like the example below:

```js
import { xsltProcess, xmlParse } from 'xslt-processor'

// xmlString: string of xml file contents
// xsltString: string of xslt file contents
// outXmlString: output xml string.
const outXmlString = xsltProcess(
	xmlParse(xmlString),
	xmlParse(xsltString)
);
```

and to access the XPath parser:

```js
import { xpathParse } from 'xslt-processor'
```

These functions are part of `Xslt` and `XPath` classes, respectively, at version 1.x onward.

## References

- XPath Specification: http://www.w3.org/TR/1999/REC-xpath-19991116
- XSLT Specification: http://www.w3.org/TR/1999/REC-xslt-19991116
- W3C DOM Level 3 Core Specification: http://www.w3.org/TR/2004/REC-DOM-Level-3-Core-20040407/
- ECMAScript Language Specification: http://www.ecma-international.org/publications/standards/Ecma-262.htm
- Arkts Language Specification: https://gitee.com/openharmony/arkcompiler_runtime_core/releases/download/ArkTS-spec-1.2.0-alpha-20250307/arktsspecification.pdf
