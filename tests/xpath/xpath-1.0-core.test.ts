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

    /** Like `valueOf`, for a given document. */
    const valueIn = async (document: string, expression: string, version = '1.0') => {
        const xmlParser = new XmlParser();
        const stylesheet = xmlParser.xmlParse(`<xsl:stylesheet version="${version}" xmlns:xsl="http://www.w3.org/1999/XSL/Transform">
            <xsl:output method="text"/>
            <xsl:template match="/"><xsl:value-of select="${expression}"/></xsl:template>
        </xsl:stylesheet>`);
        return new Xslt().xsltProcess(xmlParser.xmlParse(document), stylesheet);
    };

    describe('id()', () => {
        const document = `<!DOCTYPE r [
            <!-- it's not the end: ]> -->
            <!ATTLIST i kind CDATA "x>y" code ID #REQUIRED>
            <!ATTLIST j code CDATA #IMPLIED>
        ]>
        <r><i code="a">1</i><i code="b">2</i><i code="b">3</i><j code="c">4</j><ref>b a</ref><ref>zz</ref></r>`;

        it.each([
            ["id('a')", '1'],
            // The first element with a repeated ID has it.
            ["id('b')", '2'],
            ["id('b')/@code", 'b'],
            // The result is in document order, without duplicates.
            ["id('b a a')", '1'],
            ["count(id(' b  a a '))", '2'],
            ['count(id(/r/ref))', '2'],
            ["count(id('nope'))", '0'],
            // `code` is not an ID in `j`.
            ["count(id('c'))", '0'],
            ["count(/r/i[. = id('a')])", '1'],
        ])('%s', async (expression, expected) => {
            expect(await valueIn(document, expression)).toBe(expected);
        });

        it('finds xml:id without a DTD, but not a plain id attribute', async () => {
            expect(await valueIn('<r><i xml:id="a">1</i><i id="b">2</i></r>', "id('a b')")).toBe('1');
            expect(await valueIn('<r><i id="b">2</i></r>', "count(id('b'))")).toBe('0');
        });

        it('finds the id attribute in HTML', async () => {
            const html = '<!DOCTYPE html><html><body><p id="x">text</p></body></html>';
            expect(await valueIn(html, "id('x')")).toBe('text');
        });

        it('searches the document of the second argument in XPath 2.0', async () => {
            expect(await valueIn('<r><i xml:id="a">1</i></r>', "id('a', /r)", '2.0')).toBe('1');
        });
    });

    describe('namespace axis', () => {
        const document = '<r xmlns="urn:d" xmlns:q="urn:q"><e xmlns="" xmlns:z="urn:z" a="1"/><q:f/></r>';

        it.each([
            ['/*/namespace::q', 'urn:q'],
            ["/*/namespace::*[name() = '']", 'urn:d'],
            // `xml` is always in scope.
            ['count(/*/namespace::*)', '3'],
            // `xmlns=""` cancels the default namespace.
            ['count(//e/namespace::*)', '3'],
            ["count(//e/namespace::*[name() = ''])", '0'],
            ["count(/*/namespace::*[. = 'urn:q'])", '1'],
            ['count(//e/@a/namespace::*)', '0'],
            ['local-name(/*/namespace::q)', 'q'],
            ['namespace-uri(/*/namespace::q)', ''],
            ['local-name(/*/namespace::q/..)', 'r'],
            // The nodes keep their identity.
            ['count(/*/namespace::q | /*/namespace::q)', '1'],
            ['generate-id(/*/namespace::q) = generate-id(/*/namespace::q)', 'true'],
        ])('%s', async (expression, expected) => {
            expect(await valueIn(document, expression)).toBe(expected);
        });

        it('puts namespace nodes before attributes and children', async () => {
            expect(await valueIn('<r xmlns:q="urn:q" a="1"><i/></r>', 'name((/r/i | /r/@a | /r/namespace::q)[1])')).toBe('q');
        });
    });

    describe('attribute axis', () => {
        it.each([
            ['count(/*/@*)', '1'],
            ['count(//@*)', '2'],
            ['name(/*/@*)', 'a'],
            ['count(/*/attribute::node())', '1']
        ])('has no namespace declarations: %s', async (expression, expected) => {
            expect(await valueIn('<r xmlns="urn:d" xmlns:q="urn:q" a="1"><e b="2"/></r>', expression)).toBe(expected);
        });
    });

    describe('comparisons', () => {
        it('uses the value of comments and processing instructions', async () => {
            const document = '<r><!--c--><?p d?></r>';
            expect(await valueIn(document, "count(/r/comment()[. = 'c'])")).toBe('1');
            expect(await valueIn(document, "count(/r/processing-instruction()[. = 'd'])")).toBe('1');
        });
    });

    describe('name functions', () => {
        it.each(['name(nope)', 'local-name(nope)', 'namespace-uri(nope)'])(
            '%s is empty for an empty node-set',
            async (expression) => {
                expect(await valueOf(expression, 'r')).toBe('');
            }
        );
    });
});
