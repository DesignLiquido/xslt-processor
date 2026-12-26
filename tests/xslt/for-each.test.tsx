import { XmlParser } from '../../src/dom';
import { Xslt } from '../../src/xslt';

import assert from 'assert';

describe('xsl:for-each', () => {
    const xmlString = (
        `<all>
            <item pos="2">A</item>
            <item pos="3">B</item>
            <item pos="1">C</item>
        </all>`
    );

    it('handles for-each sort', async () => {
        const xsltForEachSort = (
            `<xsl:stylesheet version="1.0" xmlns:xsl="http://www.w3.org/1999/XSL/Transform">
                <xsl:template match="/">
                    <xsl:for-each select="//item">
                        <xsl:sort select="@pos" />
                        <xsl:value-of select="." />
                    </xsl:for-each>
                </xsl:template>
            </xsl:stylesheet>`
        );

        const xsltClass = new Xslt();
        const xmlParser = new XmlParser();
        const xml = xmlParser.xmlParse(xmlString);
        const xslt = xmlParser.xmlParse(xsltForEachSort);
        const html = await xsltClass.xsltProcess(xml, xslt);
        assert.equal(html, 'CAB');
    });

    it('handles for-each sort ascending', async () => {
        const xsltForEachSortAscending = (
            `<xsl:stylesheet version="1.0" xmlns:xsl="http://www.w3.org/1999/XSL/Transform">
                <xsl:template match="/">
                    <xsl:for-each select="//item">
                        <xsl:sort select="." order="ascending" />
                        <xsl:value-of select="." />
                    </xsl:for-each>
                </xsl:template>
            </xsl:stylesheet>`
        );

        const xsltClass = new Xslt();
        const xmlParser = new XmlParser();
        const xml = xmlParser.xmlParse(xmlString);
        const xslt = xmlParser.xmlParse(xsltForEachSortAscending);
        const html = await xsltClass.xsltProcess(xml, xslt);
        assert.equal(html, 'ABC');
    });

    it('handles for-each sort descending', async () => {
        const xsltForEachSortDescending = (
            `<xsl:stylesheet version="1.0" xmlns:xsl="http://www.w3.org/1999/XSL/Transform">
                <xsl:template match="/">
                    <xsl:for-each select="//item">
                        <xsl:sort select="." order="descending" />
                        <xsl:value-of select="." />
                    </xsl:for-each>
                </xsl:template>
            </xsl:stylesheet>`
        );

        const xsltClass = new Xslt();
        const xmlParser = new XmlParser();
        const xml = xmlParser.xmlParse(xmlString);
        const xslt = xmlParser.xmlParse(xsltForEachSortDescending);
        const html = await xsltClass.xsltProcess(xml, xslt);
        assert.equal(html, 'CBA');
    });

    it('handles numeric sort with data-type="number"', async () => {
        const xmlStringNumeric = `<all>
            <item value="10">A</item>
            <item value="2">B</item>
            <item value="100">C</item>
            <item value="20">D</item>
        </all>`;

        const xsltNumericSort = `<xsl:stylesheet version="1.0" xmlns:xsl="http://www.w3.org/1999/XSL/Transform">
            <xsl:template match="/">
                <xsl:for-each select="//item">
                    <xsl:sort select="@value" data-type="number" order="ascending"/>
                    <xsl:value-of select="."/>
                </xsl:for-each>
            </xsl:template>
        </xsl:stylesheet>`;

        const xsltClass = new Xslt();
        const xmlParser = new XmlParser();
        const xml = xmlParser.xmlParse(xmlStringNumeric);
        const xslt = xmlParser.xmlParse(xsltNumericSort);
        const html = await xsltClass.xsltProcess(xml, xslt);
        // Numeric sort: 2, 10, 20, 100 (not text sort: 10, 100, 2, 20)
        assert.equal(html, 'BADC');
    });

    it('handles text sort vs numeric sort (data-type="text")', async () => {
        const xmlStringTextSort = `<all>
            <item value="10">A</item>
            <item value="2">B</item>
            <item value="100">C</item>
            <item value="20">D</item>
        </all>`;

        const xsltTextSort = `<xsl:stylesheet version="1.0" xmlns:xsl="http://www.w3.org/1999/XSL/Transform">
            <xsl:template match="/">
                <xsl:for-each select="//item">
                    <xsl:sort select="@value" data-type="text" order="ascending"/>
                    <xsl:value-of select="."/>
                </xsl:for-each>
            </xsl:template>
        </xsl:stylesheet>`;

        const xsltClass = new Xslt();
        const xmlParser = new XmlParser();
        const xml = xmlParser.xmlParse(xmlStringTextSort);
        const xslt = xmlParser.xmlParse(xsltTextSort);
        const html = await xsltClass.xsltProcess(xml, xslt);
        // Text sort: 10, 100, 2, 20 (lexicographic)
        assert.equal(html, 'ACBD');
    });

    it('stable sort maintains document order for equal keys', async () => {
        const xmlStringSortStable = `<all>
            <item priority="1">A</item>
            <item priority="2">B</item>
            <item priority="1">C</item>
            <item priority="2">D</item>
            <item priority="1">E</item>
        </all>`;

        const xsltStableSort = `<xsl:stylesheet version="1.0" xmlns:xsl="http://www.w3.org/1999/XSL/Transform">
            <xsl:template match="/">
                <xsl:for-each select="//item">
                    <xsl:sort select="@priority" data-type="number"/>
                    <xsl:value-of select="."/>
                </xsl:for-each>
            </xsl:template>
        </xsl:stylesheet>`;

        const xsltClass = new Xslt();
        const xmlParser = new XmlParser();
        const xml = xmlParser.xmlParse(xmlStringSortStable);
        const xslt = xmlParser.xmlParse(xsltStableSort);
        const html = await xsltClass.xsltProcess(xml, xslt);
        // Stable sort: items with priority 1 in original order (A, C, E), then priority 2 (B, D)
        assert.equal(html, 'ACEBD');
    });

    it('handles variable with select="/" (issue #201)', async () => {
        const xml = `<?xml version="1.0" encoding="UTF-8"?>
<obj>
  <entity>
    <description>entity 1</description>
    <value>4</value>
  </entity>
</obj>`;

        const xslt = `<?xml version="1.0" encoding="UTF-8"?>
<xsl:stylesheet version="1.0" xmlns:xsl="http://www.w3.org/1999/XSL/Transform">
  <xsl:variable name="ROOT" select="/" />
  <xsl:template match="/">
    <xsl:for-each select="$ROOT/obj">
      <xsl:for-each select="entity">
        <xsl:value-of select="value" />
      </xsl:for-each>
    </xsl:for-each>
  </xsl:template>
</xsl:stylesheet>`;

        const xsltClass = new Xslt();
        const xmlParser = new XmlParser();
        const xmlDoc = xmlParser.xmlParse(xml);
        const xsltDoc = xmlParser.xmlParse(xslt);
        const html = await xsltClass.xsltProcess(xmlDoc, xsltDoc);
        assert.equal(html, '4');
    });

    it('multiple sort keys applied in order', async () => {
        const xmlStringMultiSort = `<all>
            <item primary="2" secondary="b">A</item>
            <item primary="1" secondary="a">B</item>
            <item primary="2" secondary="a">C</item>
            <item primary="1" secondary="b">D</item>
        </all>`;

        const xsltMultiSort = `<xsl:stylesheet version="1.0" xmlns:xsl="http://www.w3.org/1999/XSL/Transform">
            <xsl:template match="/">
                <xsl:for-each select="//item">
                    <xsl:sort select="@primary" data-type="number" order="ascending"/>
                    <xsl:sort select="@secondary" data-type="text" order="ascending"/>
                    <xsl:value-of select="."/>
                </xsl:for-each>
            </xsl:template>
        </xsl:stylesheet>`;

        const xsltClass = new Xslt();
        const xmlParser = new XmlParser();
        const xml = xmlParser.xmlParse(xmlStringMultiSort);
        const xslt = xmlParser.xmlParse(xsltMultiSort);
        const html = await xsltClass.xsltProcess(xml, xslt);
        // Primary sort by primary (1, 1, 2, 2), then by secondary: (1,a), (1,b), (2,a), (2,b) = B, D, C, A
        assert.equal(html, 'BDCA');
    });

    it('sorts by the string-value of the node when xsl:sort has no select', async () => {
        const xsltSortWithoutSelect = `<xsl:stylesheet version="1.0" xmlns:xsl="http://www.w3.org/1999/XSL/Transform">
            <xsl:template match="/">
                <out><xsl:for-each select="/items/item"><xsl:sort/><xsl:value-of select="."/></xsl:for-each></out>
            </xsl:template>
        </xsl:stylesheet>`;

        const xsltClass = new Xslt();
        const xmlParser = new XmlParser();
        const xml = xmlParser.xmlParse('<items><item>b</item><item>c</item><item>a</item></items>');
        const xslt = xmlParser.xmlParse(xsltSortWithoutSelect);
        const html = await xsltClass.xsltProcess(xml, xslt);
        assert.equal(html, '<out>abc</out>');
    });

    it('xsl:element inside for-each uses correct context node (issue #160)', async () => {
        const xmlString = `
        <data>
            <item id="1">Item 1</item>
            <item id="2">Item 2</item>
        </data>`;

        const xsltString = `
        <xsl:stylesheet version="1.0" xmlns:xsl="http://www.w3.org/1999/XSL/Transform">
            <xsl:template match="/">
                <root>
                    <xsl:for-each select="data/item">
                        <xsl:element name="row">
                            <xsl:value-of select="."/>
                        </xsl:element>
                    </xsl:for-each>
                </root>
            </xsl:template>
        </xsl:stylesheet>`;

        const expectedOutString = `<root><row>Item 1</row><row>Item 2</row></root>`;

        const xsltClass = new Xslt();
        const xmlParser = new XmlParser();
        const xml = xmlParser.xmlParse(xmlString);
        const xslt = xmlParser.xmlParse(xsltString);
        const outXmlString = await xsltClass.xsltProcess(xml, xslt);

        assert.equal(outXmlString.replace(/\s+/g, ''), expectedOutString.replace(/\s+/g, ''));
    });

    it('mixing xsl:element and literal tags preserves order (issue #161)', async () => {
        const xmlString = `
        <data>
            <item id="1">Item 1</item>
            <item id="2">Item 2</item>
        </data>`;

        const xsltString = `
        <xsl:stylesheet version="1.0" xmlns:xsl="http://www.w3.org/1999/XSL/Transform">
            <xsl:template match="/">
                <root>
                    <xsl:for-each select="data/item">
                        <xsl:element name="generated">Gen <xsl:value-of select="@id"/></xsl:element>
                        <literal>Lit <xsl:value-of select="@id"/></literal>
                    </xsl:for-each>
                </root>
            </xsl:template>
        </xsl:stylesheet>`;

        const expectedOutString = `<root><generated>Gen 1</generated><literal>Lit 1</literal><generated>Gen 2</generated><literal>Lit 2</literal></root>`;

        const xsltClass = new Xslt();
        const xmlParser = new XmlParser();
        const xml = xmlParser.xmlParse(xmlString);
        const xslt = xmlParser.xmlParse(xsltString);
        const outXmlString = await xsltClass.xsltProcess(xml, xslt);

        assert.equal(outXmlString.replace(/\s+/g, ''), expectedOutString.replace(/\s+/g, ''));
    });
});

describe('xsl:for-each with atomic values', () => {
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

    it('makes each value the context item, with its type', async () => {
        assert.equal(
            await transform('<xsl:for-each select="(1, 2, 3)"><v p="{position()}/{last()}"><xsl:value-of select=". * 2, . instance of xs:integer"/></v></xsl:for-each>'),
            '<o><v p="1/3">2 true</v><v p="2/3">4 true</v><v p="3/3">6 true</v></o>'
        );
        assert.equal(
            await transform(`<xsl:for-each select="tokenize('a,b', ',')"><v><xsl:value-of select="concat(., current())"/></v></xsl:for-each>`),
            '<o><v>aa</v><v>bb</v></o>'
        );
    });

    it('runs for a single value, and for zero, an empty string and false', async () => {
        assert.equal(
            await transform('<xsl:for-each select="5"><v><xsl:value-of select="."/></v></xsl:for-each>'),
            '<o><v>5</v></o>'
        );
        assert.equal(
            await transform(`<xsl:for-each select="(0, '', false())"><v><xsl:value-of select="."/></v></xsl:for-each>`),
            '<o><v>0</v><v></v><v>false</v></o>'
        );
    });

    it('mixes values and nodes, and evaluates absolute paths', async () => {
        assert.equal(
            await transform(`<xsl:for-each select="(1, /r/i[2], 'x')"><v><xsl:value-of select="."/></v></xsl:for-each>`),
            '<o><v>1</v><v>2</v><v>x</v></o>'
        );
        assert.equal(
            await transform('<xsl:for-each select="(3, 1)"><v><xsl:value-of select="/r/i[position() = current()]"/></v></xsl:for-each>'),
            '<o><v>3</v><v>1</v></o>'
        );
    });

    it('goes through maps', async () => {
        assert.equal(
            await transform(`<xsl:for-each select="(map{'a': 1}, map{'a': 2})"><v><xsl:value-of select="?a"/></v></xsl:for-each>`, '3.0'),
            '<o><v>1</v><v>2</v></o>'
        );
    });
});
