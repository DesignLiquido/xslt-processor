# XSLT-processor TODO

What is missing or incomplete, compared with the W3C specifications for [XSLT 1.0](https://www.w3.org/TR/xslt-10/), [XSLT 2.0](https://www.w3.org/TR/xslt20/) and [XSLT 3.0](https://www.w3.org/TR/xslt-30/).

Last checked against version 6.2.0 (December 2026), by running small stylesheets. The list is not exhaustive: a feature that is not mentioned here is not guaranteed to be complete.

Please remove an item in the same PR that implements it. What was added in each version is in the [releases](https://github.com/DesignLiquido/xslt-processor/releases).

## XSLT 1.0

### `xsl:output`

- [ ] The XML declaration is only written with `omit-xml-declaration="no"` or `standalone`. The standard says to write it by default.

### XPath 1.0 and source documents

- [ ] Only the internal DTD subset is read. External subsets, external entities and parameter entities are not used.

## XSLT 2.0

### Missing instructions and declarations

- [ ] `xsl:import-schema`, and schema awareness in general

### Incomplete instructions

- [ ] `xsl:copy` and `xsl:copy-of` only copy the namespaces declared on the copied elements, not those declared on their ancestors, unless the name of an element or an attribute uses them.
- [ ] An element in no namespace that is written inside one with a default namespace needs `xmlns=""`, which is not added. With `<a xmlns="urn:x"><xsl:copy-of select="b"/></a>`, `b` ends up in `urn:x` when the output is parsed.
- [ ] `xsl:element` and `xsl:attribute` only give a warning for a prefix that is not declared, not the errors `XTDE0830` and `XTDE0860`.
- [ ] `xsl:namespace-alias` doesn't change the prefixes of attributes.
- [ ] `key()` compares all values as strings, compares the name of the key without resolving its prefix, and gives nothing for a name that doesn't exist, instead of failing with `XTDE1260`. If the context item is not a node, it uses the source document instead of failing with `XTDE1270`.
- [ ] `xsl:number` writes ordinals and numbers in words only in English, and writes a negative `value`, or one that is not a number, instead of failing with `XTDE0980`.
- [ ] `as` accepts values that the standard rejects: a string or a number is converted to any atomic type, not only values from nodes, and the types of the keys and members of maps and arrays are not checked.
- [ ] `xsl:function`: the context item of the caller is visible inside, which the standard doesn't allow.
- [ ] `xsl:output` with a `name` changes the main result, as if it had no name, and the `format` of `xsl:result-document` is ignored.
- [ ] `xsl:output`: `byte-order-mark`, `normalization-form`, and the XHTML rules of `method="xhtml"`.
- [ ] `document('')` doesn't have the elements that `use-when` leaves out, and `use-when` accepts paths, which find nothing, instead of failing because there is no context item.

### XPath 2.0 operators

- [ ] Node comparisons `<<` and `>>`.
- [ ] References to constructor functions, such as `xs:integer#1`, are not found.
- [ ] An element name that is an XPath keyword does not parse at the start of a path, as in `to/x` and `/map`. After another step, as in `a/to`, it does.
- [ ] Name tests with any namespace, such as `*:name`.

### XPath 2.0 functions

These are incomplete:

- [ ] `format-date()`, `format-time()` and `format-dateTime()` write ordinals and numbers in words only in English, and ignore their last argument, the place.
- [ ] Values of nodes without a type (`xs:untypedAtomic`) can't be told apart from strings once they are atomized, as in `data(@x)`. So `max()` and `min()` compare strings as numbers if all of them are numbers: `max(('9', '10'))` gives `10`, not `9`, and `sum()` and `avg()` accept such strings.

## XSLT 3.0

### Missing instructions and declarations

- [ ] `xsl:source-document`
- [ ] The `xsl:initial-template` entry point

### Incomplete instructions

- [ ] `xsl:accumulator`: declarations are accepted, but the rules never run, and `accumulator-before()` and `accumulator-after()` don't exist.
- [ ] `xsl:try`: the `select` attribute, text written directly inside it, and the `$err:*` variables in `xsl:catch`.
- [ ] `xsl:evaluate`: `xsl:with-param`.
- [ ] `xsl:on-empty` and `xsl:on-non-empty` directly inside `xsl:for-each` and `xsl:for-each-group` don't follow the standard: they depend on the selection, not on what each item writes, and `xsl:on-non-empty` replaces the rest of the content. The standard doesn't allow them inside `xsl:apply-templates`.
- [ ] `xsl:mode`: `on-multiple-match` and `warning-on-no-match` are ignored, and `xsl:package` doesn't accept a declaration without `name`.
- [ ] `default-mode` is ignored: `#default` is always the unnamed mode.
- [ ] `xsl:copy`: `select`.
- [ ] `xsl:for-each-group` and `xsl:key`: `composite`.
- [ ] `xsl:number`: `start-at`.
- [ ] `xsl:output`: `html-version`. The HTML5 doctype is not written.
- [ ] Character maps are not used by the `json` output method.
- [ ] Shadow attributes (`_select`). Static parameters and variables are only checked by `use-when`: declaring one twice with different values, or without `select`, is not an error.

### Packages

- [ ] Functions of a used package with the same name and a different number of parameters are not told apart.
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
