import assert from 'assert';
import { readFileSync } from 'fs';
import { join } from 'path';

import { XmlParser } from "../../src/dom";
import { Xslt } from "../../src/xslt";

/**
 * Runs a stylesheet whose modules come from `files`, by `href`.
 */
async function transform(main: string, files: Record<string, string>, xml: string, fetched: string[] = []) {
    const stylesheet = (content: string) =>
        `<xsl:stylesheet version="2.0" xmlns:xsl="http://www.w3.org/1999/XSL/Transform">${content}</xsl:stylesheet>`;
    const xmlParser = new XmlParser();
    const xslt = new Xslt({
        escape: true,
        selfClosingTags: true,
        fetchFunction: async (uri) => {
            fetched.push(uri);
            return files[uri].includes('<xsl:stylesheet') ? files[uri] : stylesheet(files[uri]);
        }
    });
    return await xslt.xsltProcess(
        xmlParser.xmlParse(xml),
        xmlParser.xmlParse(main.includes('<xsl:stylesheet') ? main : stylesheet(main))
    );
}

const items = '<r><i>1</i><i>2</i></r>';
const root = '<xsl:template match="/"><o><xsl:apply-templates select="//i"/></o></xsl:template>';

describe('xsl:include', () => {
    afterEach(() => {
        jest.restoreAllMocks();
    });

    it('Trivial', async () => {
        // The default `fetchFunction` is used, but with a local file instead of the network.
        const headXsl = readFileSync(join(__dirname, '../../examples/head.xsl'), 'utf8');
        const fetchMock = jest.spyOn(globalThis, 'fetch').mockImplementation(async () => new Response(headXsl));

        const xmlSource = `<html></html>`;

        const xsltSource = `<xsl:stylesheet version="2.0" xmlns:xsl="http://www.w3.org/1999/XSL/Transform" xmlns:fo="http://www.w3.org/1999/XSL/Format">
            <xsl:output method="html" indent="yes"/>
            <xsl:include href="https://example.com/head.xsl"/>
        </xsl:stylesheet>`;

        const xsltClass = new Xslt();
        const xmlParser = new XmlParser();
        const xml = xmlParser.xmlParse(xmlSource);
        const xslt = xmlParser.xmlParse(xsltSource);
        const resultingXml = await xsltClass.xsltProcess(xml, xslt);
        // `indent="yes"` is declared in the stylesheet's `<xsl:output>`, so the result is pretty-printed.
        const expected =
            '<html>\n' +
            '  <head>\n' +
            '    <link rel="stylesheet" type="text/css" href="style.css">\n' +
            '    <title></title>\n' +
            '  </head>\n' +
            '  <body>\n' +
            '    <div id="container">\n' +
            '      <div id="header">\n' +
            '        <div id="menu">\n' +
            '          <ul>\n' +
            '            <li>\n' +
            '              <a href="#" class="active">Home</a>\n' +
            '            </li>\n' +
            '            <li>\n' +
            '              <a href="#">about</a>\n' +
            '            </li>\n' +
            '          </ul>\n' +
            '        </div>\n' +
            '      </div>\n' +
            '    </div>\n' +
            '  </body>\n' +
            '</html>';
        assert.equal(resultingXml, expected);
        expect(fetchMock.mock.calls).toEqual([['https://example.com/head.xsl']]);
    });

    describe('declarations of the other stylesheet', () => {
        it('match templates are used by xsl:apply-templates', async () => {
            const files = { 'a.xsl': '<xsl:template match="i">[<xsl:value-of select="."/>]</xsl:template>' };
            expect(await transform('<xsl:include href="a.xsl"/>' + root, files, items)).toBe('<o>[1][2]</o>');
        });

        it('match templates are used by the built-in template', async () => {
            const files = { 'a.xsl': '<xsl:template match="i">[<xsl:value-of select="."/>]</xsl:template>' };
            expect(await transform('<xsl:include href="a.xsl"/>', files, items)).toBe('[1][2]');
        });

        it('match templates can apply the ones of the main stylesheet', async () => {
            const files = { 'a.xsl': root };
            const main = '<xsl:include href="a.xsl"/><xsl:template match="i">M</xsl:template>';
            expect(await transform(main, files, items)).toBe('<o>MM</o>');
        });

        it('templates of a mode are used', async () => {
            const files = { 'a.xsl': '<xsl:template match="i" mode="m">M</xsl:template><xsl:template match="i">N</xsl:template>' };
            const main = '<xsl:include href="a.xsl"/>' +
                '<xsl:template match="/"><o><xsl:apply-templates select="//i" mode="m"/></o></xsl:template>';
            expect(await transform(main, files, items)).toBe('<o>MM</o>');
        });

        it('global variables and parameters are visible, in both directions', async () => {
            const files = { 'a.xsl': '<xsl:variable name="a" select="$b + 1"/><xsl:param name="p" select="7"/>' };
            const main = '<xsl:include href="a.xsl"/><xsl:variable name="b" select="1"/>' +
                '<xsl:template match="/"><o><xsl:value-of select="concat($a, $p)"/></o></xsl:template>';
            expect(await transform(main, files, items)).toBe('<o>27</o>');
        });

        it('functions are visible', async () => {
            const files = {
                'a.xsl': '<xsl:function name="f:two" xmlns:f="urn:f"><xsl:sequence select="2"/></xsl:function>'
            };
            const main = '<xsl:include href="a.xsl"/>' +
                '<xsl:template match="/"><o><xsl:value-of select="f:two()"/></o></xsl:template>';
            expect(await transform(main, files, items)).toBe('<o>2</o>');
        });

        it('attribute sets are visible', async () => {
            const files = {
                'a.xsl': '<xsl:attribute-set name="s"><xsl:attribute name="z">1</xsl:attribute></xsl:attribute-set>'
            };
            const main = '<xsl:include href="a.xsl"/><xsl:template match="/"><o xsl:use-attribute-sets="s"/></xsl:template>';
            expect(await transform(main, files, items)).toBe('<o z="1"/>');
        });

        it('namespace prefixes work in its expressions', async () => {
            const files = {
                'a.xsl': '<xsl:stylesheet version="2.0" xmlns:q="urn:q" xmlns:xsl="http://www.w3.org/1999/XSL/Transform">' +
                    '<xsl:template match="/"><o><xsl:value-of select="r/q:i"/></o></xsl:template></xsl:stylesheet>'
            };
            const xml = '<r xmlns:p="urn:q"><p:i>1</p:i></r>';
            expect(await transform('<xsl:include href="a.xsl"/>', files, xml)).toContain('>1</o>');
        });
    });

    it('works through several levels, with comments before the root element', async () => {
        const files = {
            'a.xsl': '<!-- a --><xsl:stylesheet version="2.0" xmlns:xsl="http://www.w3.org/1999/XSL/Transform">' +
                '<xsl:include href="b.xsl"/></xsl:stylesheet>',
            'b.xsl': '<xsl:template match="i">B</xsl:template>'
        };
        expect(await transform('<xsl:include href="a.xsl"/>' + root, files, items)).toBe('<o>BB</o>');
    });

    it('ignores a circular reference, with a warning', async () => {
        const warn = jest.spyOn(console, 'warn').mockImplementation(() => {});
        try {
            const files = { 'a.xsl': '<xsl:include href="a.xsl"/><xsl:template match="i">A</xsl:template>' };
            expect(await transform('<xsl:include href="a.xsl"/>' + root, files, items)).toBe('<o>AA</o>');
            expect(warn).toHaveBeenCalledWith(expect.stringContaining('imports or includes itself'));
        } finally {
            warn.mockRestore();
        }
    });

    it('rejects a document that is not a stylesheet', async () => {
        const files = { 'a.xsl': '<html><!-- <xsl:stylesheet --></html>' };
        await expect(transform('<xsl:include href="a.xsl"/>', files, items)).rejects.toThrow('is not a stylesheet');
    });

    it('is rejected inside a template', async () => {
        const main = '<xsl:template match="/"><xsl:include href="a.xsl"/></xsl:template>';
        await expect(transform(main, {}, items)).rejects.toThrow('must be a child of <xsl:stylesheet>');
    });

    it('has the import precedence of the main stylesheet: the last template wins', async () => {
        const warn = jest.spyOn(console, 'warn').mockImplementation(() => {});
        try {
            const files = { 'a.xsl': '<xsl:template match="i">A</xsl:template>' };
            const own = '<xsl:template match="i">M</xsl:template>';
            const include = '<xsl:include href="a.xsl"/>';
            expect(await transform(root + own + include, files, items)).toBe('<o>AA</o>');
            expect(await transform(root + include + own, files, items)).toBe('<o>MM</o>');
        } finally {
            warn.mockRestore();
        }
    });

    it('takes the imports of the included stylesheet', async () => {
        const files = {
            'a.xsl': '<xsl:import href="b.xsl"/>',
            'b.xsl': '<xsl:template match="i" priority="9">B</xsl:template><xsl:template match="r">R</xsl:template>'
        };
        const main = '<xsl:include href="a.xsl"/><xsl:template match="i">M</xsl:template>' +
            '<xsl:template match="/"><o><xsl:apply-templates select="r | //i"/></o></xsl:template>';
        expect(await transform(main, files, items)).toBe('<o>RMM</o>');
    });
});
