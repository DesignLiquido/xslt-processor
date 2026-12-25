// Specification: https://www.w3.org/TR/xslt20/#element-next-match

import { Xslt, XmlParser } from '../../src';

describe('xsl:next-match', () => {
    /** Runs a stylesheet that may import the ones in `files`, by `href`. */
    async function transform(main: string, xml = '<r><i k="K">1</i></r>', files: Record<string, string> = {}) {
        const xmlParser = new XmlParser();
        const stylesheet = (content: string) =>
            `<xsl:stylesheet version="2.0" xmlns:xsl="http://www.w3.org/1999/XSL/Transform">${content}</xsl:stylesheet>`;
        const xslt = new Xslt({ fetchFunction: async (uri) => stylesheet(files[uri]) });
        xslt.warningsCallback = () => {};
        return await xslt.xsltProcess(xmlParser.xmlParse(xml), xmlParser.xmlParse(stylesheet(main)));
    }

    const rule = (name: string, attributes: string) =>
        `<xsl:template ${attributes}><${name}><xsl:next-match/></${name}></xsl:template>`;

    it('goes through the templates by priority, and ends in the built-in one', async () => {
        const main = rule('any', 'match="*"') + rule('name', 'match="i"') + rule('path', 'match="r/i"') +
            rule('high', 'match="i" priority="9"');
        expect(await transform(main)).toBe('<any><high><path><name><any>1</any></name></path></high></any>');
    });

    it('goes from the last to the first of the templates with the same priority', async () => {
        const main = rule('a', 'match="i"') + rule('b', 'match="i"') + rule('c', 'match="i"');
        expect(await transform(main)).toBe('<c><b><a>1</a></b></c>');
    });

    it('goes to templates with a lower import precedence, whatever their priority', async () => {
        const files = {
            'a.xsl': rule('a', 'match="i" priority="9"'),
            'b.xsl': rule('b1', 'match="i"') + rule('b2', 'match="i" priority="1"')
        };
        // Unlike `xsl:apply-imports`, `b.xsl` doesn't have to import `a.xsl`.
        const main = '<xsl:import href="a.xsl"/><xsl:import href="b.xsl"/>' + rule('main', 'match="i" priority="-1"');
        expect(await transform(main, undefined, files)).toBe('<main><b2><b1><a>1</a></b1></b2></main>');
    });

    it('works together with xsl:apply-imports', async () => {
        const files = { 'a.xsl': rule('a1', 'match="i"') + rule('a2', 'match="i" priority="1"') };
        const main = '<xsl:import href="a.xsl"/><xsl:template match="i"><m><xsl:apply-imports/></m></xsl:template>';
        expect(await transform(main, undefined, files)).toBe('<m><a2><a1>1</a1></a2></m>');
    });

    it('starts from the template of the document node', async () => {
        const main = rule('d', 'match="/"') + rule('d2', 'match="/" priority="2"') + rule('i', 'match="i"');
        expect(await transform(main)).toBe('<d2><d><i>1</i></d></d2>');
    });

    it('stays in the current mode', async () => {
        const main = '<xsl:template match="/"><xsl:apply-templates select="//i" mode="q"/></xsl:template>' +
            rule('all', 'match="i" mode="#all" priority="2"') + rule('q', 'match="i" mode="q"') +
            rule('none', 'match="i" priority="1"') +
            '<xsl:template match="text()" mode="q">T</xsl:template>';
        expect(await transform(main)).toBe('<all><q>T</q></all>');
    });

    it('uses the built-in templates of text nodes and attributes', async () => {
        const main = '<xsl:template match="i"><xsl:apply-templates select="@k | text()"/></xsl:template>' +
            '<xsl:template match="@k | text()">[<xsl:next-match/>]</xsl:template>';
        expect(await transform(main)).toBe('[K][1]');
    });

    it('passes parameters', async () => {
        const main =
            '<xsl:template match="i" priority="1"><xsl:next-match><xsl:with-param name="p" select="2"/>' +
            '<xsl:with-param name="t" select="3" tunnel="yes"/></xsl:next-match></xsl:template>' +
            '<xsl:template match="i"><xsl:param name="p">0</xsl:param><xsl:param name="t" tunnel="yes">0</xsl:param>' +
            '<xsl:param name="other">0</xsl:param><xsl:value-of select="concat($p, $t, $other)"/></xsl:template>';
        expect(await transform(main)).toBe('230');
    });

    it('keeps the position of the node', async () => {
        const main = '<xsl:template match="r"><xsl:apply-templates select="i"/></xsl:template>' +
            '<xsl:template match="i" priority="1"><xsl:next-match/></xsl:template>' +
            '<xsl:template match="i"><xsl:value-of select="concat(position(), \'/\', last(), \' \')"/></xsl:template>';
        expect(await transform(main, '<r><i/><i/></r>')).toBe('1/2 2/2 ');
    });

    it('takes the alternatives of a pattern as separate templates, unless it has a priority', async () => {
        expect(await transform(rule('a', 'match="i | r/i"'))).toBe('<a><a>1</a></a>');
        expect(await transform(rule('a', 'match="i | r/i" priority="1"'))).toBe('<a>1</a>');
    });

    it('works in a named template, which keeps the current template rule', async () => {
        const main = '<xsl:template match="i" priority="1"><xsl:call-template name="n"/></xsl:template>' +
            '<xsl:template name="n">[<xsl:next-match/>]</xsl:template><xsl:template match="i">I</xsl:template>';
        expect(await transform(main)).toBe('[I]');
    });

    it('can be used more than once, with other nodes in between', async () => {
        const main = '<xsl:template match="r | i" priority="1">(<xsl:next-match/>|<xsl:next-match/>)</xsl:template>';
        expect(await transform(main)).toBe('((1|1)|(1|1))');
    });

    it('ignores xsl:fallback', async () => {
        const main = '<xsl:template match="i"><xsl:next-match><xsl:fallback>F</xsl:fallback></xsl:next-match></xsl:template>';
        expect(await transform(main)).toBe('1');
    });

    it('is known by element-available()', async () => {
        const main = '<xsl:template match="/"><xsl:value-of select="element-available(\'xsl:next-match\')"/></xsl:template>';
        expect(await transform(main)).toBe('true');
    });

    it('is an error where there is no current template rule', async () => {
        const main = '<xsl:template match="r"><xsl:for-each select="i"><xsl:next-match/></xsl:for-each></xsl:template>';
        await expect(transform(main)).rejects.toThrow('XTDE0560');
    });
});
