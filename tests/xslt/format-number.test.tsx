import assert from 'assert';

import { Xslt } from '../../src/xslt';
import { XmlParser } from '../../src/dom';

describe('format-number', () => {
    it('applies XSLT picture formatting instead of locale formatting (issue #199)', async () => {
        const xmlString = '<root/>';

        const xsltString = `<?xml version="1.0"?>
<xsl:stylesheet version="1.0" xmlns:xsl="http://www.w3.org/1999/XSL/Transform">
  <xsl:template match="/">
    <html><body>
      <xsl:value-of select='format-number(500100, "#")'/><br/>
      <xsl:value-of select='format-number(500100, "0")'/><br/>
      <xsl:value-of select='format-number(500100, "#.00")'/><br/>
      <xsl:value-of select='format-number(500100, "#.0")'/><br/>
      <xsl:value-of select='format-number(500100, "###,###.00")'/><br/>
      <xsl:value-of select='format-number(0.23456, "#%")'/>
    </body></html>
  </xsl:template>
</xsl:stylesheet>`;

        const xsltClass = new Xslt();
        const xmlParser = new XmlParser();
        const xml = xmlParser.xmlParse(xmlString);
        const xslt = xmlParser.xmlParse(xsltString);

        const result = await xsltClass.xsltProcess(xml, xslt);

        const normalizedResult = result.replace(/<br\s*\/?\s*>/g, '<br>');

        assert(normalizedResult.includes('500100<br>500100<br>500100.00<br>500100.0<br>500,100.00<br>23%'));
        assert(!result.includes('500.100'));
        assert(!result.includes('0,235'));
    });

    describe('argument conversion (XSLT 1.0 §12.3 / XPath 1.0 §4.2, §4.4)', () => {
        const xmlString = `<root attr="42.5" fmt="0.000">
  <price>12.5</price>
  <price>99</price>
  <nested>1<b>2</b>.5</nested>
  <commented>12<!--note-->.5</commented>
  <cdata><![CDATA[12.5]]></cdata>
  <empty/>
</root>`;

        const run = async (expr: string, version = '1.0') => {
            const xmlParser = new XmlParser();
            const stylesheet = `<xsl:stylesheet version="${version}" xmlns:xsl="http://www.w3.org/1999/XSL/Transform">
  <xsl:output method="text"/>
  <xsl:template match="/"><xsl:value-of select="${expr}"/></xsl:template>
</xsl:stylesheet>`;
            return new Xslt().xsltProcess(
                xmlParser.xmlParse(xmlString),
                xmlParser.xmlParse(stylesheet)
            );
        };

        it('converts element, attribute, text, nested, comment, and CDATA node-sets to numbers', async () => {
            assert.equal(await run("format-number(root/price, '0.00')"), '12.50');
            assert.equal(await run("format-number(root/@attr, '0.00')"), '42.50');
            assert.equal(await run("format-number(root/price/text(), '0.00')"), '12.50');
            assert.equal(await run("format-number(root/nested, '0.00')"), '12.50');
            assert.equal(await run("format-number(root/commented, '0.00')"), '12.50');
            assert.equal(await run("format-number(root/cdata, '0.00')"), '12.50');
        });

        it('uses the first node in document order for multi-node node-sets', async () => {
            assert.equal(await run("format-number(root/price[2] | root/price[1], '0.00')"), '12.50');
        });

        it('converts a node-set format pattern to its string-value', async () => {
            assert.equal(await run('format-number(12.5, root/@fmt)'), '12.500');
            assert.equal(await run('format-number(root/price, root/@fmt)'), '12.500');
        });

        it('returns NaN for empty node-sets, empty elements, and non-XPath numeric strings', async () => {
            assert.equal(await run("format-number(root/missing, '0.00')"), 'NaN');
            assert.equal(await run("format-number(root/empty, '0.00')"), 'NaN');
            assert.equal(await run("format-number('', '0.00')"), 'NaN');
            assert.equal(await run("format-number('   ', '0.00')"), 'NaN');
            assert.equal(await run("format-number('0x10', '0')"), 'NaN');
            assert.equal(await run("format-number('Infinity', '0')"), 'NaN');
            assert.equal(await run("format-number('+5', '0')"), 'NaN');
        });

        it('preserves valid numeric, string, boolean, and infinity inputs', async () => {
            assert.equal(await run("format-number(' 12.5 ', '0.00')"), '12.50');
            assert.equal(await run("format-number(-3.5, '0.00')"), '-3.50');
            assert.equal(await run("format-number(1 div 0, '0')"), 'Infinity');
            assert.equal(await run("format-number(-1 div 0, '0')"), '-Infinity');
            assert.equal(await run("format-number(true(), '0')"), '1');
            assert.equal(await run("format-number(false(), '0')"), '0');
            assert.equal(await run("format-number('1e2', '0')", '2.0'), '100');
            assert.equal(await run("format-number('INF', '0')", '2.0'), 'Infinity');
            assert.equal(await run("format-number('-INF', '0')", '2.0'), '-Infinity');
            assert.equal(await run("format-number(for $x in 1 return 1 div 0, '0')", '2.0'), 'Infinity');
            assert.equal(await run("format-number(for $x in 1 return -1 div 0, '0')", '2.0'), '-Infinity');
        });

        it('does not trim non-XML whitespace such as NBSP when parsing numbers', async () => {
            assert.equal(await run("format-number('\u00A012', '0')"), 'NaN');
        });
    });

    describe('xsl:decimal-format', () => {
        const eu = '<xsl:decimal-format name="eu" decimal-separator="," grouping-separator="."/>';
        const euCall = `format-number(1234.5, '#.##0,00', 'eu')`;
        const defaultCall = `format-number(1234.5, '#,##0.00')`;

        const main = (...selects: string[]) => `<xsl:template match="/"><o>` +
            selects.map((select) => `<xsl:value-of select="${select}"/>`).join('|') +
            `</o></xsl:template>`;

        const run = async (body: string, files: Record<string, string> = {}, version = '1.0') => {
            const stylesheet = (content: string) =>
                `<xsl:stylesheet version="${version}" xmlns:xsl="http://www.w3.org/1999/XSL/Transform" xmlns:a="urn:a" xmlns:b="urn:b" exclude-result-prefixes="a b">${content}</xsl:stylesheet>`;
            const xmlParser = new XmlParser();
            const xslt = new Xslt({ fetchFunction: async (uri) => stylesheet(files[uri]) });
            const xml = xmlParser.xmlParse('<root format="eu"><item/><item/></root>');
            return await xslt.xsltProcess(xml, xmlParser.xmlParse(stylesheet(body)));
        };

        it('uses a named format only when it is selected', async () => {
            assert.equal(await run(eu + main(defaultCall, euCall)), '<o>1,234.50|1.234,50</o>');
        });

        it('finds formats declared after the template', async () => {
            assert.equal(await run(main(defaultCall, euCall) + eu), '<o>1,234.50|1.234,50</o>');
        });

        it('keeps named formats apart from each other and from the declared default', async () => {
            const formats = eu + '<xsl:decimal-format decimal-separator="!" NaN="none"/><xsl:decimal-format name="us"/>';
            assert.equal(
                await run(formats + main(
                    `format-number(1.5, '0!00')`, euCall, `format-number(1234.5, '#,##0.00', 'us')`,
                    `format-number('x', '0')`, `format-number('x', '0', 'us')`
                )),
                '<o>1!50|1.234,50|1,234.50|none|NaN</o>'
            );
        });

        it('selects the format in nested contexts, with a computed name', async () => {
            const template = `<xsl:template match="/"><o><xsl:for-each select="root/item">` +
                `<xsl:value-of select="format-number(1.5, '0,00', ../@format)"/>;</xsl:for-each></o></xsl:template>`;
            assert.equal(await run(eu + template), '<o>1,50;1,50;</o>');
        });

        it('uses formats of imported and included stylesheets', async () => {
            const files = { 'imported.xsl': eu, 'included.xsl': '<xsl:decimal-format name="ch" grouping-separator="_"/>' };
            assert.equal(
                await run(
                    '<xsl:import href="imported.xsl"/><xsl:include href="included.xsl"/>' +
                    main(defaultCall, euCall, `format-number(1234.5, '#_##0.00', 'ch')`),
                    files
                ),
                '<o>1,234.50|1.234,50|1_234.50</o>'
            );
        });

        it('compares prefixed names by namespace', async () => {
            const formats = '<xsl:decimal-format name="a:f" decimal-separator=","/><xsl:decimal-format name="b:f" decimal-separator="!"/>' +
                '<xsl:decimal-format xmlns:c="urn:a" name="c:g" decimal-separator="_"/>';
            assert.equal(
                await run(formats + main(
                    `format-number(1.5, '0,0', 'a:f')`, `format-number(1.5, '0!0', 'b:f')`, `format-number(1.5, '0_0', 'a:g')`
                )),
                '<o>1,5|1!5|1_5</o>'
            );
        });

        it('is available to keys declared before it, also in an imported stylesheet', async () => {
            const key = (name: string) => `<xsl:key name="${name}" match="item" use="format-number(1.5, '0,00', 'eu')"/>`;
            assert.equal(
                await run(
                    '<xsl:import href="key.xsl"/>' + key('k') + eu +
                    main(`count(key('k', '1,50'))`, `count(key('imported', '1,50'))`),
                    { 'key.xsl': key('imported') }
                ),
                '<o>2|2</o>'
            );
        });

        it('uses the declaration with the highest import precedence', async () => {
            const files = { 'imported.xsl': '<xsl:decimal-format name="eu" decimal-separator="!"/>' };
            assert.equal(await run('<xsl:import href="imported.xsl"/>' + eu + main(euCall), files), '<o>1.234,50</o>');
        });

        it('finds prefixes declared below the root of the stylesheet', async () => {
            const format = '<xsl:decimal-format name="a:f" decimal-separator=","/>';
            assert.equal(
                await run(format + `<xsl:template match="/" xmlns:t="urn:a"><xsl:value-of select="format-number(1.5, '0,0', 't:f')"/>|` +
                    `<xsl:value-of xmlns:v="urn:a" select="format-number(1.5, '0,0', 'v:f')"/></xsl:template>`),
                '1,5|1,5'
            );
        });

        it('finds the prefixes of a text value template around it, not in the element before it', async () => {
            const formats = '<xsl:decimal-format name="a:f" decimal-separator=","/><xsl:decimal-format name="b:f" decimal-separator="!"/>';
            const template = `<xsl:template match="/" expand-text="yes"><o><xsl:text xmlns:a="urn:b">-</xsl:text>` +
                `{format-number(1.5, '0,0', 'a:f')}</o></xsl:template>`;
            assert.equal(await run(formats + template, {}, '3.0'), '<o>-1,5</o>');
        });

        it('finds a prefix that has another namespace in an imported stylesheet', async () => {
            const imported = `<xsl:stylesheet version="2.0" xmlns:xsl="http://www.w3.org/1999/XSL/Transform" xmlns:a="urn:other" xmlns:fn="urn:fn">
                <xsl:decimal-format name="a:f" decimal-separator="!"/>
                <xsl:template name="imported"><xsl:value-of select="format-number(1.5, '0!0', 'a:f')"/></xsl:template>
                <xsl:function name="fn:format"><xsl:sequence select="format-number(2.5, '0!0', 'a:f')"/></xsl:function>
            </xsl:stylesheet>`;
            const xmlParser = new XmlParser();
            const xslt = new Xslt({ fetchFunction: async () => imported });
            const stylesheet = `<xsl:stylesheet version="2.0" xmlns:xsl="http://www.w3.org/1999/XSL/Transform" xmlns:a="urn:a" xmlns:fn="urn:fn">
                <xsl:import href="imported.xsl"/>
                <xsl:decimal-format name="a:f" decimal-separator=","/>
                <xsl:template match="/"><xsl:value-of select="format-number(1.5, '0,0', 'a:f')"/>|<xsl:call-template name="imported"/>|<xsl:value-of select="fn:format()"/></xsl:template>
            </xsl:stylesheet>`;
            assert.equal(await xslt.xsltProcess(xmlParser.xmlParse('<r/>'), xmlParser.xmlParse(stylesheet)), '1,5|1!5|2!5');
        });

        it('finds the formats of a used package from its templates', async () => {
            const xmlParser = new XmlParser();
            const xslt = new Xslt();
            const pkg = (name: string, content: string) => xmlParser.xmlParse(
                `<xsl:package version="3.0" name="${name}" package-version="1.0" xmlns:xsl="http://www.w3.org/1999/XSL/Transform">${content}</xsl:package>`
            );
            xslt.setPackageLoader(async () => pkg('library', eu +
                '<xsl:expose component="template" names="*" visibility="public"/>' +
                `<xsl:template match="item" name="item"><xsl:value-of select="${euCall}"/></xsl:template>`
            ));
            const main = pkg('main', '<xsl:use-package name="library" package-version="1.0"><xsl:accept component="template" names="*" visibility="public"/></xsl:use-package>' +
                '<xsl:template match="/"><o><xsl:apply-templates select="root/item"/></o></xsl:template>');
            assert.equal(await xslt.xsltProcess(xmlParser.xmlParse('<root><item/></root>'), main), '<o>1.234,50</o>');
        });

        it('finds the formats of a used package from the match patterns of its templates', async () => {
            const xmlParser = new XmlParser();
            const xslt = new Xslt();
            const pkg = (name: string, content: string) => xmlParser.xmlParse(
                `<xsl:package version="3.0" name="${name}" package-version="1.0" xmlns:xsl="http://www.w3.org/1999/XSL/Transform">${content}</xsl:package>`
            );
            xslt.setPackageLoader(async () => pkg('library', eu +
                '<xsl:expose component="template" names="*" visibility="public"/>' +
                `<xsl:template match="item[format-number(., '0,0', 'eu') = '1,5']" name="item">found</xsl:template>`
            ));
            const main = pkg('main', '<xsl:use-package name="library" package-version="1.0"><xsl:accept component="template" names="*" visibility="public"/></xsl:use-package>' +
                '<xsl:template match="/"><o><xsl:apply-templates select="root/item"/></o></xsl:template>');
            const xml = xmlParser.xmlParse('<root><item>1.5</item></root>');
            assert.equal(await xslt.xsltProcess(xml, main), '<o>found</o>');
            assert.equal(await xslt.xsltProcess(xml, main), '<o>found</o>');
        });

        it('finds the formats of a used package from its variables', async () => {
            const xmlParser = new XmlParser();
            const xslt = new Xslt();
            const pkg = (name: string, content: string) => xmlParser.xmlParse(
                `<xsl:package version="3.0" name="${name}" package-version="1.0" xmlns:xsl="http://www.w3.org/1999/XSL/Transform">${content}</xsl:package>`
            );
            xslt.setPackageLoader(async () => pkg('library', eu +
                '<xsl:expose component="variable" names="price" visibility="public"/>' +
                `<xsl:variable name="price" select="${euCall}"/>`
            ));
            const main = (formats: string, call: string) => pkg('main', '<xsl:use-package name="library" package-version="1.0"><xsl:accept component="variable" names="price" visibility="public"/></xsl:use-package>' +
                formats + `<xsl:template match="/"><o><xsl:value-of select="$price"/>|<xsl:value-of select="${call}"/></o></xsl:template>`);
            const xml = xmlParser.xmlParse('<root/>');
            assert.equal(await xslt.xsltProcess(xml, main('', defaultCall)), '<o>1.234,50|1,234.50</o>');
            assert.equal(
                await xslt.xsltProcess(xml, main('<xsl:decimal-format name="eu" decimal-separator="!"/>', `format-number(1.5, '0!0', 'eu')`)),
                '<o>1.234,50|1!5</o>'
            );
        });

        describe('with a prefix declared on the element with the expression', () => {
            const format = '<xsl:decimal-format name="a:f" decimal-separator=","/>';
            const call = `format-number(1.5, '0,0', 'w:f')`;

            it('works in xsl:with-param', async () => {
                assert.equal(
                    await run(format + '<xsl:template name="t"><xsl:param name="p"/><o><xsl:value-of select="$p"/></o></xsl:template>' +
                        `<xsl:template match="/"><xsl:call-template name="t"><xsl:with-param xmlns:w="urn:a" name="p" select="${call}"/></xsl:call-template></xsl:template>`),
                    '<o>1,5</o>'
                );
            });

            it('works in xsl:sequence, in a function', async () => {
                assert.equal(
                    await run(format + `<xsl:function name="b:f"><xsl:sequence xmlns:w="urn:a" select="${call}"/></xsl:function>` + main('b:f()'), {}, '2.0'),
                    '<o>1,5</o>'
                );
            });

            it('works in xsl:when', async () => {
                assert.equal(
                    await run(format + `<xsl:template match="/"><o><xsl:choose><xsl:when xmlns:w="urn:a" test="${call} = '1,5'">yes</xsl:when>` +
                        '<xsl:otherwise>no</xsl:otherwise></xsl:choose></o></xsl:template>'),
                    '<o>yes</o>'
                );
            });

            it('works in match patterns, also in an imported stylesheet', async () => {
                const template = `<xsl:template xmlns:w="urn:a" match="item[${call} = '1,5']">yes</xsl:template>`;
                const root = '<xsl:template match="/"><o><xsl:apply-templates select="root/item"/></o></xsl:template>';
                assert.equal(await run(format + template + root), '<o>yesyes</o>');
                assert.equal(
                    await run('<xsl:import href="imported.xsl"/>' + root, { 'imported.xsl': format + template }),
                    '<o>yesyes</o>'
                );
            });
        });

        it('accepts names with a namespace URI (XSLT 3.0)', async () => {
            assert.equal(
                await run('<xsl:decimal-format name="a:f" decimal-separator=","/>' + main(`format-number(1.5, '0,0', 'Q{urn:a}f')`), {}, '3.0'),
                '<o>1,5</o>'
            );
            assert.equal(await run(eu + main(`format-number(1.5, '0,0', 'Q{}eu')`), {}, '3.0'), '<o>1,5</o>');
            assert.equal(
                await run('<xsl:decimal-format name="Q{urn:a}f" decimal-separator=","/>' + main(`format-number(1.5, '0,0', 'a:f')`), {}, '3.0'),
                '<o>1,5</o>'
            );
        });

        it('forgets the formats when the same Xslt instance runs another stylesheet', async () => {
            const xmlParser = new XmlParser();
            const xslt = new Xslt();
            const process = (body: string) => xslt.xsltProcess(xmlParser.xmlParse('<r/>'), xmlParser.xmlParse(
                `<xsl:stylesheet version="1.0" xmlns:xsl="http://www.w3.org/1999/XSL/Transform">${body}</xsl:stylesheet>`
            ));
            const minus = `format-number(-1.5, '0.0')`;
            assert.equal(await process(eu + '<xsl:decimal-format minus-sign="~"/>' + main(minus, euCall)), '<o>~1.5|1.234,50</o>');
            assert.equal(await process('<xsl:decimal-format NaN="none"/>' + main(minus)), '<o>-1.5</o>');
            await assert.rejects(process(main(euCall)), /no <xsl:decimal-format> named "eu"/);
        });

        it('rejects a name that is not declared', async () => {
            await assert.rejects(run(eu + main(`format-number(1.5, '0.0', 'us')`)), /no <xsl:decimal-format> named "us"/);
            await assert.rejects(run(eu + main(`format-number(1.5, '0.0', 'a:us')`)), /no <xsl:decimal-format> named "a:us"/);
        });

        it('rejects a name without a prefix for a format with a namespace', async () => {
            await assert.rejects(run('<xsl:decimal-format name="a:f"/>' + main(`format-number(1.5, '0.0', 'f')`)), /named "f"/);
        });

        it('uses the default format for an empty sequence in XSLT 3.0', async () => {
            assert.equal(await run(eu + main(`format-number(1.5, '0.0', ())`), {}, '3.0'), '<o>1.5</o>');
        });
    });
});
