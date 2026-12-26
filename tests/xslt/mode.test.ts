// Specification: https://www.w3.org/TR/xslt20/#modes

import { Xslt, XmlParser } from '../../src';

describe('Modes', () => {
    /** Runs a stylesheet that may import the one in `imported`, as `a.xsl`. */
    const transform = (content: string, attributes = '', imported = '') => {
        const xmlParser = new XmlParser();
        const stylesheet = (text: string, extra: string) =>
            `<xsl:stylesheet version="2.0" xmlns:xsl="http://www.w3.org/1999/XSL/Transform" ${extra}>${text}</xsl:stylesheet>`;
        return new Xslt({ fetchFunction: async () => stylesheet(imported, 'xmlns:q="urn:p"') }).xsltProcess(
            xmlParser.xmlParse('<r><i><b/></i></r>'),
            xmlParser.xmlParse(stylesheet(content, attributes))
        );
    };

    /** Applies the templates to `i` in each mode. */
    const start = (...modes: string[]) =>
        '<xsl:template match="/">' +
        modes.map((mode) => `<xsl:apply-templates select="//i" ${mode && `mode="${mode}"`}/>,`).join('') +
        '</xsl:template>';

    describe('of xsl:template', () => {
        it('may be more than one', async () => {
            const main = start('a', 'b', 'c', '') + '<xsl:template match="i" mode="a\n b">X</xsl:template>';
            expect(await transform(main)).toBe('X,X,,,');
        });

        it('may include #default', async () => {
            const main = start('a', '', 'b') + '<xsl:template match="i" mode="#default a">X</xsl:template>';
            expect(await transform(main)).toBe('X,X,,');
        });

        it('may be #all, that includes the default mode', async () => {
            const main = start('a', '', '#default') + '<xsl:template match="i" mode="#all">X</xsl:template>';
            expect(await transform(main)).toBe('X,X,X,');
        });

        it('cannot be #all and other modes', async () => {
            const main = start('a') + '<xsl:template match="i" mode="#all a">X</xsl:template>';
            await expect(transform(main)).rejects.toThrow('XTSE0550');
        });
    });

    describe('of xsl:apply-templates', () => {
        const rules =
            '<xsl:template match="b">default</xsl:template><xsl:template match="b" mode="a">a</xsl:template>' +
            '<xsl:template match="b" mode="z">z</xsl:template>';

        it('may be #current', async () => {
            const main = start('a', 'z', '') + rules +
                '<xsl:template match="i" mode="#all"><xsl:apply-templates mode="#current"/></xsl:template>';
            expect(await transform(main)).toBe('a,z,default,');
        });

        it('may be #default', async () => {
            const main = start('a') + rules +
                '<xsl:template match="i" mode="a"><xsl:apply-templates mode="#default"/></xsl:template>';
            expect(await transform(main)).toBe('default,');
        });

        it('is the default one when it is not given, not the current one', async () => {
            const main = start('a') + rules +
                '<xsl:template match="i" mode="a"><xsl:apply-templates/></xsl:template>';
            expect(await transform(main)).toBe('default,');
        });

        it('keeps the current mode in named templates, xsl:for-each and built-in templates', async () => {
            const main = start('a') + rules +
                '<xsl:template match="i" mode="a"><xsl:call-template name="n"/></xsl:template>' +
                '<xsl:template name="n"><xsl:for-each select="..">' +
                '<xsl:apply-templates select="i/b" mode="#current"/></xsl:for-each></xsl:template>';
            expect(await transform(main)).toBe('a,');

            const builtIn = '<xsl:template match="/"><xsl:apply-templates mode="a"/></xsl:template>' + rules +
                '<xsl:template match="i" mode="a"><xsl:apply-templates mode="#current"/></xsl:template>';
            expect(await transform(builtIn)).toBe('a');
        });

        it('is the default mode for #current in a global variable', async () => {
            const main = '<xsl:variable name="v"><xsl:apply-templates select="//b" mode="#current"/></xsl:variable>' +
                rules + '<xsl:template match="/"><xsl:value-of select="$v"/></xsl:template>';
            expect(await transform(main)).toBe('default');
        });
    });

    it('is compared by namespace, not by prefix', async () => {
        const main = '<xsl:import href="a.xsl"/>' + start('p:m', 'o:m', 'm');
        const imported = '<xsl:template match="i" mode="q:m">X</xsl:template>';
        expect(await transform(main, 'xmlns:p="urn:p" xmlns:o="urn:o"', imported)).toBe('X,,,');
    });
});
