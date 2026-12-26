import assert from 'assert';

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

describe('attribute value templates with sequences', () => {
    const transform = async (body: string, version = '2.0', topLevel = '', parameters: any[] = []) => {
        const xmlParser = new XmlParser();
        return new Xslt({ parameters }).xsltProcess(
            xmlParser.xmlParse('<r><i k="a">1</i><i k="b">2</i><i k="a">3</i></r>'),
            xmlParser.xmlParse(
                `<xsl:stylesheet version="${version}" xmlns:xsl="http://www.w3.org/1999/XSL/Transform"
                    xmlns:xs="http://www.w3.org/2001/XMLSchema" xmlns:f="urn:f" exclude-result-prefixes="xs f">
                ${topLevel}<xsl:template match="/"><o>${body}</o></xsl:template></xsl:stylesheet>`
            )
        );
    };

    it('write all the items, separated by a space, since XSLT 2.0', async () => {
        assert.equal(
            await transform('<a b="{(1, 2)}" c="{/r/i}"/>'),
            '<o><a b="1 2" c="1 2 3"/></o>'
        );
        assert.equal(
            await transform('<a c="{/r/i}"/>', '1.0'),
            '<o><a c="1"/></o>'
        );
    });
});
