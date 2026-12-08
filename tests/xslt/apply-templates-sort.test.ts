import { Xslt, XmlParser } from '../../src/index';

describe('xsl:sort inside xsl:apply-templates', () => {
  const run = async (body: string, xmlText = '<r><i n="2">b</i><i n="3">a</i><i n="1">c</i></r>') => {
    const xmlParser = new XmlParser();
    const xml = xmlParser.xmlParse(xmlText);
    const stylesheet = xmlParser.xmlParse(`<?xml version="1.0" encoding="UTF-8"?>
<xsl:stylesheet version="1.0" xmlns:xsl="http://www.w3.org/1999/XSL/Transform">
  <xsl:output method="text"/>
  <xsl:template match="/">${body}</xsl:template>
  <xsl:template match="i"><xsl:value-of select="."/></xsl:template>
</xsl:stylesheet>`);
    return new Xslt().xsltProcess(xml, stylesheet);
  };

  it('orders selected nodes by text value', async () => {
    expect(await run('<xsl:apply-templates select="r/i"><xsl:sort select="."/></xsl:apply-templates>')).toBe('abc');
  });

  it('orders selected nodes numerically and descending', async () => {
    expect(await run('<xsl:apply-templates select="r/i"><xsl:sort select="@n" data-type="number" order="descending"/></xsl:apply-templates>',
      '<r><i n="1">b</i><i n="2">a</i><i n="10">c</i></r>'
    )).toBe('cab');
  });

  it('keeps document order without xsl:sort', async () => {
    expect(await run('<xsl:apply-templates select="r/i"/>')).toBe('bac');
  });
});
