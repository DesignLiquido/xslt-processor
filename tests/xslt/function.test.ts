import assert from 'assert';

import { XmlParser } from '../../src/dom';
import { Xslt } from '../../src/xslt';

describe('xsl:function', () => {
    const transform = (declarations: string, content: string) => {
        const xmlParser = new XmlParser();
        return new Xslt().xsltProcess(
            xmlParser.xmlParse('<r><i id="a">3</i><i id="b">1</i><i id="c">2</i></r>'),
            xmlParser.xmlParse(
                '<xsl:stylesheet version="3.0" xmlns:xsl="http://www.w3.org/1999/XSL/Transform" xmlns:f="urn:f" ' +
                    `exclude-result-prefixes="f">${declarations}<xsl:template match="/">${content}</xsl:template></xsl:stylesheet>`
            )
        );
    };
    /** Calls `f:x`, which has the parameter `$n` and the given body. */
    const call = (body: string, expression: string, as = '', declarations = '') =>
        transform(
            `<xsl:function name="f:x"${as && ` as="${as}"`}><xsl:param name="n"/>${body}</xsl:function>${declarations}`,
            `<o><xsl:value-of select="${expression}"/></o>`
        );

    const big = '<xsl:choose><xsl:when test="$n gt 1">big</xsl:when><xsl:otherwise>small</xsl:otherwise></xsl:choose>';
    const template = '<xsl:template name="t"><xsl:param name="p"/><xsl:sequence select="$p, $p"/></xsl:template>';

    it.each([
        ['variables', '<xsl:variable name="v" select="$n * 2"/><xsl:sequence select="$v + 1"/>', 'f:x(3)', '7'],
        ['xsl:choose', big, 'f:x(3), f:x(1)', 'big small'],
        ['xsl:for-each', '<xsl:for-each select="1 to $n"><xsl:sequence select=". * ."/></xsl:for-each>', 'f:x(3), sum(f:x(3))', '1 4 9 14'],
        ['more than one instruction', '<xsl:sequence select="$n"/><xsl:sequence select="$n + 1"/>', 'f:x(3), count(f:x(3))', '3 4 2'],
        ['xsl:call-template', '<xsl:call-template name="t"><xsl:with-param name="p" select="$n"/></xsl:call-template>', 'f:x(3)', '3 3'],
        ['elements', '<e a="{$n}"><b>t</b></e>', 'f:x(3)/@a, f:x(3)/b, name(f:x(3)), count(f:x(3)/..)', '3 t e 0'],
        ['xsl:map', '<xsl:map><xsl:map-entry key="1" select="$n"/></xsl:map>', 'f:x(3)?1', '3'],
        ['xsl:on-empty', '<xsl:sequence select="$n[. gt 1]"/><xsl:on-empty select="0"/>', 'f:x(3), f:x(1)', '3 0'],
        ['nothing', '', 'count(f:x(3))', '0'],
        ['calls to itself', '<xsl:if test="$n gt 0"><xsl:sequence select="$n, f:x($n - 1)"/></xsl:if>', 'f:x(3)', '3 2 1']
    ])('runs %s', async (_name, body, expression, expected) => {
        assert.equal(await call(body, expression, '', template), `<o>${expected}</o>`);
    });

    it.each([
        ['xsl:sequence', '<xsl:sequence select="$n/i[2]"/>'],
        ['xsl:sequence in xsl:if', '<xsl:if test="true()"><xsl:sequence select="$n/i[2]"/></xsl:if>'],
        ['xsl:where-populated', '<xsl:where-populated><xsl:sequence select="$n/i[2]"/></xsl:where-populated>'],
        ['xsl:perform-sort', '<xsl:perform-sort select="$n/i[. lt 2]"><xsl:sort select="."/></xsl:perform-sort>']
    ])('gives the original nodes with %s', async (_name, body) => {
        assert.equal(await call(body, 'f:x(/r) is /r/i[2], name(f:x(/r)/..)'), '<o>true r</o>');
    });

    it('gives a copy with xsl:copy-of', async () => {
        const body = '<xsl:copy-of select="$n/i[2]"/>';
        assert.equal(await call(body, 'f:x(/r) is /r/i[2], f:x(/r)/@id, count(f:x(/r)/..)'), '<o>false b 0</o>');
    });

    it('converts nodes to the type in as', async () => {
        assert.equal(await call('<xsl:value-of select="$n"/>', 'f:x(3) instance of xs:integer', 'xs:integer'), '<o>true</o>');
        assert.equal(await call('<xsl:sequence select="$n/i"/>', 'f:x(/r) instance of xs:string+', 'xs:string*'), '<o>true</o>');
        assert.equal(await call(big, "f:x(1) = 'small'", 'xs:string'), '<o>true</o>');
        await assert.rejects(call(big, 'f:x(1)', 'xs:date'), /XTTE0780.*"small" cannot be converted/);
    });

    it('can be used in keys, sort keys and patterns', async () => {
        const declarations =
            '<xsl:function name="f:x"><xsl:param name="n"/><xsl:variable name="v" select="$n"/><xsl:value-of select="$v"/></xsl:function>' +
            '<xsl:key name="k" match="i" use="f:x(@id)"/><xsl:template match="i[f:x(.) = 1]">one</xsl:template>';
        const content =
            '<o><xsl:value-of select="key(\'k\', \'c\')"/>|<xsl:apply-templates select="r/i"><xsl:sort select="f:x(.)"/></xsl:apply-templates></o>';
        assert.equal(await transform(declarations, content), '<o>2|one23</o>');
    });

    it('stops with the errors of its instructions', async () => {
        await assert.rejects(call('<xsl:message terminate="yes">stop</xsl:message>', 'f:x(1)'), /stop/);
    });
});
