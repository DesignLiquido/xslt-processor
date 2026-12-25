# XSLT-processor TODO

What is missing or incomplete, compared with the W3C specifications for [XSLT 1.0](https://www.w3.org/TR/xslt-10/), [XSLT 2.0](https://www.w3.org/TR/xslt20/) and [XSLT 3.0](https://www.w3.org/TR/xslt-30/).

Last checked against version 6.2.0 (December 2026), by running small stylesheets. The list is not exhaustive: a feature that is not mentioned here is not guaranteed to be complete.

Please remove an item in the same PR that implements it. What was added in each version is in the [releases](https://github.com/DesignLiquido/xslt-processor/releases).

## XSLT 1.0

### `xsl:import` and `xsl:include`

- [ ] `href` is passed to `fetchFunction` as it is written, not resolved against the location of the stylesheet that contains it.
- [ ] A literal result element as the root of the imported or included document (simplified stylesheet syntax).
- [ ] `xsl:apply-imports` does nothing when no imported template matches. It should use the built-in template.

### `xsl:output`

- [ ] These attributes have no effect: `cdata-section-elements`, `doctype-public`, `doctype-system`, `encoding`, `media-type`, `omit-xml-declaration`, `standalone`. The XML declaration is never written.
- [ ] `indent="yes"` only works when `method` is also set.
- [ ] `html` method: the content of `script` and `style` is escaped, and no `meta` element with the encoding is added to `head`.

### Other instructions

- [ ] `xsl:sort`: `case-order` and `lang` are ignored, and `order` and `data-type` are not evaluated as attribute value templates.
- [ ] `xsl:number`: `letter-value` and non-Latin numbering sequences.
- [ ] Parameters passed with `xsl:with-param` stay visible in templates called further down, as if all were tunnel parameters. A nested template should use its own default instead.
- [ ] `xsl:fallback` inside an unknown `xsl:*` instruction only runs when the stylesheet version is not 1.0, 2.0 or 3.0. In versions 2.0 and 3.0, the unknown instruction is an error.

### XPath 1.0 and source documents

- [ ] Only the internal DTD subset is read, for `id()` and `unparsed-entity-uri()`. Its default attribute values and the entities it declares, such as `&name;`, are not used.
- [ ] `unparsed-entity-uri()` gives the URI as it is written, not resolved against the location of the document.
- [ ] A `node()` template used for the whole document, as in an identity transform, only processes the first node: a comment or processing instruction before the document element hides the rest, and the ones after it are lost.

## XSLT 2.0

### Missing instructions and declarations

- [ ] `xsl:next-match`
- [ ] `xsl:character-map` and `xsl:output-character`
- [ ] `xsl:import-schema`, and schema awareness in general

### Incomplete instructions

- [ ] Sequences of atomic values:
  - `xsl:for-each` runs once per value, but `.` is empty;
  - `xsl:for-each-group` does not group them;
  - `xsl:sequence` and `xsl:copy-of` write empty `<element/>` elements for a sequence of more than one value.
- [ ] `xsl:for-each-group`: `xsl:sort` is ignored.
- [ ] `xsl:function`: functions with the same name and a different number of parameters are not told apart.
- [ ] `xsl:attribute`, `xsl:comment`, `xsl:processing-instruction` and `xsl:message`: `select` is ignored. So is `separator` on `xsl:attribute`.
- [ ] `xsl:copy-of`: `copy-namespaces`.
- [ ] `xsl:key`: a sequence constructor instead of `use`.
- [ ] `xsl:number`: `select`, `ordinal`, and formats in words (`w`, `W`, `Ww`).
- [ ] `xsl:param`: `required="yes"` is not enforced.
- [ ] `xsl:variable`: `as` neither converts nor checks the value.
- [ ] `xsl:output`: `byte-order-mark`, `normalization-form`, `use-character-maps`, and the XHTML rules of `method="xhtml"`.
- [ ] `use-when` is ignored.

### Modes

- [ ] More than one mode in `mode` of `xsl:template`.
- [ ] `#current` and `#default` in `xsl:apply-templates`.
- [ ] `mode="#all"` in `xsl:template` does not match when `xsl:apply-templates` has no mode.

### XPath 2.0 operators

- [ ] Node comparisons `<<` and `>>`.
- [ ] References to constructor functions, such as `xs:integer#1`, are not found.
- [ ] A predicate right after `.`, such as `.[. > 1]`, does not parse.
- [ ] `some` and `every` give a wrong result when they go through nodes and compare them with `=`, `<`, etc. Value comparisons (`eq`, `lt`, etc.) work.
- [ ] Name tests with any namespace, such as `*:name`.

### XPath 2.0 functions

These are already written in the [XPath library](https://github.com/DesignLiquido/xpath), but cannot be called from a stylesheet because they are not registered. They are a good first contribution:

- [ ] `codepoints-to-string()`, `string-to-codepoints()`, `compare()`, `normalize-unicode()`
- [ ] `index-of()`, `deep-equal()`
- [ ] `doc()`, `doc-available()`, `collection()`
- [ ] `error()`

These are missing:

- [ ] `unparsed-text()`, `unparsed-text-available()`
- [ ] `type-available()`, `trace()`, `dateTime()`, `codepoint-equal()`, `default-collation()`, `static-base-uri()`, `idref()`

These are incomplete:

- [ ] `matches()` ignores its flags.
- [ ] `format-date()`, `format-time()` and `format-dateTime()` write ordinals and numbers in words only in English, and ignore their last argument, the place.
- [ ] Regular expressions follow JavaScript syntax, so XSD classes such as `\i` and `\c` don't work.
- [ ] `xs:QName` does not see the prefixes declared below the root of the stylesheet, and an unknown prefix is not an error. `QName()` and `resolve-QName()` give strings, such as `{uri}name`, that can't be compared with `xs:QName` values.
- [ ] `max()` and `min()` compare strings as numbers if all of them are numbers: `max(('9', '10'))` gives `10`, not `9`. Text that is not a number gives `NaN` in `sum()` and `avg()`, instead of an error.
- [ ] `element-available()` and `function-available()` return `false` for most XSLT 2.0+ instructions and XPath 2.0+ functions that do work.

## XSLT 3.0

### Missing instructions and declarations

- [ ] `xsl:break`
- [ ] `xsl:where-populated`
- [ ] `xsl:source-document`
- [ ] `xsl:assert`
- [ ] `xsl:map` and `xsl:map-entry`
- [ ] The `xsl:initial-template` entry point

### Incomplete instructions

- [ ] `xsl:accumulator`: declarations are accepted, but the rules never run, and `accumulator-before()` and `accumulator-after()` don't exist.
- [ ] `xsl:iterate`: `xsl:next-iteration` has to be a direct child, and cannot be inside `xsl:choose` or `xsl:if`.
- [ ] `xsl:iterate`: `position()` and `last()` are always 1.
- [ ] `xsl:try`: the `select` attribute, and the `$err:*` variables in `xsl:catch`.
- [ ] `xsl:evaluate`: `xsl:with-param`.
- [ ] `xsl:on-empty` and `xsl:on-non-empty` only work inside `xsl:for-each`, `xsl:for-each-group` and `xsl:apply-templates`, not inside elements.
- [ ] `xsl:mode`: `on-no-match` is ignored.
- [ ] `xsl:copy`: `select`.
- [ ] `xsl:for-each-group`: `composite`.
- [ ] `xsl:output`: `html-version`. The HTML5 doctype is not written.
- [ ] Patterns that match atomic values, such as `.[. instance of xs:integer]`.
- [ ] Static parameters and shadow attributes (`_select`).

### Packages

- [ ] `xsl:use-package` is only accepted inside `xsl:package`, not inside `xsl:stylesheet`.
- [ ] `match` templates without a name are not found through a used package, and cannot be overridden.
- [ ] Variables of a used package are not visible in templates.
- [ ] `xsl:override` of a named template has no effect: the original template runs. If the package exposes it with `component="*"`, the override is an error ("component not found").

### Streaming

Documents are always loaded whole into memory.

- [ ] `xsl:stream` runs its content, but with the outer context item instead of the selected node.
- [ ] `xsl:fork` produces no output.
- [ ] `xsl:merge` processes one source after the other, without merging by key. `current-merge-group()` and `current-merge-key()` are missing.
- [ ] `copy-of()` and `snapshot()` functions.

### XPath 3.0 and 3.1

- [ ] Partial function application, such as `concat(?, 'b')`.
- [ ] `parse-xml()`, `parse-xml-fragment()`, `json-doc()`, `unparsed-text-lines()`
- [ ] `function-lookup()`, `transform()`, `random-number-generator()`
- [ ] `contains-token()`, `collation-key()`, `parse-ietf-date()`
- [ ] `map:find()`, `array:for-each-pair()`
- [ ] `serialize()` works for maps and arrays, but not for nodes.
- [ ] `format-integer()` ignores zero padding and grouping, such as `0001` and `#,##0`.
- [ ] `round()` ignores the precision argument.

## Notes for contributors

- Run the tests with `yarn test`. New tests go in the existing file for the feature, under `tests/`, not in a file per issue.
- The XPath engine is a Git submodule at `src/xpath/lib`, with [its own repository](https://github.com/DesignLiquido/xpath).
