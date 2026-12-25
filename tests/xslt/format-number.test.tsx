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
});
