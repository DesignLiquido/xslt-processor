import { Xslt } from '../../src/xslt';
import { XmlParser } from '../../src/dom';

describe('Attribute value templates', () => {
    const transform = async (attributes: string, version = '1.0'): Promise<string> => {
        const xmlParser = new XmlParser();
        const xsltText = `<xsl:stylesheet version="${version}" xmlns:xsl="http://www.w3.org/1999/XSL/Transform">
            <xsl:template match="/"><o ${attributes}/></xsl:template>
        </xsl:stylesheet>`;
        return new Xslt().xsltProcess(xmlParser.xmlParse('<r a="1" b="2"/>'), xmlParser.xmlParse(xsltText));
    };

    it('evaluates expressions in braces', async () => {
        expect(await transform('x="{r/@a}-{r/@b}"')).toBe('<o x="1-2"/>');
    });

    it('treats doubled braces as literal braces', async () => {
        expect(await transform('x="{r/@a}{{lit}}"')).toBe('<o x="1{lit}"/>');
        expect(await transform('x="a}}b"')).toBe('<o x="a}b"/>');
    });

    it('does not end an expression at a brace inside a string literal', async () => {
        expect(await transform(`x="{concat('{', r/@a, '}')}"`)).toBe('<o x="{1}"/>');
    });

    it('matches the braces of an expression in pairs', async () => {
        expect(await transform(`x="{map:get(map{'a': 5}, 'a')}"`, '3.0')).toBe('<o x="5"/>');
        expect(await transform(`x="{map:get(map{'a': '}'}, 'a')}-{r/@b}"`, '3.0')).toBe('<o x="}-2"/>');
    });

    it('keeps unmatched braces as they are', async () => {
        expect(await transform('x="a{r/@a"')).toBe('<o x="a{r/@a"/>');
        expect(await transform('x="a}b"')).toBe('<o x="a}b"/>');
        expect(await transform('x="{r/@a}}"')).toBe('<o x="1}"/>');
    });
});
