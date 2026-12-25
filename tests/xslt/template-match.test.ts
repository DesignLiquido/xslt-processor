import { Xslt, XmlParser } from '../../src/index';

describe('xsl:template match patterns', () => {
    let xslt: Xslt;
    let xmlParser: XmlParser;

    beforeEach(() => {
        xslt = new Xslt();
        xmlParser = new XmlParser();
    });

    it('matches //message when nested under a child element', async () => {
        const xml = xmlParser.xmlParse('<page><child><message>Hello World.</message></child></page>');
        const stylesheet = xmlParser.xmlParse(`<xsl:stylesheet version="1.0" xmlns:xsl="http://www.w3.org/1999/XSL/Transform">
    <xsl:template match="//message">
        <div><xsl:value-of select="."/></div>
    </xsl:template>
</xsl:stylesheet>`);
        const result = await xslt.xsltProcess(xml, stylesheet);
        expect(result).toBe('<div>Hello World.</div>');
    });

    it('matches with explicit absolute path /page/child/message', async () => {
        const xml = xmlParser.xmlParse('<page><child><message>Hello World.</message></child></page>');
        const stylesheet = xmlParser.xmlParse(`<xsl:stylesheet version="1.0" xmlns:xsl="http://www.w3.org/1999/XSL/Transform">
    <xsl:template match="/page/child/message">
        <div><xsl:value-of select="."/></div>
    </xsl:template>
</xsl:stylesheet>`);
        const result = await xslt.xsltProcess(xml, stylesheet);
        expect(result).toBe('<div>Hello World.</div>');
    });

    it('matches //message when element is a direct child of root', async () => {
        const xml = xmlParser.xmlParse('<page><message>Hello World.</message></page>');
        const stylesheet = xmlParser.xmlParse(`<xsl:stylesheet version="1.0" xmlns:xsl="http://www.w3.org/1999/XSL/Transform">
    <xsl:template match="//message">
        <div><xsl:value-of select="."/></div>
    </xsl:template>
</xsl:stylesheet>`);
        const result = await xslt.xsltProcess(xml, stylesheet);
        expect(result).toBe('<div>Hello World.</div>');
    });

    it('matches id() patterns', async () => {
        const xmlParser = new XmlParser();
        const stylesheet = xmlParser.xmlParse(`<xsl:stylesheet version="1.0" xmlns:xsl="http://www.w3.org/1999/XSL/Transform">
            <xsl:output method="text"/>
            <xsl:template match="/"><xsl:apply-templates select="//i | //q"/></xsl:template>
            <xsl:template match="i">i</xsl:template>
            <xsl:template match="q">q</xsl:template>
            <xsl:template match="id('b')">I</xsl:template>
            <xsl:template match="id('b')/q">Q</xsl:template>
        </xsl:stylesheet>`);
        const document = xmlParser.xmlParse('<r><i xml:id="a"><q/></i><i xml:id="b"><q/></i></r>');

        expect(await new Xslt().xsltProcess(document, stylesheet)).toBe('iqIQ');
    });
});
