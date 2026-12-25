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

        it('uses the default format, with a warning, when the prefix cannot be resolved', async () => {
            const xmlParser = new XmlParser();
            const xslt = new Xslt();
            const warnings: string[] = [];
            xslt.warningsCallback = (message) => warnings.push(message);
            const stylesheet = `<xsl:stylesheet version="1.0" xmlns:xsl="http://www.w3.org/1999/XSL/Transform" xmlns:a="urn:a">
                <xsl:decimal-format name="a:f" decimal-separator=","/>
                <xsl:template match="/"><xsl:choose>
                    <xsl:when xmlns:w="urn:a" test="format-number(1.5, '0.0', 'w:f') = '1.5'">default</xsl:when>
                </xsl:choose></xsl:template>
            </xsl:stylesheet>`;
            assert.equal(await xslt.xsltProcess(xmlParser.xmlParse('<r/>'), xmlParser.xmlParse(stylesheet)), 'default');
            assert.deepEqual(warnings, ['XSLT Warning: format-number() uses the default format: "w:f" was not found.']);
        });

        it('rejects a name that is not declared', async () => {
            await assert.rejects(run(eu + main(`format-number(1.5, '0.0', 'us')`)), /no <xsl:decimal-format> named "us"/);
            await assert.rejects(run('<xsl:decimal-format name="x:f"/>' + main(defaultCall)), /the prefix of "x:f" is not declared/);
        });

        it('uses the default format for an empty sequence in XSLT 3.0', async () => {
            assert.equal(await run(eu + main(`format-number(1.5, '0.0', ())`), {}, '3.0'), '<o>1.5</o>');
        });
    });
});
