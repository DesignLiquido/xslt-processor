import { Xslt, XmlParser } from '../../src';

/** `xsl:attribute` (XSLT 2.0 section 11.3). Attribute sets have their own file. */
describe('xsl:attribute', () => {
    const transform = (attribute: string, version = '2.0') => {
        const xmlParser = new XmlParser();
        return new Xslt().xsltProcess(
            xmlParser.xmlParse('<r><a>1</a><a>2</a><a>3</a></r>'),
            xmlParser.xmlParse(
                `<xsl:stylesheet version="${version}" xmlns:xsl="http://www.w3.org/1999/XSL/Transform">
                    <xsl:template match="/"><o>${attribute}</o></xsl:template>
                </xsl:stylesheet>`
            )
        );
    };

    it.each([
        ['<xsl:attribute name="k" select="r/a"/>', '1 2 3'],
        ['<xsl:attribute name="k" select="r/a" separator=", "/>', '1, 2, 3'],
        ['<xsl:attribute name="k" select="r/a" separator=""/>', '123'],
        ['<xsl:attribute name="k" select="r/a" separator="{r/a[1]}"/>', '11213'],
        ['<xsl:attribute name="k" select="(1.5, true(), \'z\')"/>', '1.5 true z'],
        ['<xsl:attribute name="k" select="()"/>', ''],
        ['<xsl:attribute name="k" separator="|"><xsl:sequence select="r/a"/></xsl:attribute>', '1|2|3'],
        ['<xsl:attribute name="k">x<xsl:value-of select="r/a[1]"/></xsl:attribute>', 'x1'],
        ['<xsl:attribute name="k" select="1"> <!-- not content --> </xsl:attribute>', '1']
    ])('%s', async (attribute, expected) => {
        expect(await transform(attribute)).toBe(`<o k="${expected}"/>`);
    });

    it('rejects both a select attribute and content', async () => {
        await expect(transform('<xsl:attribute name="k" select="1">x</xsl:attribute>')).rejects.toThrow('XTSE0840');
    });

    it('ignores select and separator in XSLT 1.0', async () => {
        const attribute = '<xsl:attribute name="k" select="r/a" separator=",">x</xsl:attribute>';
        expect(await transform(attribute, '1.0')).toBe('<o k="x"/>');
    });

    it('matches a value that is split over two lines in the document', async () => {
        const xmlParser = new XmlParser();
        const result = await new Xslt().xsltProcess(
            xmlParser.xmlParse('<r><a class="big\nred"/></r>'),
            xmlParser.xmlParse(
                `<xsl:stylesheet version="1.0" xmlns:xsl="http://www.w3.org/1999/XSL/Transform">
                    <xsl:template match="/"><o><xsl:copy-of select="r/a[@class = 'big red']"/></o></xsl:template>
                </xsl:stylesheet>`
            )
        );
        expect(result).toBe('<o><a class="big red"/></o>');
    });

    it.each([
        ['xml', '<o k="a&#10;b&#9;c"/>'],
        ['html', '<o k="a\nb\tc"></o>']
    ])('writes line breaks and tabs in the %s output method', async (method, expected) => {
        const xmlParser = new XmlParser();
        const result = await new Xslt().xsltProcess(
            xmlParser.xmlParse('<r/>'),
            xmlParser.xmlParse(
                `<xsl:stylesheet version="1.0" xmlns:xsl="http://www.w3.org/1999/XSL/Transform">
                    <xsl:output method="${method}"/>
                    <xsl:template match="/">
                        <o><xsl:attribute name="k">a&#10;b&#9;c</xsl:attribute></o>
                    </xsl:template>
                </xsl:stylesheet>`
            )
        );
        expect(result).toBe(expected);
    });
});
