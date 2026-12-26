import assert from 'assert';

import { XmlParser } from "../../src/dom";
import { Xslt } from "../../src/xslt";

describe('xsl:value-of', () => {
    it('Issue 126', async () => {
        const xmlString = `<?xml version="1.0" encoding="UTF-8"?>
        <feed xml:lang="en-US" xmlns="http://www.w3.org/2005/Atom">
        <title>Fergie</title>
        </feed>`

        const xsltString = `<xsl:stylesheet
        version="1.0"
        xmlns:xsl="http://www.w3.org/1999/XSL/Transform"
        xmlns:atom="http://www.w3.org/2005/Atom"
        exclude-result-prefixes="atom"
        >
        
        <xsl:output method="html" version="1.0" encoding="UTF-8" indent="yes"/>

        <xsl:template match="/atom:feed">
            <h1><xsl:value-of select="atom:title"/>'s Web Feed Preview</h1>
        </xsl:template>

        </xsl:stylesheet>
        `

        const xsltClass = new Xslt();
        const xmlParser = new XmlParser();
        const xml = xmlParser.xmlParse(xmlString);
        const xslt = xmlParser.xmlParse(xsltString);

        const outXmlString = await xsltClass.xsltProcess(xml, xslt);

        assert.equal(outXmlString, `<h1>Fergie's Web Feed Preview</h1>`);
    });

        it('XSLT template with text on both sides (issue 109)', async () => {
                const xmlString = `<root>
                    <test name="test1">This text lost</test>
                </root>`;

                const xsltString = `<?xml version="1.0"?>
                <xsl:stylesheet version="1.0" xmlns:xsl="http://www.w3.org/1999/XSL/Transform">
                    <xsl:output method="xml"/>
                    <xsl:template match="/">
                        <span>X<xsl:value-of select="test/@name" />Y</span>
                    </xsl:template>
                </xsl:stylesheet>`;

                const expectedOutString = `<span>Xtest1Y</span>`;

                const xsltClass = new Xslt();
                const xmlParser = new XmlParser();
                const xml = xmlParser.xmlParse(xmlString);
                const xslt = xmlParser.xmlParse(xsltString);

                const outXmlString = await xsltClass.xsltProcess(xml, xslt);

                assert.equal(outXmlString, expectedOutString);
        });

    it('gives the string value of an element with nested elements', async () => {
        const xmlString = '<doc><p>Hello <b><i>world</i></b>!</p></doc>';
        const xsltString =
            '<xsl:stylesheet version="1.0" xmlns:xsl="http://www.w3.org/1999/XSL/Transform">' +
            '<xsl:output method="text"/>' +
            '<xsl:template match="/"><xsl:for-each select="doc/p"><xsl:value-of select="."/></xsl:for-each></xsl:template>' +
            '</xsl:stylesheet>';

        const xsltClass = new Xslt({ outputMethod: 'text' });
        const xmlParser = new XmlParser();
        const output = await xsltClass.xsltProcess(xmlParser.xmlParse(xmlString), xmlParser.xmlParse(xsltString));

        assert.equal(output, 'Hello world!');
    });

    it('includes CDATA sections in the string value of the context element', async () => {
        const xmlString = '<doc><p><![CDATA[a < b]]> and <![CDATA[c]]></p></doc>';
        const xsltString =
            '<xsl:stylesheet version="1.0" xmlns:xsl="http://www.w3.org/1999/XSL/Transform">' +
            '<xsl:output method="text"/>' +
            '<xsl:template match="p"><xsl:value-of select="."/></xsl:template>' +
            '</xsl:stylesheet>';

        const xsltClass = new Xslt({ outputMethod: 'text' });
        const xmlParser = new XmlParser();
        const output = await xsltClass.xsltProcess(xmlParser.xmlParse(xmlString), xmlParser.xmlParse(xsltString));

        assert.equal(output, 'a < b and c');
    });

    describe('disable-output-escaping', () => {
        const stylesheet = (attributes: string): string => `<?xml version="1.0"?><xsl:stylesheet version="1.0" xmlns:xsl="http://www.w3.org/1999/XSL/Transform">` +
            `<xsl:template match="/"><r><xsl:value-of select="'&lt;b&gt;x&lt;/b&gt;'" ${attributes}/></r></xsl:template>` +
            `</xsl:stylesheet>`;

        const transform = (attributes: string): Promise<string> => {
            const xmlParser = new XmlParser();
            return new Xslt().xsltProcess(xmlParser.xmlParse('<root/>'), xmlParser.xmlParse(stylesheet(attributes)));
        };

        it('writes the value unescaped when the attribute is yes', async () => {
            assert.equal(await transform('disable-output-escaping="yes"'), '<r><b>x</b></r>');
        });

        it('escapes the value by default', async () => {
            assert.equal(await transform(''), '<r>&lt;b&gt;x&lt;/b&gt;</r>');
        });

        it('escapes the value when the attribute is no', async () => {
            assert.equal(await transform('disable-output-escaping="no"'), '<r>&lt;b&gt;x&lt;/b&gt;</r>');
        });
    });

    describe('sequences and separator (XSLT 2.0+)', () => {
        const transform = (version: string, body: string): Promise<string> => {
            const xmlParser = new XmlParser();
            const stylesheet =
                `<xsl:stylesheet version="${version}" xmlns:xsl="http://www.w3.org/1999/XSL/Transform">` +
                `<xsl:template match="/"><r>${body}</r></xsl:template></xsl:stylesheet>`;
            return new Xslt().xsltProcess(
                xmlParser.xmlParse('<root><a>1</a><a>2</a><a>3</a></root>'),
                xmlParser.xmlParse(stylesheet)
            );
        };

        it('outputs only the first node in XSLT 1.0', async () => {
            assert.equal(await transform('1.0', '<xsl:value-of select="root/a"/>'), '<r>1</r>');
        });

        it('joins every node with a space by default', async () => {
            assert.equal(await transform('2.0', '<xsl:value-of select="root/a"/>'), '<r>1 2 3</r>');
        });

        it('joins every node with the separator', async () => {
            assert.equal(await transform('2.0', '<xsl:value-of select="root/a" separator=", "/>'), '<r>1, 2, 3</r>');
        });

        it('accepts an empty separator', async () => {
            assert.equal(await transform('2.0', '<xsl:value-of select="root/a" separator=""/>'), '<r>123</r>');
        });

        it('evaluates the separator as an attribute value template', async () => {
            assert.equal(
                await transform('2.0', `<xsl:value-of select="root/a" separator="{'/'}"/>`),
                '<r>1/2/3</r>'
            );
        });

        it('converts atomic values and keeps them alongside nodes', async () => {
            assert.equal(
                await transform('3.0', `<xsl:value-of select="(root/a[1], 2.5, true(), 'z')" separator="-"/>`),
                '<r>1-2.5-true-z</r>'
            );
        });

        it('joins a comma sequence in XSLT 2.0', async () => {
            assert.equal(await transform('2.0', '<xsl:value-of select="(1, 2, 3)" separator="-"/>'), '<r>1-2-3</r>');
        });

        it('joins the results of a function call step', async () => {
            assert.equal(
                await transform('2.0', '<xsl:value-of select="root/a/string()" separator="+"/>'),
                '<r>1+2+3</r>'
            );
        });

        it('outputs nothing for the empty sequence', async () => {
            assert.equal(await transform('2.0', '<xsl:value-of select="()"/>'), '<r></r>');
        });

        it('takes the value from the content when there is no select', async () => {
            assert.equal(
                await transform('2.0', '<xsl:value-of>abc<xsl:value-of select="root/a[2]"/></xsl:value-of>'),
                '<r>abc2</r>'
            );
        });

        it('joins the items of the content with the separator', async () => {
            assert.equal(
                await transform('2.0', '<xsl:value-of separator="|"><xsl:sequence select="root/a"/></xsl:value-of>'),
                '<r>1|2|3</r>'
            );
        });

        it('honours disable-output-escaping on the joined value', async () => {
            assert.equal(
                await transform('2.0', '<xsl:value-of select="root/a" separator="&lt;br/&gt;" disable-output-escaping="yes"/>'),
                '<r>1<br/>2<br/>3</r>'
            );
        });

        it('rejects both a select attribute and content', async () => {
            await assert.rejects(transform('2.0', '<xsl:value-of select="root/a">x</xsl:value-of>'), /XTSE0870/);
        });

        it('accepts comments and whitespace together with a select attribute', async () => {
            assert.equal(await transform('2.0', '<xsl:value-of select="root/a[1]"> <!-- c --> </xsl:value-of>'), '<r>1</r>');
        });

        it('requires a select attribute in XSLT 1.0', async () => {
            await assert.rejects(transform('1.0', '<xsl:value-of/>'), /XTSE0010/);
        });
    });
});
