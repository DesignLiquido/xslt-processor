/* eslint-disable no-undef */

// Copyright 2023-2026 Design Liquido
// Copyright 2018 Johannes Wilm
// Copyright 2006, Google Inc.
// All Rights Reserved.
//
// Unit test for the XSLT processor.
//
// Author: Steffen Meschkat <mesch@google.com>
//         Johannes Wilm <johannes@fiduswriter.org>
import assert from 'assert';

import { XmlParser } from '../../src/dom';
import { Xslt } from '../../src/xslt';

describe('xslt', () => {
    describe('options', () => {
        const transform = async (...options: ConstructorParameters<typeof Xslt>) => {
            const xmlParser = new XmlParser();
            const xslt = xmlParser.xmlParse(
                '<xsl:stylesheet version="1.0" xmlns:xsl="http://www.w3.org/1999/XSL/Transform">' +
                '<xsl:template match="/"><r><a/><b>1 &lt; 2</b></r></xsl:template></xsl:stylesheet>'
            );
            return await new Xslt(...options).xsltProcess(xmlParser.xmlParse('<d/>'), xslt);
        };

        it.each([
            ['no options', undefined],
            ['an empty object', {}],
            ['an unrelated option', { parameters: [] }],
            ['undefined values', { cData: undefined, escape: undefined, selfClosingTags: undefined }]
        ])('escape and selfClosingTags are on with %s', async (_name, options) => {
            expect(await transform(options)).toBe('<r><a/><b>1 &lt; 2</b></r>');
        });

        it('turning one off leaves the others on', async () => {
            expect(await transform({ escape: false })).toBe('<r><a/><b>1 < 2</b></r>');
            expect(await transform({ selfClosingTags: false })).toBe('<r><a></a><b>1 &lt; 2</b></r>');
        });

        it('cData is on unless it is turned off', () => {
            expect(new Xslt({ parameters: [] }).options.cData).toBe(true);
            expect(new Xslt({ cData: false }).options.cData).toBe(false);
        });
    });

    describe('xsl:template', () => {
        it('Trivial', async () => {
            const xmlString = (
                `<root>
                    <typeA />
                    <typeB />
                </root>`
            );

            const xsltString = `<xsl:stylesheet version="1.0" xmlns:xsl="http://www.w3.org/1999/XSL/Transform">
                <xsl:output method="xml" version="1.0" encoding="utf-8" indent="yes" />
                <xsl:template match="*|/*">
                    <outputUnknown original-name="{name(.)}">
                        <xsl:apply-templates select="*" />
                    </outputUnknown>
                </xsl:template>
                <xsl:template match="typeA">
                    <outputA />
                </xsl:template>
                <xsl:template match="/*/typeB">
                    <outputB>I have text!</outputB>
                </xsl:template>
            </xsl:stylesheet>`

            // Needs to be this way. `isomorphic-jsx rewrites `<outputA />` as `<outputA></outputA>`.
            // `indent="yes"` is declared in the stylesheet's `<xsl:output>`, so the result
            // is pretty-printed (2-space indent) since `outputUnknown`'s children are all elements.
            const expectedOutString =
                `<outputUnknown original-name="root">\n` +
                `  <outputA/>\n` +
                `  <outputB>I have text!</outputB>\n` +
                `</outputUnknown>`;

            const xsltClass = new Xslt();
            const xmlParser = new XmlParser();
            const xml = xmlParser.xmlParse(xmlString);
            const xslt = xmlParser.xmlParse(xsltString);
            const outXmlString = await xsltClass.xsltProcess(
                xml,
                xslt
            );

            assert.equal(outXmlString, expectedOutString);
        });

        it('Variables can use function names', async () => {
            const xmlString = `<root/>`;

            const xsltString = `<xsl:stylesheet version="1.0" xmlns:xsl="http://www.w3.org/1999/XSL/Transform">
                <xsl:template match="/">
                    <out>
                        <xsl:variable name="name">a</xsl:variable>
                        <xsl:if test="$name = 'a'">A</xsl:if>
                    </out>
                </xsl:template>
            </xsl:stylesheet>`;

            const xsltClass = new Xslt();
            const xmlParser = new XmlParser();
            const xml = xmlParser.xmlParse(xmlString);
            const xslt = xmlParser.xmlParse(xsltString);
            const outXmlString = await xsltClass.xsltProcess(xml, xslt);

            assert.equal(outXmlString, '<out>A</out>');
        });

        // The three examples below from Marco Balestra illustrate
        // the difference between triggering `<xsl:template>` vs. triggering
        // `<xsl:apply-templates>`:
        //
        // - For the top input node, only one `<xsl:template>` is triggered.
        // it should follow a "best match heuristic" (to be implemented);
        // - For `<xsl:apply-templates>`, all the templates can be triggered,
        // except the template that started the processing.
        // For more information: https://github.com/DesignLiquido/xslt-processor/pull/62#issuecomment-1636684453

        it('Example 1 from Marco', async () => {
            const xmlString = (
                `<root>
                    <typeA />
                    <typeB />
                </root>`
            );

            const xsltString = `<xsl:stylesheet version="1.0" xmlns:xsl="http://www.w3.org/1999/XSL/Transform">
                <xsl:output method="xml" version="1.0" encoding="utf-8" indent="yes" />
                <xsl:template match="*|/*">
                    <outputUnknown original-name="{name(.)}">
                        <subnode>Custom text</subnode>
                        <xsl:apply-templates select="*" />
                    </outputUnknown>
                </xsl:template>
                <xsl:template match="typeA">
                    <outputA>
                        <yep />
                    </outputA>
                </xsl:template>
                <xsl:template match="/*/typeB">
                    <outputB foo="bar">I have text!</outputB>
                </xsl:template>
            </xsl:stylesheet>`;

            const expectedOutString =
                `<outputUnknown original-name="root">\n` +
                `  <subnode>Custom text</subnode>\n` +
                `  <outputA>\n` +
                `    <yep/>\n` +
                `  </outputA>\n` +
                `  <outputB foo="bar">I have text!</outputB>\n` +
                `</outputUnknown>`;

            const xsltClass = new Xslt();
            const xmlParser = new XmlParser();
            const xml = xmlParser.xmlParse(xmlString);
            const xslt = xmlParser.xmlParse(xsltString);
            const outXmlString = await xsltClass.xsltProcess(
                xml,
                xslt
            );

            assert.equal(outXmlString, expectedOutString);
        });

        it('Example 2 from Marco', async () => {
            const xmlString = (
                `<root>
                    <typeA />
                    <typeB />
                </root>`
            );

            const xsltString = `<xsl:stylesheet version="1.0" xmlns:xsl="http://www.w3.org/1999/XSL/Transform">
                <xsl:output method="xml" version="1.0" encoding="utf-8" indent="yes" />
                <xsl:template match="*|/*">
                    <outputUnknown original-name="{name(.)}">
                        <xsl:apply-templates select="*" />
                    </outputUnknown>
                </xsl:template>
                <xsl:template match="typeA">
                    <outputA>
                        <yep />
                    </outputA>
                </xsl:template>
                <xsl:template match="/*/typeB">
                    <outputB foo="bar">I have text!</outputB>
                </xsl:template>
            </xsl:stylesheet>`;

            const expectedOutString =
                `<outputUnknown original-name="root">\n` +
                `  <outputA>\n` +
                `    <yep/>\n` +
                `  </outputA>\n` +
                `  <outputB foo="bar">I have text!</outputB>\n` +
                `</outputUnknown>`;

            const xsltClass = new Xslt();
            const xmlParser = new XmlParser();
            const xml = xmlParser.xmlParse(xmlString);
            const xslt = xmlParser.xmlParse(xsltString);
            const outXmlString = await xsltClass.xsltProcess(
                xml,
                xslt
            );

            assert.equal(outXmlString, expectedOutString);
        });

        it('Example 3 from Marco', async () => {
            const xmlString = (
                `<root>
                    <typeA />
                    <typeB />
                </root>`
            );

            const xsltString = `<xsl:stylesheet version="1.0" xmlns:xsl="http://www.w3.org/1999/XSL/Transform">
                <xsl:output method="xml" version="1.0" encoding="utf-8" indent="yes" />
                <xsl:template match="*|/*">
                    <outputUnknown original-name="{name(.)}">
                        <xsl:apply-templates select="*" />
                    </outputUnknown>
                </xsl:template>
                <xsl:template match="typeA">
                    <outputA />
                </xsl:template>
                <xsl:template match="/*/typeB">
                    <outputB foo="bar">I have text!</outputB>
                </xsl:template>
            </xsl:stylesheet>`;

            const expectedOutString =
                `<outputUnknown original-name="root">\n` +
                `  <outputA/>\n` +
                `  <outputB foo="bar">I have text!</outputB>\n` +
                `</outputUnknown>`;

            const xsltClass = new Xslt();
            const xmlParser = new XmlParser();
            const xml = xmlParser.xmlParse(xmlString);
            const xslt = xmlParser.xmlParse(xsltString);
            const outXmlString = await xsltClass.xsltProcess(
                xml,
                xslt
            );

            assert.equal(outXmlString, expectedOutString);
        });
    });

    describe('xsl:text', () => {
        // Note: `disable-output-escaping` only works with escaped entities like `&lt;!DOCTYPE html&gt;`.
        // Direct DOCTYPE declarations in XSLT (e.g., `<!DOCTYPE html>`) violate XML well-formedness rules
        // and will cause parsing errors. The feature correctly converts escaped content to literal markup.
        it('disable-output-escaping, XML/HTML entities', async () => {
            const xml = `<anything></anything>`;
            const xslt = `<xsl:stylesheet version="1.0" xmlns:xsl="http://www.w3.org/1999/XSL/Transform">
                <xsl:output method="html" indent="yes" />
                <xsl:template match="/">
                    <xsl:text disable-output-escaping='yes'>&lt;!DOCTYPE html&gt;</xsl:text>
                </xsl:template>
            </xsl:stylesheet>`;

            const xsltClass = new Xslt();
            const xmlParser = new XmlParser();
            const parsedXml = xmlParser.xmlParse(xml);
            const parsedXslt = xmlParser.xmlParse(xslt);
            const html = await xsltClass.xsltProcess(parsedXml, parsedXslt);
            assert.equal(html, '<!DOCTYPE html>');
        });

        it('CDATA as JavaScript', async () => {
            const xml = `<XampleXml xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance"
                xmlns:xsd="http://www.w3.org/2001/XMLSchema">
                <ReportName>My first transformation in js</ReportName>
                <GenerationDate>01/06/2024</GenerationDate>
            </XampleXml>`;
            const xslt = `<xsl:stylesheet xmlns:xsl="http://www.w3.org/1999/XSL/Transform" version="1.0">
                <xsl:output method="html" version="4.0" encoding="utf-8" omit-xml-declaration="yes" />
                <xsl:template match="/">
                    <html>
                        <head>
                            <script type="text/javascript">
                                <xsl:text disable-output-escaping="yes">
                                    <![CDATA[
                                        if (1 < 2) {}
                                    ]]>
                                </xsl:text>
                            </script>
                        </head>
                        <body>
                            <h1>
                                <xsl:value-of select="//ReportName"/>
                            </h1>
                            <p>
                                <xsl:value-of select="//GenerationDate"/>
                            </p>
                        </body>
                    </html>
                </xsl:template>
                </xsl:stylesheet>`;

            const xsltClass = new Xslt();
            const xmlParser = new XmlParser();
            const parsedXml = xmlParser.xmlParse(xml);
            const parsedXslt = xmlParser.xmlParse(xslt);
            const html = await xsltClass.xsltProcess(parsedXml, parsedXslt);
            assert.equal(html, '<html><head><meta http-equiv="Content-Type" content="text/html; charset=utf-8"><script type="text/javascript">\n                                    \n                                        if (1 < 2) {}\n                                    \n                                </script></head><body><h1>My first transformation in js</h1><p>01/06/2024</p></body></html>');
        });
    });

    it('applies templates', async () => {
        const xmlApplyTemplates = (
            `<all>
                <item type="X">A</item>
                <item type="Y">B</item>
                <item type="X">C</item>
            </all>`
        );

        const xsltApplyTemplates = (
            `<xsl:stylesheet version="1.0" xmlns:xsl="http://www.w3.org/1999/XSL/Transform">
                <xsl:template match="/">
                    <xsl:apply-templates select="//item" />
                </xsl:template>
                <xsl:template match="item[@type='X']">
                    <xsl:value-of select="." />
                </xsl:template>
                <xsl:template match="item[@type='Y']">
                    <xsl:value-of select="." />
                </xsl:template>
            </xsl:stylesheet>`
        );

        const xsltClass = new Xslt();
        const xmlParser = new XmlParser();
        const xml = xmlParser.xmlParse(xmlApplyTemplates);
        const xslt = xmlParser.xmlParse(xsltApplyTemplates);
        const result = await xsltClass.xsltProcess(xml, xslt);
        assert.equal(result, 'ABC');
    });

    it('handles global variables', async () => {
        const xmlString = (
            `<all>
                <item pos="2">A</item>
                <item pos="3">B</item>
                <item pos="1">C</item>
            </all>`
        );

        const xsltGlobalVariables = (
            `<xsl:stylesheet version="1.0" xmlns:xsl="http://www.w3.org/1999/XSL/Transform">
                <xsl:variable name="x" select="'x'" />
                <xsl:variable name="y" select="'y'" />
                <xsl:variable name="z">
                    <xsl:text>z</xsl:text>
                </xsl:variable>
                <xsl:template match="/">
                    <xsl:value-of select="$x" />
                    <xsl:value-of select="$z" />
                    <xsl:for-each select="//item">
                        <xsl:value-of select="$y" />
                    </xsl:for-each>
                </xsl:template>
            </xsl:stylesheet>`
        );

        const xsltClass = new Xslt();
        const xmlParser = new XmlParser();
        const xml = xmlParser.xmlParse(xmlString);
        const xslt = xmlParser.xmlParse(xsltGlobalVariables);
        const html = await xsltClass.xsltProcess(xml, xslt);
        assert.equal(html, 'xzyyy');
    });

    it('handles top level output', async () => {
        const xmlString = (
            `<all>
                <item pos="2">A</item>
                <item pos="3">B</item>
                <item pos="1">C</item>
            </all>`
        );

        const xsltTopLevelOutput = (
            `<xsl:stylesheet version="1.0" xmlns:xsl="http://www.w3.org/1999/XSL/Transform">
                <xsl:template match="/">
                    <xsl:element name="x">
                        <xsl:attribute name="y">
                            <xsl:text>z</xsl:text>
                        </xsl:attribute>
                        <xsl:text>k</xsl:text>
                    </xsl:element>
                </xsl:template>
            </xsl:stylesheet>`
        );

        const xsltClass = new Xslt();
        const xmlParser = new XmlParser();
        const xml = xmlParser.xmlParse(xmlString);
        const xslt = xmlParser.xmlParse(xsltTopLevelOutput);
        const html = await xsltClass.xsltProcess(xml, xslt);
        assert.equal(html, '<x y="z">k</x>');
    });

    it('handles copy', async () => {
        const xmlString = (
            `<all>
                <item pos="2">A</item>
                <item pos="3">B</item>
                <item pos="1">C</item>
            </all>`
        );

        const xsltCopy = (
            `<xsl:stylesheet version="1.0" xmlns:xsl="http://www.w3.org/1999/XSL/Transform">
                <xsl:template match="/">
                    <xsl:for-each select="//item">
                        <xsl:copy>
                            <xsl:for-each select="@*|node()">
                                <xsl:copy />
                            </xsl:for-each>
                        </xsl:copy>
                    </xsl:for-each>
                </xsl:template>
            </xsl:stylesheet>`
        );

        const xsltClass = new Xslt();
        const xmlParser = new XmlParser();
        const xml = xmlParser.xmlParse(xmlString);
        const xslt = xmlParser.xmlParse(xsltCopy);
        const html = await xsltClass.xsltProcess(xml, xslt);
        assert.equal(html, '<item pos="2">A</item><item pos="3">B</item><item pos="1">C</item>');
    });

    describe('Variables and Parameters - Scoping and Shadowing', () => {
        it('Local variable shadows global variable of same name', async () => {
            const xmlString = `<root><item>test</item></root>`;

            const xsltString = `<xsl:stylesheet version="1.0" xmlns:xsl="http://www.w3.org/1999/XSL/Transform">
                <xsl:variable name="x">GLOBAL</xsl:variable>
                <xsl:template match="/">
                    <result>
                        <xsl:value-of select="$x"/>
                        <xsl:variable name="x">LOCAL</xsl:variable>
                        <xsl:value-of select="$x"/>
                    </result>
                </xsl:template>
            </xsl:stylesheet>`;

            const xsltClass = new Xslt();
            const xmlParser = new XmlParser();
            const xml = xmlParser.xmlParse(xmlString);
            const xslt = xmlParser.xmlParse(xsltString);
            const html = await xsltClass.xsltProcess(xml, xslt);

            // Global x used before local, then local x shadows it
            assert.equal(html, '<result>GLOBALLOCAL</result>');
        });

        it('Global variable may reference a global variable declared after it', async () => {
            const xsltString = `<xsl:stylesheet version="1.0" xmlns:xsl="http://www.w3.org/1999/XSL/Transform">
                <xsl:variable name="first" select="concat($second, '-', $third)"/>
                <xsl:variable name="second" select="$third"/>
                <xsl:param name="third" select="'value'"/>
                <xsl:variable name="fourth"><xsl:value-of select="$first"/>!</xsl:variable>
                <xsl:template match="/">
                    <out><xsl:value-of select="$fourth"/></out>
                </xsl:template>
            </xsl:stylesheet>`;

            const xsltClass = new Xslt();
            const xmlParser = new XmlParser();
            const html = await xsltClass.xsltProcess(xmlParser.xmlParse('<root/>'), xmlParser.xmlParse(xsltString));

            assert.equal(html, '<out>value-value!</out>');
        });

        it('Global variable forward reference uses the value of a parameter passed in', async () => {
            const xsltString = `<xsl:stylesheet version="1.0" xmlns:xsl="http://www.w3.org/1999/XSL/Transform">
                <xsl:variable name="greeting" select="concat('Hello, ', $name)"/>
                <xsl:param name="name" select="'nobody'"/>
                <xsl:template match="/">
                    <out><xsl:value-of select="$greeting"/></out>
                </xsl:template>
            </xsl:stylesheet>`;

            const xsltClass = new Xslt({ parameters: [{ name: 'name', value: 'World' }] });
            const xmlParser = new XmlParser();
            const html = await xsltClass.xsltProcess(xmlParser.xmlParse('<root/>'), xmlParser.xmlParse(xsltString));

            assert.equal(html, '<out>Hello, World</out>');
        });

        it('Global variables that reference each other in a circle are an error', async () => {
            const xsltString = `<xsl:stylesheet version="1.0" xmlns:xsl="http://www.w3.org/1999/XSL/Transform">
                <xsl:variable name="a" select="$b"/>
                <xsl:variable name="b" select="$a"/>
                <xsl:template match="/"><out><xsl:value-of select="$a"/></out></xsl:template>
            </xsl:stylesheet>`;

            const xsltClass = new Xslt();
            const xmlParser = new XmlParser();

            await assert.rejects(
                xsltClass.xsltProcess(xmlParser.xmlParse('<root/>'), xmlParser.xmlParse(xsltString)),
                /XPST0008/
            );
        });

        it('Parameter default value used when not supplied', async () => {
            const xmlString = `<root><item>test</item></root>`;

            const xsltString = `<xsl:stylesheet version="1.0" xmlns:xsl="http://www.w3.org/1999/XSL/Transform">
                <xsl:template match="/">
                    <result><xsl:call-template name="mytemplate"/></result>
                </xsl:template>
                <xsl:template name="mytemplate">
                    <xsl:param name="msg">DEFAULT</xsl:param>
                    <xsl:value-of select="$msg"/>
                </xsl:template>
            </xsl:stylesheet>`;

            const xsltClass = new Xslt();
            const xmlParser = new XmlParser();
            const xml = xmlParser.xmlParse(xmlString);
            const xslt = xmlParser.xmlParse(xsltString);
            const html = await xsltClass.xsltProcess(xml, xslt);

            assert.equal(html, '<result>DEFAULT</result>');
        });

        it('Parameter value overrides default when supplied', async () => {
            const xmlString = `<root><item>test</item></root>`;

            const xsltString = `<xsl:stylesheet version="1.0" xmlns:xsl="http://www.w3.org/1999/XSL/Transform">
                <xsl:template match="/">
                    <result>
                        <xsl:call-template name="mytemplate">
                            <xsl:with-param name="msg">SUPPLIED</xsl:with-param>
                        </xsl:call-template>
                    </result>
                </xsl:template>
                <xsl:template name="mytemplate">
                    <xsl:param name="msg">DEFAULT</xsl:param>
                    <xsl:value-of select="$msg"/>
                </xsl:template>
            </xsl:stylesheet>`;

            const xsltClass = new Xslt();
            const xmlParser = new XmlParser();
            const xml = xmlParser.xmlParse(xmlString);
            const xslt = xmlParser.xmlParse(xsltString);
            const html = await xsltClass.xsltProcess(xml, xslt);

            assert.equal(html, '<result>SUPPLIED</result>');
        });

        it('Variable scope limited to ancestor/descendant context', async () => {
            const xmlString = `<root><a>A</a><b>B</b></root>`;

            const xsltString = `<xsl:stylesheet version="1.0" xmlns:xsl="http://www.w3.org/1999/XSL/Transform">
                <xsl:template match="/">
                    <xsl:variable name="outer">OUTER</xsl:variable>
                    <result>
                        <xsl:for-each select="root/a">
                            <xsl:variable name="inner">INNER-A</xsl:variable>
                            <a><xsl:value-of select="$outer"/></a>
                        </xsl:for-each>
                        <xsl:for-each select="root/b">
                            <!-- $inner from a is not accessible here -->
                            <b><xsl:value-of select="$outer"/></b>
                        </xsl:for-each>
                    </result>
                </xsl:variable>
            </xsl:stylesheet>`;

            const xsltClass = new Xslt();
            const xmlParser = new XmlParser();
            const xml = xmlParser.xmlParse(xmlString);
            const xslt = xmlParser.xmlParse(xsltString);
            const html = await xsltClass.xsltProcess(xml, xslt);

            // Both should access outer, which is in scope
            assert.ok(html.includes('<a>OUTER</a>'));
            assert.ok(html.includes('<b>OUTER</b>'));
        });

        it('Parameter shadowing in nested template calls', async () => {
            const xmlString = `<root><item>test</item></root>`;

            const xsltString = `<xsl:stylesheet version="1.0" xmlns:xsl="http://www.w3.org/1999/XSL/Transform">
                <xsl:template match="/">
                    <result>
                        <xsl:call-template name="outer">
                            <xsl:with-param name="x">OUTER-VALUE</xsl:with-param>
                        </xsl:call-template>
                    </result>
                </xsl:template>
                <xsl:template name="outer">
                    <xsl:param name="x">OUTER-DEFAULT</xsl:param>
                    <first><xsl:value-of select="$x"/></first>
                    <xsl:call-template name="inner">
                        <xsl:with-param name="x">INNER-VALUE</xsl:with-param>
                    </xsl:call-template>
                </xsl:template>
                <xsl:template name="inner">
                    <xsl:param name="x">INNER-DEFAULT</xsl:param>
                    <second><xsl:value-of select="$x"/></second>
                </xsl:template>
            </xsl:stylesheet>`;

            const xsltClass = new Xslt();
            const xmlParser = new XmlParser();
            const xml = xmlParser.xmlParse(xmlString);
            const xslt = xmlParser.xmlParse(xsltString);
            const html = await xsltClass.xsltProcess(xml, xslt);

            // Each parameter shadows in its scope
            assert.equal(html, '<result><first>OUTER-VALUE</first><second>INNER-VALUE</second></result>');
        });

        it('Variable with numeric expression evaluated at binding time', async () => {
            const xmlString = `<root><a>5</a><b>3</b></root>`;

            const xsltString = `<xsl:stylesheet version="1.0" xmlns:xsl="http://www.w3.org/1999/XSL/Transform">
                <xsl:template match="/">
                    <xsl:variable name="result" select="number(//a) + number(//b)"/>
                    <result><xsl:value-of select="$result"/></result>
                </xsl:template>
            </xsl:stylesheet>`;

            const xsltClass = new Xslt();
            const xmlParser = new XmlParser();
            const xml = xmlParser.xmlParse(xmlString);
            const xslt = xmlParser.xmlParse(xsltString);
            const html = await xsltClass.xsltProcess(xml, xslt);

            assert.equal(html, '<result>8</result>');
        });

        it('Global variable can use node context', async () => {
            const xmlString = `<root><value>42</value></root>`;

            const xsltString = `<xsl:stylesheet version="1.0" xmlns:xsl="http://www.w3.org/1999/XSL/Transform">
                <xsl:variable name="globalVal" select="//value"/>
                <xsl:template match="/">
                    <result><xsl:value-of select="$globalVal"/></result>
                </xsl:template>
            </xsl:stylesheet>`;

            const xsltClass = new Xslt();
            const xmlParser = new XmlParser();
            const xml = xmlParser.xmlParse(xmlString);
            const xslt = xmlParser.xmlParse(xsltString);
            const html = await xsltClass.xsltProcess(xml, xslt);

            assert.equal(html, '<result>42</result>');
        });

        it("document('') resolves to the stylesheet itself (issue #211)", async () => {
            const xmlString = `<page><message/></page>`;

            const xsltString = `
            <xsl:stylesheet version="1.0" xmlns:xsl="http://www.w3.org/1999/XSL/Transform">
                <xsl:variable name="strings" select="document('')/xsl:stylesheet/xsl:template[@name='strings']" />

                <xsl:template match="/">
                    <xsl:apply-templates select="/page/message"/>
                </xsl:template>

                <xsl:template match="/page/message">
                    <div><xsl:value-of select="$strings/string"/></div>
                </xsl:template>

                <xsl:template name="strings">
                    <string>Hehe</string>
                </xsl:template>
            </xsl:stylesheet>`;

            const xsltClass = new Xslt();
            const xmlParser = new XmlParser();
            const xml = xmlParser.xmlParse(xmlString);
            const xslt = xmlParser.xmlParse(xsltString);
            const outXmlString = await xsltClass.xsltProcess(xml, xslt);

            assert.equal(outXmlString.replace(/\s+/g, ''), '<div>Hehe</div>');
        });

        it('document() loads an external document via the documentLoader option (issue #215)', async () => {
            const xmlParser = new XmlParser();

            const externalXmlString = `<catalog><item>Widget</item></catalog>`;
            const externalDoc = xmlParser.xmlParse(externalXmlString);

            const xmlString = `<root/>`;

            const xsltString = `
            <xsl:stylesheet version="1.0" xmlns:xsl="http://www.w3.org/1999/XSL/Transform">
                <xsl:template match="/">
                    <result><xsl:value-of select="document('catalog.xml')/catalog/item"/></result>
                </xsl:template>
            </xsl:stylesheet>`;

            const xsltClass = new Xslt({
                documentLoader: (uri) => (uri === 'catalog.xml' ? externalDoc : null)
            });
            const xml = xmlParser.xmlParse(xmlString);
            const xslt = xmlParser.xmlParse(xsltString);
            const outXmlString = await xsltClass.xsltProcess(xml, xslt);

            assert.equal(outXmlString, '<result>Widget</result>');
        });
    });
});
