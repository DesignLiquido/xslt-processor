import assert from 'assert';

import { XmlParser } from '../../src/dom';
import { Xslt } from '../../src/xslt';

const XSL = 'xmlns:xsl="http://www.w3.org/1999/XSL/Transform"';

const MAP = '<xsl:character-map name="m"><xsl:output-character character="&#160;" string="&amp;nbsp;"/>' +
    '<xsl:output-character character="«" string="&lt;%"/><xsl:output-character character="»" string="%>"/></xsl:character-map>';

const stylesheet = (declarations: string, body: string, version = '2.0', attributes = '') =>
    `<xsl:stylesheet version="${version}" ${XSL} ${attributes}>${declarations}` +
    `<xsl:template match="/">${body}</xsl:template></xsl:stylesheet>`;

const run = (declarations: string, body: string, version = '2.0', modules: { [uri: string]: string } = {}) => {
    const xmlParser = new XmlParser();
    const xslt = new Xslt({ fetchFunction: async (uri: string) => modules[uri] });
    return xslt.xsltProcess(xmlParser.xmlParse('<r/>'), xmlParser.xmlParse(stylesheet(declarations, body, version)));
};

const map = (name: string, characters: string, attributes = '') => `<xsl:character-map name="${name}" ${attributes}>` +
    Array.from(characters).map((c) => `<xsl:output-character character="${c}" string="[${name}]"/>`).join('') +
    '</xsl:character-map>';

describe('xsl:character-map', () => {
    it.each([
        ['text', 'xml', '<o>a&#160;&amp;«b»</o>', '<o>a&nbsp;&amp;<%b%></o>'],
        ['attributes', 'xml', '<o a="«x» &lt;"/>', '<o a="<%x%> &lt;"/>'],
        ['the html output method', 'html', '<p>a&#160;b</p>', '<p>a&nbsp;b</p>'],
        ['script elements in HTML', 'html', '<script>1 &lt; «2»</script>', '<script>1 < <%2%></script>'],
        ['the text output method', 'text', '<o>a&#160;&amp;</o>', 'a&nbsp;&']
    ])('replaces characters in %s, without escaping them', async (_name, method, body, expected) => {
        assert.equal(await run(`<xsl:output method="${method}" use-character-maps="m"/>${MAP}`, body), expected);
    });

    it('does not replace characters in comments, names, CDATA sections or text that is not escaped', async () => {
        const declarations = '<xsl:output use-character-maps="m" cdata-section-elements="c"/>' + map('m', 'x');
        const body = '<x><xsl:comment>x</xsl:comment><c>x</c><xsl:value-of select="\'x\'" disable-output-escaping="yes"/>x</x>';
        assert.equal(await run(declarations, body), '<x><!--x--><c><![CDATA[x]]></c>x[m]</x>');
    });

    it('does not replace characters in namespace declarations', async () => {
        const declarations = '<xsl:output use-character-maps="m"/>' + map('m', 'u');
        assert.equal(await run(declarations, '<o xmlns="urn:u" a="u"/>'), '<o xmlns="urn:u" a="[m]"/>');
    });

    it('replaces tabs in attributes, and writes line breaks that are not in the map as references', async () => {
        const declarations = '<xsl:output use-character-maps="m"/><xsl:character-map name="m">' +
            '<xsl:output-character character="&#9;" string="&#10;"/></xsl:character-map>';
        assert.equal(await run(declarations, '<o a="b&#9;c&#10;d"/>'), '<o a="b\nc&#10;d"/>');
    });

    it('writes the string even if the encoding does not have its characters', async () => {
        const declarations = '<xsl:output encoding="us-ascii" use-character-maps="m"/>' +
            '<xsl:character-map name="m"><xsl:output-character character="é" string="è"/></xsl:character-map>';
        assert.equal(await run(declarations, '<o>éè</o>'), '<o>è&#232;</o>');
    });

    it('can remove characters, and replace the ones outside the basic plane', async () => {
        const declarations = '<xsl:output use-character-maps="m"/><xsl:character-map name="m">' +
            '<xsl:output-character character="-" string=""/><xsl:output-character character="😀" string=":)"/></xsl:character-map>';
        assert.equal(await run(declarations, '<o>a-b😀😁</o>'), '<o>ab:)😁</o>');
    });

    it('uses the last map for a character that is in several', async () => {
        const maps = map('a', 'xy') + map('b', 'yz');
        assert.equal(await run(`<xsl:output use-character-maps="a b"/>${maps}`, '<o>xyz</o>'), '<o>[a][b][b]</o>');
        const outputs = '<xsl:output use-character-maps="b"/><xsl:output use-character-maps="a"/>';
        assert.equal(await run(outputs + maps, '<o>xyz</o>'), '<o>[a][a][b]</o>');
    });

    it('can use other maps, whose characters come before its own', async () => {
        const declarations = '<xsl:output use-character-maps="a"/>' + map('a', 'x', 'use-character-maps="b"') + map('b', 'xy');
        assert.equal(await run(declarations, '<o>xy</o>'), '<o>[a][b]</o>');
    });

    it('is replaced by one with the same name and a higher import precedence', async () => {
        const modules = {
            'imported.xsl': `<xsl:stylesheet version="2.0" ${XSL}><xsl:output use-character-maps="m n"/>` +
                `${map('m', 'xy')}${map('n', 'z')}</xsl:stylesheet>`
        };
        const main = `<xsl:import href="imported.xsl"/><xsl:character-map name="m">` +
            '<xsl:output-character character="x" string="1"/></xsl:character-map>';
        assert.equal(await run(main, '<o>xyz</o>', '2.0', modules), '<o>1y[n]</o>');
    });

    it('compares names by namespace', async () => {
        const declarations = '<xsl:output xmlns:p="urn:m" use-character-maps="p:m"/>' +
            map('q:m', 'x', 'xmlns:q="urn:m"') + map('m', 'x');
        assert.equal(await run(declarations, '<o>x</o>'), '<o>[q:m]</o>');
    });

    it('is added by xsl:result-document to the maps of xsl:output', async () => {
        const xmlParser = new XmlParser();
        const xslt = new Xslt();
        const body = '<o>xy</o><xsl:result-document href="r" use-character-maps="b"><o>xy</o></xsl:result-document>';
        const declarations = '<xsl:output use-character-maps="a"/>' + map('a', 'x') + map('b', 'y');
        const result = await xslt.xsltProcess(
            xmlParser.xmlParse('<r/>'),
            xmlParser.xmlParse(stylesheet(declarations, body))
        );
        assert.equal(result, '<o>[a]y</o>');
        assert.equal(xslt.getResultDocuments().get('r'), '<o>[a][b]</o>');
    });

    it.each([
        ['XTSE1590', '<xsl:output use-character-maps="unknown"/>'],
        ['XTSE1590', map('a', 'x', 'use-character-maps="unknown"')],
        ['XTSE1580', map('a', 'x') + map('a', 'y')],
        ['XTSE1600', map('a', 'x', 'use-character-maps="b"') + map('b', 'y', 'use-character-maps="a"')],
        ['XTSE0010', '<xsl:character-map/>'],
        ['XTSE0010', '<xsl:character-map name="a"><xsl:output-character character="x"/></xsl:character-map>'],
        ['XTSE0010', '<xsl:character-map name="a">text</xsl:character-map>'],
        ['XTSE0020', '<xsl:character-map name="a"><xsl:output-character character="xy" string=""/></xsl:character-map>']
    ])('fails with %s: %s', async (code, declarations) => {
        await assert.rejects(run(declarations, '<o/>'), new RegExp(code));
    });

    it('is not known in XSLT 1.0', async () => {
        await assert.rejects(run(MAP, '<o/>', '1.0'), /character-map/);
    });
});
