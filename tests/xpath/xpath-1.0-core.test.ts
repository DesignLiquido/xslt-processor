import { Xslt, XmlParser } from '../../src/index';

/**
 * XPath 1.0 core semantics: document order, axes and the core function
 * library (XPath 1.0 §2-§4). Evaluated through XSLT so the processor's own
 * node model (XNode, which keeps attributes in childNodes) is used.
 */
describe('XPath 1.0 core', () => {
    const xmlText = '<r id="r1" xml:lang="en-US"><i>b</i><j>1</j><j>n/a</j><k>2</k><k> 3.5 </k></r>';

    const valueOf = async (expression: string, contextPath = '/') => {
        const xmlParser = new XmlParser();
        const stylesheet = xmlParser.xmlParse(`<xsl:stylesheet version="1.0" xmlns:xsl="http://www.w3.org/1999/XSL/Transform">
            <xsl:output method="text"/>
            <xsl:template match="/"><xsl:for-each select="${contextPath}"><xsl:value-of select="${expression}"/></xsl:for-each></xsl:template>
        </xsl:stylesheet>`);
        return new Xslt().xsltProcess(xmlParser.xmlParse(xmlText), stylesheet);
    };

    describe('document order and axes', () => {
        /** Lists the name of each selected node, or the value of a text node. */
        const select = async (expression: string) => {
            const xmlParser = new XmlParser();
            const stylesheet = xmlParser.xmlParse(`<xsl:stylesheet version="1.0" xmlns:xsl="http://www.w3.org/1999/XSL/Transform">
                <xsl:output method="text"/>
                <xsl:template match="/"><xsl:for-each select="${expression}">[<xsl:choose>
                    <xsl:when test="self::text()"><xsl:value-of select="."/></xsl:when>
                    <xsl:otherwise><xsl:value-of select="name()"/></xsl:otherwise>
                </xsl:choose>]</xsl:for-each></xsl:template>
            </xsl:stylesheet>`);
            return new Xslt().xsltProcess(xmlParser.xmlParse(xmlText), stylesheet);
        };

        it('returns a union in document order, not operand order', async () => {
            expect(await select('r/k[2]/text() | r/i/text()')).toBe('[b][ 3.5 ]');
        });

        it('puts an attribute before child elements in a union', async () => {
            expect(await select('r/i | r/@id')).toBe('[id][i]');
        });

        it('preceding:: does not include attributes', async () => {
            expect(await select('r/j[1]/preceding::node()')).toBe('[i][b]');
        });

        it('preceding-sibling:: does not include attributes', async () => {
            expect(await select('r/i/preceding-sibling::node()')).toBe('');
        });

        it('an attribute has no siblings', async () => {
            expect(await select('r/@id/following-sibling::node()')).toBe('');
        });
    });

    describe('substring()', () => {
        it.each([
            ["substring('abc', 2, -1)", ''],
            ["substring('12345', 1.5, 2.6)", '234'],
            ["substring('12345', 0, 3)", '12'],
            ["substring('12345', 0 div 0, 3)", ''],
            ["substring('12345', -42, 1 div 0)", '12345'],
            ["substring('a\u{1D4B3}b', 3)", 'b'],
        ])('%s', async (expression, expected) => {
            expect(await valueOf(expression)).toBe(expected);
        });
    });

    describe('string-length()', () => {
        it('counts a character outside the BMP once', async () => {
            expect(await valueOf("string-length('\u{1D4B3}')")).toBe('1');
        });
    });

    describe('number()', () => {
        it.each([
            ["number('0x10')", 'NaN'],
            ["number('Infinity')", 'NaN'],
            ["number('1e3')", 'NaN'],
            ["number(' 12 ')", '12'],
            ["number('-.5')", '-0.5'],
        ])('%s', async (expression, expected) => {
            expect(await valueOf(expression)).toBe(expected);
        });
    });

    describe('sum()', () => {
        it('is NaN when a node is not a number', async () => {
            expect(await valueOf('sum(r/j)')).toBe('NaN');
        });

        it('adds numeric node values', async () => {
            expect(await valueOf('sum(r/k)')).toBe('5.5');
        });
    });

    describe('lang()', () => {
        it('inherits xml:lang from an ancestor', async () => {
            expect(await valueOf("lang('en')", 'r/i')).toBe('true');
        });

        it('compares case-insensitively and matches subcodes only', async () => {
            expect(await valueOf("lang('EN-us')", 'r/i')).toBe('true');
            expect(await valueOf("lang('e')", 'r/i')).toBe('false');
        });
    });
});
