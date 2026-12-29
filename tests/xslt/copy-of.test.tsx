import assert from 'assert';

import { Xslt, XmlParser } from '../../src/index';

describe('xsl:copy-of', () => {
    it('keeps comment content stable across repeated identity transforms', async () => {
        const xslt = new Xslt();
        const xmlParser = new XmlParser();

        const xmlInput = '<root><!--1234567890 1234567890--></root>';
        const stylesheet = xmlParser.xmlParse(`<xsl:stylesheet version="1.0" xmlns:xsl="http://www.w3.org/1999/XSL/Transform">
    <xsl:template match="/">
        <xsl:copy-of select="."/>
    </xsl:template>
</xsl:stylesheet>`);

        const firstInputDoc = xmlParser.xmlParse(xmlInput);
        const firstPass = await xslt.xsltProcess(firstInputDoc, stylesheet);
        assert.equal(firstPass, xmlInput);

        const secondInputDoc = xmlParser.xmlParse(firstPass);
        const secondPass = await xslt.xsltProcess(secondInputDoc, stylesheet);
        assert.equal(secondPass, firstPass);
    });

    it('keeps empty comments stable across repeated identity transforms', async () => {
        const xslt = new Xslt();
        const xmlParser = new XmlParser();

        const xmlInput = '<root><!----></root>';
        const stylesheet = xmlParser.xmlParse(`<xsl:stylesheet version="1.0" xmlns:xsl="http://www.w3.org/1999/XSL/Transform">
    <xsl:template match="/">
        <xsl:copy-of select="."/>
    </xsl:template>
</xsl:stylesheet>`);

        const firstInputDoc = xmlParser.xmlParse(xmlInput);
        const firstPass = await xslt.xsltProcess(firstInputDoc, stylesheet);
        assert.equal(firstPass, xmlInput);

        const secondInputDoc = xmlParser.xmlParse(firstPass);
        const secondPass = await xslt.xsltProcess(secondInputDoc, stylesheet);
        assert.equal(secondPass, firstPass);
    });

    it('Trivial', async () => {
        const xmlSource = `<?xml version="1.0" encoding="UTF-8"?>
            <test>
                <A>
                    <B>
                        <D><![CDATA[Hello]]></D>
                    </B>
                    <C>
                        <D><![CDATA[World]]></D>
                    </C>
                </A>
            </test>`;

        const xsltSource = `<xsl:stylesheet xmlns:xsl="http://www.w3.org/1999/XSL/Transform" version="1.0">
            <xsl:output method="html" version="4.0" encoding="utf-8" omit-xml-declaration="yes" />
            <xsl:template match="/test">
                <xsl:variable name="varA" select="A/B/D" />
                <xsl:variable name="varB" select="A/C/D" />
                <h1>
                    <xsl:copy-of select="$varA" />-<xsl:copy-of select="$varB" />
                </h1>
            </xsl:template>
        </xsl:stylesheet>`;

        const xsltClass = new Xslt();
        const xmlParser = new XmlParser();
        const xml = xmlParser.xmlParse(xmlSource);
        const xslt = xmlParser.xmlParse(xsltSource);
        const html = await xsltClass.xsltProcess(xml, xslt);
        assert.equal(html, '<h1><D>Hello</D>-<D>World</D></h1>');
    });

    it('copies namespace nodes as declarations', async () => {
        const xmlParser = new XmlParser();
        const stylesheet = xmlParser.xmlParse(`<xsl:stylesheet version="1.0" xmlns:xsl="http://www.w3.org/1999/XSL/Transform">
            <xsl:template match="/"><o><xsl:copy-of select="/*/namespace::*"/></o></xsl:template>
        </xsl:stylesheet>`);
        // The default namespace is not copied: `o` is in no namespace.
        const document = xmlParser.xmlParse('<r xmlns="urn:d" xmlns:q="urn:q"/>');

        assert.equal(await new Xslt().xsltProcess(document, stylesheet), '<o xmlns:q="urn:q"/>');
    });

    it.each([
        '<!DOCTYPE r>',
        '<?xml version="1.0"?>\n<!DOCTYPE r SYSTEM "r.dtd">\n',
        '<!DOCTYPE r [<!ELEMENT r ANY><!ENTITY a "]>">]>'
    ])('copies a document that starts with %s', async (prolog) => {
        const xmlParser = new XmlParser();
        const stylesheet = xmlParser.xmlParse(`<xsl:stylesheet version="1.0" xmlns:xsl="http://www.w3.org/1999/XSL/Transform">
            <xsl:template match="@*|node()"><xsl:copy><xsl:apply-templates select="@*|node()"/></xsl:copy></xsl:template>
        </xsl:stylesheet>`);

        const result = await new Xslt().xsltProcess(xmlParser.xmlParse(`${prolog}<r a="1"><i>1</i></r>`), stylesheet);
        assert.equal(result, '<r a="1"><i>1</i></r>');
    });
});

describe('xsl:copy-of and xsl:copy with atomic values', () => {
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

    it('write the values separated by a space', async () => {
        assert.equal(
            await transform('<xsl:copy-of select="(1, 2, 3)"/>'),
            '<o>1 2 3</o>'
        );
        assert.equal(
            await transform('<xsl:for-each select="1 to 3"><xsl:copy/></xsl:for-each>'),
            '<o>1 2 3</o>'
        );
    });

    it('do not separate them in XSLT 1.0', async () => {
        assert.equal(
            await transform('<xsl:copy-of select="1"/><xsl:copy-of select="2"/>', '1.0'),
            '<o>12</o>'
        );
    });

    describe('namespace declarations', () => {
        const source = '<r xmlns:q="urn:q" xmlns:z="urn:z"><q:e xmlns:y="urn:y" q:a="1" xml:lang="en"/></r>';
        const run = (content: string) => {
            const xmlParser = new XmlParser();
            return new Xslt().xsltProcess(
                xmlParser.xmlParse(source),
                xmlParser.xmlParse(
                    '<xsl:stylesheet version="2.0" xmlns:xsl="http://www.w3.org/1999/XSL/Transform">' +
                        `<xsl:template match="/">${content}</xsl:template></xsl:stylesheet>`
                )
            );
        };

        it('are copied, even if they are not used', async () => {
            assert.equal(await run('<xsl:copy-of select="."/>'), source);
            assert.equal(await run('<xsl:for-each select="r"><xsl:copy/></xsl:for-each>'), '<r xmlns:q="urn:q" xmlns:z="urn:z"/>');
        });

        it('are only copied if they are used with copy-namespaces="no"', async () => {
            assert.equal(
                await run('<xsl:copy-of select="." copy-namespaces="no"/>'),
                '<r><q:e xmlns:q="urn:q" q:a="1" xml:lang="en"/></r>'
            );
            assert.equal(await run('<xsl:for-each select="r"><xsl:copy copy-namespaces="no"/></xsl:for-each>'), '<r/>');
        });
    });
});
