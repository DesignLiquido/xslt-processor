import { Xslt, XmlParser } from '../../src';

describe('xsl:copy', () => {
    const transform = (templates: string) => {
        const xmlParser = new XmlParser();
        return new Xslt().xsltProcess(
            xmlParser.xmlParse('<r a="1"><b>x</b><!--c--></r>'),
            xmlParser.xmlParse(
                `<xsl:stylesheet version="1.0" xmlns:xsl="http://www.w3.org/1999/XSL/Transform">${templates}</xsl:stylesheet>`
            )
        );
    };

    describe('with the root node as the current node', () => {
        it('gives the whole document in an identity transform that also matches the root node', async () => {
            expect(
                await transform(
                    `<xsl:template match="/ | @* | node()">
                        <xsl:copy><xsl:apply-templates select="@* | node()"/></xsl:copy>
                    </xsl:template>`
                )
            ).toBe('<r a="1"><b>x</b><!--c--></r>');
        });

        it('writes the content in its place', async () => {
            expect(
                await transform('<xsl:template match="/"><o><p/><xsl:copy>t<q/></xsl:copy>u</o></xsl:template>')
            ).toBe('<o><p/>t<q/>u</o>');
        });

        it('writes the content to a variable', async () => {
            expect(
                await transform(
                    `<xsl:variable name="v"><xsl:for-each select="/"><xsl:copy><q/></xsl:copy></xsl:for-each></xsl:variable>
                    <xsl:template match="/"><o><xsl:copy-of select="$v"/></o></xsl:template>`
                )
            ).toBe('<o><q/></o>');
        });

        it('does not use its attribute sets', async () => {
            expect(
                await transform(
                    `<xsl:attribute-set name="s"><xsl:attribute name="k">1</xsl:attribute></xsl:attribute-set>
                    <xsl:template match="/"><o><xsl:copy use-attribute-sets="s"><q/></xsl:copy></o></xsl:template>`
                )
            ).toBe('<o><q/></o>');
        });
    });

    it('creates an element for an element, and ignores the content for other nodes', async () => {
        expect(
            await transform(
                `<xsl:template match="/"><o><xsl:for-each select="r/@a | r/node() | r/b/text()">
                    <xsl:copy><q/></xsl:copy>
                </xsl:for-each></o></xsl:template>`
            )
        ).toBe('<o a="1"><b><q/></b>x<!--c--></o>');
    });
});
