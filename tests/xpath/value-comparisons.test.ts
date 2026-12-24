import { Xslt } from '../../src/xslt';
import { XmlParser } from '../../src/dom';

const xml = '<r><i k="b">2</i><i k="a">10</i><i>1</i><lt>5</lt></r>';

async function transform(content: string, version = '2.0') {
    const xmlParser = new XmlParser();
    const stylesheet =
        `<xsl:stylesheet version="${version}" xmlns:xsl="http://www.w3.org/1999/XSL/Transform" ` +
        'xmlns:xs="http://www.w3.org/2001/XMLSchema" xmlns:schema="http://www.w3.org/2001/XMLSchema" ' +
        `exclude-result-prefixes="xs schema">${content}</xsl:stylesheet>`;
    return await new Xslt().xsltProcess(xmlParser.xmlParse(xml), xmlParser.xmlParse(stylesheet));
}

const evaluate = (expression: string, version?: string) =>
    transform(`<xsl:template match="/">[<xsl:value-of select="${expression}"/>]</xsl:template>`, version);

describe('Value comparisons (eq, ne, lt, le, gt, ge)', () => {
    describe.each(['2.0', '3.0'])('XSLT %s', (version) => {
        it.each([
            ['1 eq 1', 'true'],
            ['1 ne 1', 'false'],
            ['1 lt 2', 'true'],
            ['2 le 2', 'true'],
            ['1 gt 2', 'false'],
            ['2 ge 3', 'false'],
            ["'a' lt 'b'", 'true'],
            ['1 + 1 eq 4 - 2', 'true'],
            ['-1 lt 0', 'true'],
            ['1 eq 1 and 2 gt 1', 'true'],
            ['not(1 eq 2)', 'true'],
            ['count(//i) ge 3', 'true'],
            ["if (2 gt 1) then 'y' else 'n'", 'y'],
            ["//i[1]/@k eq 'b'", 'true'],
            ['//i[2] gt 9', 'true'],
            ['//i[1] lt //i[2]', 'false'],
            ["count(//i[@k eq 'a'])", '1'],
            ["count(//i[@k ne 'a'])", '1'],
            ['count(//i[. gt 1])', '2'],
            ['//lt lt 6', 'true'],
            ['//lt', '5'],
            ["xs:date('2026-01-01') lt xs:date('2026-01-02')", 'true'],
            ["xs:date('2026-01-01') eq xs:date('2026-01-01')", 'true'],
            ["xs:date('2026-01-01Z') gt xs:date('2026-01-01+05:00')", 'true'],
            ["xs:dateTime('2026-01-01T10:00:00Z') eq xs:dateTime('2026-01-01T15:30:00+05:30')", 'true'],
            ["xs:dateTime('2026-01-01T10:00:00') = '2026-01-01T10:00:00'", 'true'],
            ["xs:dateTime('2026-01-01T10:00:00') lt xs:dateTime('2026-01-01T10:00:01')", 'true'],
            ["xs:time('10:00:00') lt xs:time('10:00:01')", 'true'],
            ["xs:time('10:00:00Z') eq xs:time('15:30:00+05:30')", 'true'],
            ["xs:time('10:00:00') = xs:time('10:00:00')", 'true'],
            ["xs:time('10:00:00') != '10:00:00'", 'false'],
            ["xs:duration('PT1H') eq xs:duration('PT60M')", 'true'],
            ["xs:duration('P1Y') ne xs:duration('P12M')", 'false'],
            ["xs:duration('PT1H') = 'PT60M'", 'true'],
            ["xs:yearMonthDuration('P11M') lt xs:yearMonthDuration('P1Y')", 'true'],
            ["xs:dayTimeDuration('PT25H') &gt; xs:dayTimeDuration('P1D')", 'true'],
            ["xs:dayTimeDuration('-PT1H') ge xs:dayTimeDuration('PT0S')", 'false'],
            ["xs:dayTimeDuration('PT1H') &lt; 'PT61M'", 'true'],
            ["xs:dayTimeDuration('PT1H') eq xs:duration('PT60M')", 'true'],
            ["xs:yearMonthDuration('P0M') = xs:dayTimeDuration('PT0S')", 'true'],
            ["xs:gYear('2024Z') eq xs:gYear('2024+00:00')", 'true'],
            ["xs:gMonthDay('--05-06') != xs:gMonthDay('--05-07')", 'true'],
            ["xs:QName('xs:a') eq xs:QName('schema:a')", 'true'],
            ["xs:QName('xs:a') = xs:QName('a')", 'false'],
            ["xs:date('2026-01-01') = xs:date('2026-01-01')", 'true'],
            ["xs:date('2026-01-01') != xs:date('2026-01-01')", 'false'],
            ["xs:date('2026-01-01') = (xs:date('2025-01-01'), xs:date('2026-01-01'))", 'true'],
            ["xs:date('2026-01-01') &lt; '2026-01-02'", 'true'],
            ["xs:date('2026-01-01') = //missing", 'false'],
            ['every $x in //i satisfies $x gt 0', 'true'],
            ['some $x in //i satisfies $x eq 10', 'true'],
        ])('%s is %s', async (expression, expected) => {
            const escaped = expression.replace(/</g, '&lt;');
            expect(await evaluate(escaped, version)).toBe(`[${expected}]`);
        });

        it('an empty operand gives an empty result', async () => {
            expect(await evaluate('//missing eq 1', version)).toBe('[]');
            expect(await evaluate("if (//i[3]/@k eq 'a') then 1 else 2", version)).toBe('[2]');
        });

        it('more than one item in an operand is an error', async () => {
            await expect(evaluate('//i eq 1', version)).rejects.toThrow('single atomic values');
        });

        it('comparisons cannot be chained', async () => {
            await expect(evaluate('1 eq 1 eq 1', version)).rejects.toThrow('Unexpected token: eq');
        });

        it('work in xsl:if', async () => {
            const result = await transform(
                '<xsl:template match="/"><xsl:for-each select="//i">' +
                "<xsl:if test=\"@k eq 'a'\"><xsl:value-of select=\".\"/></xsl:if></xsl:for-each></xsl:template>",
                version
            );
            expect(result).toBe('10');
        });

        it('work in match patterns, with the priority of a pattern with a predicate', async () => {
            const result = await transform(
                "<xsl:template match=\"i[@k eq 'a']\">A</xsl:template><xsl:template match=\"i\">N</xsl:template>" +
                '<xsl:template match="/"><xsl:apply-templates select="//i"/></xsl:template>',
                version
            );
            expect(result).toBe('NAN');
        });

        it('work in xsl:sort', async () => {
            const result = await transform(
                '<xsl:template match="/"><xsl:for-each select="//i"><xsl:sort select=". eq 10"/>' +
                '<xsl:value-of select="."/>;</xsl:for-each></xsl:template>',
                version
            );
            expect(result).toBe('2;1;10;');
        });
    });

    it('are not part of XSLT 1.0', async () => {
        await expect(evaluate('1 eq 1', '1.0')).rejects.toThrow('Unexpected token: eq');
        expect(await evaluate('//lt', '1.0')).toBe('[5]');
    });
});
