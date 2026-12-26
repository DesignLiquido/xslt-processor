import assert from 'assert';

import { Xslt, XmlParser } from '../../src/index';

describe('xsl:template match patterns', () => {
    let xslt: Xslt;
    let xmlParser: XmlParser;

    beforeEach(() => {
        xslt = new Xslt();
        xmlParser = new XmlParser();
    });

    it('matches //message when nested under a child element', async () => {
        const xml = xmlParser.xmlParse('<page><child><message>Hello World.</message></child></page>');
        const stylesheet = xmlParser.xmlParse(`<xsl:stylesheet version="1.0" xmlns:xsl="http://www.w3.org/1999/XSL/Transform">
    <xsl:template match="//message">
        <div><xsl:value-of select="."/></div>
    </xsl:template>
</xsl:stylesheet>`);
        const result = await xslt.xsltProcess(xml, stylesheet);
        expect(result).toBe('<div>Hello World.</div>');
    });

    it('matches with explicit absolute path /page/child/message', async () => {
        const xml = xmlParser.xmlParse('<page><child><message>Hello World.</message></child></page>');
        const stylesheet = xmlParser.xmlParse(`<xsl:stylesheet version="1.0" xmlns:xsl="http://www.w3.org/1999/XSL/Transform">
    <xsl:template match="/page/child/message">
        <div><xsl:value-of select="."/></div>
    </xsl:template>
</xsl:stylesheet>`);
        const result = await xslt.xsltProcess(xml, stylesheet);
        expect(result).toBe('<div>Hello World.</div>');
    });

    it('matches //message when element is a direct child of root', async () => {
        const xml = xmlParser.xmlParse('<page><message>Hello World.</message></page>');
        const stylesheet = xmlParser.xmlParse(`<xsl:stylesheet version="1.0" xmlns:xsl="http://www.w3.org/1999/XSL/Transform">
    <xsl:template match="//message">
        <div><xsl:value-of select="."/></div>
    </xsl:template>
</xsl:stylesheet>`);
        const result = await xslt.xsltProcess(xml, stylesheet);
        expect(result).toBe('<div>Hello World.</div>');
    });

    it('matches id() patterns', async () => {
        const xmlParser = new XmlParser();
        const stylesheet = xmlParser.xmlParse(`<xsl:stylesheet version="1.0" xmlns:xsl="http://www.w3.org/1999/XSL/Transform">
            <xsl:output method="text"/>
            <xsl:template match="/"><xsl:apply-templates select="//i | //q"/></xsl:template>
            <xsl:template match="i">i</xsl:template>
            <xsl:template match="q">q</xsl:template>
            <xsl:template match="id('b')">I</xsl:template>
            <xsl:template match="id('b')/q">Q</xsl:template>
        </xsl:stylesheet>`);
        const document = xmlParser.xmlParse('<r><i xml:id="a"><q/></i><i xml:id="b"><q/></i></r>');

        expect(await new Xslt().xsltProcess(document, stylesheet)).toBe('iqIQ');
    });

    describe('without a template for the document node', () => {
        const document = '<!-- c --><?p d?><r a="1"><i>1</i><i>2</i></r><!-- e -->';

        const transform = async (content: string) => {
            const parser = new XmlParser();
            const stylesheet = parser.xmlParse(
                `<xsl:stylesheet version="1.0" xmlns:xsl="http://www.w3.org/1999/XSL/Transform">${content}</xsl:stylesheet>`
            );
            return new Xslt().xsltProcess(parser.xmlParse(document), stylesheet);
        };

        it('processes all the children of the document in an identity transform', async () => {
            const result = await transform(
                '<xsl:template match="@*|node()"><xsl:copy><xsl:apply-templates select="@*|node()"/></xsl:copy></xsl:template>'
            );
            expect(result).toBe(document);
        });

        it.each(['/r/i', '//i', 'r/i', 'i'])('processes all the nodes that match "%s"', async (pattern) => {
            const result = await transform(`<xsl:template match="${pattern}">[<xsl:value-of select="."/>]</xsl:template>`);
            expect(result).toBe('[1][2]');
        });

        it('counts the position of the document element among its siblings', async () => {
            const result = await transform(
                '<xsl:template match="r"><xsl:value-of select="position()"/>/<xsl:value-of select="last()"/></xsl:template>'
            );
            expect(result).toBe('3/4');
        });

        it('has the global variables in scope', async () => {
            const result = await transform(
                '<xsl:variable name="g" select="\'G\'"/><xsl:template match="i"><xsl:value-of select="$g"/></xsl:template>'
            );
            expect(result).toBe('GG');
        });
    });
});

describe('templates for atomic values (XSLT 3.0)', () => {
    const transform = async (body: string, version = '2.0', topLevel = '', parameters: any[] = []) => {
        const xmlParser = new XmlParser();
        return new Xslt({ parameters }).xsltProcess(
            xmlParser.xmlParse('<r><i k="a">1</i><i k="b">2</i><i k="a">3</i></r>'),
            xmlParser.xmlParse(
                `<xsl:stylesheet version="${version}" xmlns:xsl="http://www.w3.org/1999/XSL/Transform"
                    xmlns:xs="http://www.w3.org/2001/XMLSchema" xmlns:f="urn:f" exclude-result-prefixes="xs f">
                ${topLevel}<xsl:template match="/"><o>${body}</o></xsl:template></xsl:stylesheet>`
            )
        );
    };

    it('match with a pattern that starts with a dot', async () => {
        assert.equal(
            await transform(`<xsl:apply-templates select="(1, 'a', /r/i[1])"/>`,
                '3.0',
                '<xsl:template match=".[. instance of xs:integer]">[<xsl:value-of select="."/>]</xsl:template>' +
                '<xsl:template match=".">(<xsl:value-of select="."/>)</xsl:template><xsl:template match="i">I</xsl:template>'),
            '<o>[1](a)I</o>'
        );
    });

    it('do not match with text(), and the built-in template writes the value', async () => {
        assert.equal(
            await transform('<xsl:apply-templates select="(1, 2)"/>', '3.0', '<xsl:template match="text()">T</xsl:template>'),
            '<o>12</o>'
        );
    });
});
