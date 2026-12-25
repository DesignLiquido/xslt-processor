import { Xslt, XmlParser } from '../../src';

describe('xsl:comment', () => {
    const transform = (comment: string, version = '2.0') => {
        const xmlParser = new XmlParser();
        return new Xslt().xsltProcess(
            xmlParser.xmlParse('<r><a>1</a><a>2</a></r>'),
            xmlParser.xmlParse(
                `<xsl:stylesheet version="${version}" xmlns:xsl="http://www.w3.org/1999/XSL/Transform">
                    <xsl:template match="/"><o>${comment}</o></xsl:template>
                </xsl:stylesheet>`
            )
        );
    };

    it('takes the text from the content', async () => {
        expect(await transform('<xsl:comment>x<xsl:value-of select="r/a[2]"/></xsl:comment>', '1.0')).toBe(
            '<o><!--x2--></o>'
        );
    });

    it('takes the text from select', async () => {
        expect(await transform('<xsl:comment select="r/a"/>')).toBe('<o><!--1 2--></o>');
    });

    it('rejects both a select attribute and content', async () => {
        await expect(transform('<xsl:comment select="1">x</xsl:comment>')).rejects.toThrow('XTSE0940');
    });

    it.each([
        ['a--b', 'a- -b'],
        ['a---', 'a- - - '],
        ['a--&gt;&lt;b/&gt;', 'a- -><b/>'],
        ['a-b', 'a-b']
    ])('cannot be ended by its text: %s', async (text, expected) => {
        expect(await transform(`<xsl:comment>${text}</xsl:comment>`, '1.0')).toBe(`<o><!--${expected}--></o>`);
    });
});
