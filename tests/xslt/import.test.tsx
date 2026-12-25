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

describe('xsl:import', () => {
    afterEach(() => {
        jest.restoreAllMocks();
    });

    it('Trivial', async () => {
        // The default `fetchFunction` is used, but with a local file instead of the network.
        const headXsl = readFileSync(join(__dirname, '../../examples/head.xsl'), 'utf8');
        const fetchMock = jest.spyOn(globalThis, 'fetch').mockImplementation(async () => new Response(headXsl));

        const xmlSource = `<html></html>`;

        const xsltSource = `<xsl:stylesheet version="2.0" xmlns:xsl="http://www.w3.org/1999/XSL/Transform" xmlns:fo="http://www.w3.org/1999/XSL/Format">
            <xsl:import href="https://example.com/head.xsl"/>
            <xsl:output method="html" indent="yes"/>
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

    it('Not the first child of `<xsl:stylesheet>` or `<xsl:transform>`', async () => {
        const xmlSource = `<html></html>`;

        const xsltSource = `<xsl:stylesheet version="2.0" xmlns:xsl="http://www.w3.org/1999/XSL/Transform" xmlns:fo="http://www.w3.org/1999/XSL/Format">
            <xsl:template match="/">
                Anything
            </xsl:template>
            <xsl:import href="https://example.com/head.xsl"/>
        </xsl:stylesheet>`;

        const xsltClass = new Xslt();
        const xmlParser = new XmlParser();
        const xml = xmlParser.xmlParse(xmlSource);
        const xslt = xmlParser.xmlParse(xsltSource);
        await assert.rejects(async () => await xsltClass.xsltProcess(xml, xslt), /<xsl:import> should be the first child node/);
    });

    describe('declarations of the other stylesheet', () => {
        it('match templates are used by xsl:apply-templates', async () => {
            const files = { 'a.xsl': '<xsl:template match="i">[<xsl:value-of select="."/>]</xsl:template>' };
            expect(await transform('<xsl:import href="a.xsl"/>' + root, files, items)).toBe('<o>[1][2]</o>');
        });

        it('match templates are used by the built-in template', async () => {
            const files = { 'a.xsl': '<xsl:template match="i">[<xsl:value-of select="."/>]</xsl:template>' };
            expect(await transform('<xsl:import href="a.xsl"/>', files, items)).toBe('[1][2]');
        });

        it('match templates can apply the ones of the main stylesheet', async () => {
            const files = { 'a.xsl': root };
            const main = '<xsl:import href="a.xsl"/><xsl:template match="i">M</xsl:template>';
            expect(await transform(main, files, items)).toBe('<o>MM</o>');
        });

        it('templates of a mode are used', async () => {
            const files = { 'a.xsl': '<xsl:template match="i" mode="m">M</xsl:template><xsl:template match="i">N</xsl:template>' };
            const main = '<xsl:import href="a.xsl"/>' +
                '<xsl:template match="/"><o><xsl:apply-templates select="//i" mode="m"/></o></xsl:template>';
            expect(await transform(main, files, items)).toBe('<o>MM</o>');
        });

        it('global variables and parameters are visible, in both directions', async () => {
            const files = { 'a.xsl': '<xsl:variable name="a" select="$b + 1"/><xsl:param name="p" select="7"/>' };
            const main = '<xsl:import href="a.xsl"/><xsl:variable name="b" select="1"/>' +
                '<xsl:template match="/"><o><xsl:value-of select="concat($a, $p)"/></o></xsl:template>';
            expect(await transform(main, files, items)).toBe('<o>27</o>');
        });

        it('functions are visible', async () => {
            const files = {
                'a.xsl': '<xsl:function name="f:two" xmlns:f="urn:f"><xsl:sequence select="2"/></xsl:function>'
            };
            const main = '<xsl:import href="a.xsl"/>' +
                '<xsl:template match="/"><o><xsl:value-of select="f:two()"/></o></xsl:template>';
            expect(await transform(main, files, items)).toBe('<o>2</o>');
        });

        it('attribute sets are visible', async () => {
            const files = {
                'a.xsl': '<xsl:attribute-set name="s"><xsl:attribute name="z">1</xsl:attribute></xsl:attribute-set>'
            };
            const main = '<xsl:import href="a.xsl"/><xsl:template match="/"><o xsl:use-attribute-sets="s"/></xsl:template>';
            expect(await transform(main, files, items)).toBe('<o z="1"/>');
        });

        it('namespace prefixes work in its expressions', async () => {
            const files = {
                'a.xsl': '<xsl:stylesheet version="2.0" xmlns:q="urn:q" xmlns:xsl="http://www.w3.org/1999/XSL/Transform">' +
                    '<xsl:template match="/"><o><xsl:value-of select="r/q:i"/></o></xsl:template></xsl:stylesheet>'
            };
            const xml = '<r xmlns:p="urn:q"><p:i>1</p:i></r>';
            expect(await transform('<xsl:import href="a.xsl"/>', files, xml)).toContain('>1</o>');
        });
    });

    it('works through several levels, with comments before the root element', async () => {
        const files = {
            'a.xsl': '<!-- a --><xsl:stylesheet version="2.0" xmlns:xsl="http://www.w3.org/1999/XSL/Transform">' +
                '<xsl:import href="b.xsl"/></xsl:stylesheet>',
            'b.xsl': '<xsl:template match="i">B</xsl:template>'
        };
        expect(await transform('<xsl:import href="a.xsl"/>' + root, files, items)).toBe('<o>BB</o>');
    });

    it('ignores a circular reference, with a warning', async () => {
        const warn = jest.spyOn(console, 'warn').mockImplementation(() => {});
        try {
            const files = { 'a.xsl': '<xsl:import href="a.xsl"/><xsl:template match="i">A</xsl:template>' };
            expect(await transform('<xsl:import href="a.xsl"/>' + root, files, items)).toBe('<o>AA</o>');
            expect(warn).toHaveBeenCalledWith(expect.stringContaining('imports or includes itself'));
        } finally {
            warn.mockRestore();
        }
    });

    it('rejects a document that is not a stylesheet', async () => {
        const files = { 'a.xsl': '<html><!-- <xsl:stylesheet --></html>' };
        await expect(transform('<xsl:import href="a.xsl"/>', files, items)).rejects.toThrow('is not a stylesheet');
    });

    it('is rejected inside a template', async () => {
        const main = '<xsl:template match="/"><xsl:import href="a.xsl"/></xsl:template>';
        await expect(transform(main, {}, items)).rejects.toThrow('must be a child of <xsl:stylesheet>');
    });

    describe('import precedence', () => {
        it('comes before priority', async () => {
            const files = { 'a.xsl': '<xsl:template match="i" priority="10">A</xsl:template>' };
            const main = '<xsl:import href="a.xsl"/>' + root + '<xsl:template match="i" priority="-5">M</xsl:template>';
            expect(await transform(main, files, items)).toBe('<o>MM</o>');
        });

        it('is higher for the stylesheet imported last', async () => {
            const files = {
                'a.xsl': '<xsl:template match="i">A</xsl:template>',
                'b.xsl': '<xsl:template match="i">B</xsl:template>'
            };
            const main = '<xsl:import href="a.xsl"/><xsl:import href="b.xsl"/>' + root;
            expect(await transform(main, files, items)).toBe('<o>BB</o>');
        });

        it('follows the import tree, not the import depth (XSLT 1.0 section 2.6.2)', async () => {
            // Lowest to highest: a, c, b. So "c", imported by "b", wins over "a".
            const files = {
                'a.xsl': '<xsl:template match="i">A</xsl:template>',
                'b.xsl': '<xsl:import href="c.xsl"/>',
                'c.xsl': '<xsl:template match="i">C</xsl:template>'
            };
            const main = '<xsl:import href="a.xsl"/><xsl:import href="b.xsl"/>' + root;
            expect(await transform(main, files, items)).toBe('<o>CC</o>');
        });

        it('counts the last position of a stylesheet imported twice, fetching it once', async () => {
            const files = {
                'a.xsl': '<xsl:template match="i">A</xsl:template>',
                'b.xsl': '<xsl:template match="i">B</xsl:template>'
            };
            const main = '<xsl:import href="a.xsl"/><xsl:import href="b.xsl"/><xsl:import href="a.xsl"/>' + root;
            const fetched: string[] = [];
            expect(await transform(main, files, items, fetched)).toBe('<o>AA</o>');
            expect(fetched).toEqual(['a.xsl', 'b.xsl']);
        });

        it('chooses only one template for the root node', async () => {
            const files = { 'a.xsl': '<xsl:template match="/"><o>A</o></xsl:template>' };
            const main = '<xsl:import href="a.xsl"/><xsl:template match="/"><o>M</o></xsl:template>';
            expect(await transform(main, files, items)).toBe('<o>M</o>');
        });

        it('chooses between variables, functions, attributes and named templates', async () => {
            const declarations = (x: string) =>
                `<xsl:variable name="v" select="'${x}'"/>` +
                `<xsl:function name="f:x" override="yes"><xsl:sequence select="'${x}'"/></xsl:function>` +
                `<xsl:attribute-set name="s"><xsl:attribute name="z">${x}</xsl:attribute></xsl:attribute-set>` +
                `<xsl:template name="n">${x}</xsl:template>`;
            const main = '<xsl:import href="a.xsl"/>' + declarations('M') +
                '<xsl:template match="/"><o xsl:use-attribute-sets="s"><xsl:value-of select="concat($v, f:x())"/>' +
                '<xsl:call-template name="n"/></o></xsl:template>';
            expect(await transform(main, { 'a.xsl': declarations('A') }, items)).toBe('<o z="M">MMM</o>');
        });

        it('a hidden variable is not computed', async () => {
            const files = { 'a.xsl': '<xsl:variable name="v" select="$missing"/>' };
            const main = '<xsl:import href="a.xsl"/><xsl:variable name="v" select="1"/>' +
                '<xsl:template match="/"><o><xsl:value-of select="$v"/></o></xsl:template>';
            expect(await transform(main, files, items)).toBe('<o>1</o>');
        });
    });

    it('works when the same Xslt instance runs twice', async () => {
        const xmlParser = new XmlParser();
        const xslt = new Xslt({
            fetchFunction: async () =>
                '<xsl:stylesheet version="1.0" xmlns:xsl="http://www.w3.org/1999/XSL/Transform">' +
                '<xsl:template match="i">A</xsl:template></xsl:stylesheet>'
        });
        const main = '<xsl:stylesheet version="1.0" xmlns:xsl="http://www.w3.org/1999/XSL/Transform">' +
            `<xsl:import href="a.xsl"/>${root}</xsl:stylesheet>`;
        for (let i = 0; i < 2; ++i) {
            const result = await xslt.xsltProcess(xmlParser.xmlParse(items), xmlParser.xmlParse(main));
            expect(result).toBe('<o>AA</o>');
        }
    });

    describe('resolves href against the stylesheet that contains it', () => {
        it('with relative paths', async () => {
            const files = {
                'sub/a.xsl': '<xsl:import href="../c.xsl"/><xsl:import href="./d/b.xsl"/>',
                'c.xsl': '<xsl:template match="i">C</xsl:template>',
                'sub/d/b.xsl': root
            };
            const fetched: string[] = [];
            expect(await transform('<xsl:import href="sub/a.xsl"/>', files, items, fetched)).toBe('<o>CC</o>');
            expect(fetched).toEqual(['sub/a.xsl', 'c.xsl', 'sub/d/b.xsl']);
        });

        it('with absolute URIs', async () => {
            const files = {
                'https://example.com/x/a.xsl?v=1': '<xsl:import href="../b.xsl"/>',
                'https://example.com/b.xsl': root
            };
            expect(await transform('<xsl:import href="https://example.com/x/a.xsl?v=1"/>', files, items)).toBe('<o>12</o>');
        });

        it('with the stylesheetUri option, for the main stylesheet', async () => {
            const fetched: string[] = [];
            const xmlParser = new XmlParser();
            const xslt = new Xslt({
                stylesheetUri: 'styles/main.xsl',
                fetchFunction: async (uri) => {
                    fetched.push(uri);
                    return '<xsl:stylesheet version="1.0" xmlns:xsl="http://www.w3.org/1999/XSL/Transform"/>';
                }
            });
            await xslt.xsltProcess(
                xmlParser.xmlParse(items),
                xmlParser.xmlParse(
                    '<xsl:stylesheet version="1.0" xmlns:xsl="http://www.w3.org/1999/XSL/Transform">' +
                    '<xsl:import href="a.xsl"/><xsl:import href="/b.xsl"/></xsl:stylesheet>'
                )
            );
            expect(fetched).toEqual(['styles/a.xsl', '/b.xsl']);
        });
    });

    it('accepts a simplified stylesheet, which is a literal result element', async () => {
        const xmlParser = new XmlParser();
        const xslt = new Xslt({
            fetchFunction: async () =>
                '<p xsl:version="1.0" xmlns:xsl="http://www.w3.org/1999/XSL/Transform" n="{count(//i)}">' +
                '<xsl:apply-templates select="//i"/></p>'
        });
        const result = await xslt.xsltProcess(
            xmlParser.xmlParse(items),
            xmlParser.xmlParse(
                '<xsl:stylesheet version="1.0" xmlns:xsl="http://www.w3.org/1999/XSL/Transform">' +
                '<xsl:import href="a.xsl"/><xsl:template match="i">[<xsl:value-of select="."/>]</xsl:template></xsl:stylesheet>'
            )
        );
        expect(result).toBe('<p n="2">[1][2]</p>');
    });
});
