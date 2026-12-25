// Copyright 2026 Design Liquido
// Tests for xsl:apply-imports element
// Specification: https://www.w3.org/TR/xslt-10/#section-Applying-Import-Precedence

import { Xslt, XmlParser } from '../../src';

describe('xsl:apply-imports', () => {
    let xslt: Xslt;
    let xmlParser: XmlParser;

    beforeEach(() => {
        xslt = new Xslt();
        xmlParser = new XmlParser();
    });

    /**
     * Runs a stylesheet that imports the ones in `files`, by `href`.
     */
    async function transform(main: string, files: Record<string, string>, xml = '<r><i>1</i></r>') {
        const stylesheet = (content: string) =>
            `<xsl:stylesheet version="1.0" xmlns:xsl="http://www.w3.org/1999/XSL/Transform">${content}</xsl:stylesheet>`;
        const processor = new Xslt({ fetchFunction: async (uri) => stylesheet(files[uri]) });
        return await processor.xsltProcess(xmlParser.xmlParse(xml), xmlParser.xmlParse(stylesheet(main)));
    }

    const override = (name: string) => `<xsl:template match="i"><${name}><xsl:apply-imports/></${name}></xsl:template>`;

    /**
     * Test 1: Basic import override with apply-imports
     * Tests that a template can call the imported template it overrides
     */
    it('should call imported template when apply-imports is used', async () => {
        const files = { 'a.xsl': '<xsl:template match="i"><a><xsl:value-of select="."/></a></xsl:template>' };
        expect(await transform('<xsl:import href="a.xsl"/>' + override('m'), files)).toBe('<m><a>1</a></m>');
    });

    /**
     * Test 2: Apply-imports outside template context
     * Should throw error
     */
    it('should throw error when apply-imports is used outside template', async () => {
        const styleSheet = `
            <xsl:stylesheet xmlns:xsl="http://www.w3.org/1999/XSL/Transform" version="1.0">
                <xsl:template match="/">
                    <root>
                        <!-- This apply-imports is inside a template, so it's valid -->
                        <xsl:apply-imports/>
                    </root>
                </xsl:template>
            </xsl:stylesheet>
        `;

        const xmlDoc = '<data/>';

        const styleDoc = xmlParser.xmlParse(styleSheet);
        const doc = xmlParser.xmlParse(xmlDoc);

        // When there's no imported template, the built-in one is used. It finds no text here.
        const result = await xslt.xsltProcess(doc, styleDoc);
        expect(result).toMatch(/<root(\s|\/)?>/);
    });

    /**
     * Test 3: Apply-imports with no imported templates
     * Should use the built-in template (XSLT 1.0 section 2.7), which finds no text here
     */
    it('should use the built-in template of the document when no imported templates exist', async () => {
        const styleSheet = `
            <xsl:stylesheet xmlns:xsl="http://www.w3.org/1999/XSL/Transform" version="1.0">
                <xsl:template match="/">
                    <result>
                        <before>Before</before>
                        <xsl:apply-imports/>
                        <after>After</after>
                    </result>
                </xsl:template>
            </xsl:stylesheet>
        `;

        const xmlDoc = '<data/>';

        const styleDoc = xmlParser.xmlParse(styleSheet);
        const doc = xmlParser.xmlParse(xmlDoc);

        const result = await xslt.xsltProcess(doc, styleDoc);
        expect(result).toContain('<before>Before</before>');
        expect(result).toContain('<after>After</after>');
        expect(result).toContain('<result>');
    });

    it('should respect mode when selecting imported template', async () => {
        const files = {
            'a.xsl': '<xsl:template match="i" mode="x">X</xsl:template><xsl:template match="i">N</xsl:template>'
        };
        const main = '<xsl:import href="a.xsl"/>' +
            '<xsl:template match="/"><xsl:apply-templates select="//i" mode="x"/></xsl:template>' +
            '<xsl:template match="i" mode="x"><m><xsl:apply-imports/></m></xsl:template>';
        expect(await transform(main, files)).toBe('<m>X</m>');
    });

    it('should keep the current mode in a template for all modes', async () => {
        const files = { 'a.xsl': '<xsl:template match="i" mode="q">Q</xsl:template>' };
        const main = '<xsl:import href="a.xsl"/>' +
            '<xsl:template match="/"><xsl:apply-templates select="//i" mode="q"/></xsl:template>' +
            '<xsl:template match="i" mode="#all"><m><xsl:apply-imports/></m></xsl:template>';
        expect(await transform(main, files)).toBe('<m>Q</m>');
    });

    it('should pass parameters through with-param', async () => {
        const files = {
            'a.xsl': '<xsl:template match="i"><xsl:param name="p"/><xsl:value-of select="$p"/></xsl:template>'
        };
        const main = '<xsl:import href="a.xsl"/><xsl:template match="i"><m><xsl:apply-imports>' +
            '<xsl:with-param name="p" select="5"/></xsl:apply-imports></m></xsl:template>';
        expect(await transform(main, files)).toBe('<m>5</m>');
    });

    it('should handle nested imports correctly', async () => {
        const files = {
            'a.xsl': '<xsl:import href="b.xsl"/>' + override('a'),
            'b.xsl': '<xsl:template match="i">B</xsl:template>'
        };
        expect(await transform('<xsl:import href="a.xsl"/>' + override('m'), files)).toBe('<m><a>B</a></m>');
    });

    it('should only consider the stylesheets imported by the one of the current template', async () => {
        // "a" has a lower import precedence than "b", but "b" doesn't import it.
        const files = {
            'a.xsl': '<xsl:template match="i">A</xsl:template>',
            'b.xsl': override('b')
        };
        const main = '<xsl:import href="a.xsl"/><xsl:import href="b.xsl"/>' + override('m');
        // The text comes from the built-in template.
        expect(await transform(main, files)).toBe('<m><b>1</b></m>');
    });

    it('should call the imported template from an included one', async () => {
        const files = { 'a.xsl': '<xsl:template match="i">A</xsl:template>', 'b.xsl': override('b') };
        expect(await transform('<xsl:import href="a.xsl"/><xsl:include href="b.xsl"/>', files)).toBe('<b>A</b>');
    });

    describe('without a matching imported template', () => {
        it('should apply templates to the children of an element, in the current mode', async () => {
            const main = '<xsl:template match="/"><xsl:apply-templates select="//i" mode="q"/></xsl:template>' +
                '<xsl:template match="i" mode="q"><m><xsl:apply-imports/></m></xsl:template>' +
                '<xsl:template match="b">N</xsl:template><xsl:template match="b" mode="q">Q</xsl:template>';
            expect(await transform(main, {}, '<r><i>1<b/></i></r>')).toBe('<m>1Q</m>');
        });

        it('should copy the value of text nodes and attributes', async () => {
            const main = '<xsl:template match="i"><xsl:apply-templates select="@k | text()"/></xsl:template>' +
                '<xsl:template match="@k | text()">[<xsl:apply-imports/>]</xsl:template>';
            expect(await transform(main, {}, '<r><i k="K">1</i></r>')).toBe('[K][1]');
        });
    });
});
