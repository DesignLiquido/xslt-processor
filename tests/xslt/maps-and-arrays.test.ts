import assert from 'assert';

import { XmlParser } from "../../src/dom";
import { Xslt } from "../../src/xslt";

describe('Maps and Arrays (XSLT 3.0)', () => {
    const xsltClass = new Xslt();
    const xmlParser = new XmlParser();

    it('should create and access map with lookup operator', async () => {
        const xmlString = '<root/>';

        const xsltString = `<?xml version="1.0"?>
        <xsl:stylesheet version="3.0" xmlns:xsl="http://www.w3.org/1999/XSL/Transform">
            <xsl:output method="xml" omit-xml-declaration="yes"/>
            <xsl:template match="/">
                <result>
                    <xsl:variable name="m" select="map { 'key': 'value' }"/>
                    <var-test><xsl:value-of select="$m?key"/></var-test>
                </result>
            </xsl:template>
        </xsl:stylesheet>`;

        const xml = xmlParser.xmlParse(xmlString);
        const xslt = xmlParser.xmlParse(xsltString);
        const result = await xsltClass.xsltProcess(xml, xslt);

        assert(result.includes('<var-test>value</var-test>'), `Expected to find '<var-test>value</var-test>', got: ${result}`);
    });

    it('should serialize array to JSON in xsl:sequence', async () => {
        const xmlString = '<root/>';

        const xsltString = `<?xml version="1.0"?>
        <xsl:stylesheet version="3.0" xmlns:xsl="http://www.w3.org/1999/XSL/Transform">
            <xsl:output method="xml" omit-xml-declaration="yes"/>
            <xsl:template match="/">
                <result>
                    <array-test><xsl:sequence select="[1, 2, 3]"/></array-test>
                </result>
            </xsl:template>
        </xsl:stylesheet>`;

        const xml = xmlParser.xmlParse(xmlString);
        const xslt = xmlParser.xmlParse(xsltString);
        const result = await xsltClass.xsltProcess(xml, xslt);

        assert(result.includes('[1,2,3]'), `Expected to find '[1,2,3]', got: ${result}`);
    });

    it('should serialize map to JSON in xsl:sequence', async () => {
        const xmlString = '<root/>';

        const xsltString = `<?xml version="1.0"?>
        <xsl:stylesheet version="3.0" xmlns:xsl="http://www.w3.org/1999/XSL/Transform">
            <xsl:output method="xml" omit-xml-declaration="yes"/>
            <xsl:template match="/">
                <result>
                    <map-test><xsl:sequence select="map { 'key': 'value' }"/></map-test>
                </result>
            </xsl:template>
        </xsl:stylesheet>`;

        const xml = xmlParser.xmlParse(xmlString);
        const xslt = xmlParser.xmlParse(xsltString);
        const result = await xsltClass.xsltProcess(xml, xslt);

        assert(result.includes('{"key":"value"}'), `Expected to find '{"key":"value"}', got: ${result}`);
    });

    it('should support multiple map entries', async () => {
        const xmlString = '<root/>';

        const xsltString = `<?xml version="1.0"?>
        <xsl:stylesheet version="3.0" xmlns:xsl="http://www.w3.org/1999/XSL/Transform">
            <xsl:output method="xml" omit-xml-declaration="yes"/>
            <xsl:template match="/">
                <result>
                    <xsl:variable name="m" select="map { 'name': 'John', 'age': 30 }"/>
                    <name><xsl:value-of select="$m?name"/></name>
                    <age><xsl:value-of select="$m?age"/></age>
                </result>
            </xsl:template>
        </xsl:stylesheet>`;

        const xml = xmlParser.xmlParse(xmlString);
        const xslt = xmlParser.xmlParse(xsltString);
        const result = await xsltClass.xsltProcess(xml, xslt);

        assert(result.includes('<name>John</name>'), `Expected to find '<name>John</name>', got: ${result}`);
        assert(result.includes('<age>30</age>'), `Expected to find '<age>30</age>', got: ${result}`);
    });

    it('should support nested maps', async () => {
        const xmlString = '<root/>';

        const xsltString = `<?xml version="1.0"?>
        <xsl:stylesheet version="3.0" xmlns:xsl="http://www.w3.org/1999/XSL/Transform">
            <xsl:output method="xml" omit-xml-declaration="yes"/>
            <xsl:template match="/">
                <result>
                    <xsl:variable name="nested" select="map { 'user': map { 'id': 1, 'name': 'Alice' } }"/>
                    <id><xsl:value-of select="$nested?user?id"/></id>
                </result>
            </xsl:template>
        </xsl:stylesheet>`;

        const xml = xmlParser.xmlParse(xmlString);
        const xslt = xmlParser.xmlParse(xsltString);
        const result = await xsltClass.xsltProcess(xml, xslt);

        assert(result.includes('<id>1</id>'), `Expected to find '<id>1</id>', got: ${result}`);
    });

    describe('xsl:map and xsl:map-entry', () => {
        const run = (content: string, declarations = '') =>
            new Xslt().xsltProcess(
                xmlParser.xmlParse('<r><i id="a">1</i><i id="b">2</i></r>'),
                xmlParser.xmlParse(
                    '<xsl:stylesheet version="3.0" xmlns:xsl="http://www.w3.org/1999/XSL/Transform" ' +
                        'xmlns:map="http://www.w3.org/2005/xpath-functions/map">' +
                        `${declarations}<xsl:template match="/">${content}</xsl:template></xsl:stylesheet>`
                )
            );
        const variable = (content: string, result: string) =>
            run(`<xsl:variable name="m" as="map(*)">${content}</xsl:variable><o>${result}</o>`);
        const json = '<xsl:output method="json"/>';

        it('create a map', async () => {
            const map = `<xsl:map>
                <xsl:map-entry key="'n'" select="1 + 1"/>
                <xsl:for-each select="r/i"><xsl:map-entry key="@id" select="number(.)"/></xsl:for-each>
            </xsl:map>`;
            assert.equal(
                await variable(map, `{map:size($m)} {$m?n} {$m?a + $m?b}`.replace(/\{(.*?)\}/g, '<v><xsl:value-of select="$1"/></v>')),
                '<o><v>3</v><v>2</v><v>3</v></o>'
            );
        });

        it('accept content instead of select', async () => {
            const map = '<xsl:map><xsl:map-entry key="1"><e a="x">y</e></xsl:map-entry></xsl:map>';
            assert.equal(await variable(map, '<xsl:copy-of select="$m?1"/>'), '<o><e a="x">y</e></o>');
            assert.equal(await variable(map, '<xsl:value-of select="$m?1/@a, count($m?1/..)"/>'), '<o>x 0</o>');
        });

        it('are parameters and results of templates', async () => {
            const template =
                '<xsl:template name="t"><xsl:param name="p"/><xsl:map>' +
                '<xsl:sequence select="$p"/><xsl:map-entry key="\'b\'" select="2"/></xsl:map></xsl:template>';
            const call =
                '<xsl:call-template name="t"><xsl:with-param name="p" as="map(*)">' +
                '<xsl:map-entry key="\'a\'" select="1"/></xsl:with-param></xsl:call-template>';
            assert.equal(await run(call, json + template), '{"a":1,"b":2}');
        });

        it('are written as JSON', async () => {
            const map = `<xsl:map>
                <xsl:map-entry key="'number'" select="1.5"/>
                <xsl:map-entry key="'boolean'" select="true()"/>
                <xsl:map-entry key="'empty'" select="()"/>
                <xsl:map-entry key="'text'">a "b"</xsl:map-entry>
                <xsl:map-entry key="'attribute'" select="r/i[1]/@id"/>
                <xsl:map-entry key="'element'" select="r/i[1]"/>
                <xsl:map-entry key="'array'" select="['x', map{'y': 1}]"/>
                <xsl:map-entry key="'map'"><xsl:map/></xsl:map-entry>
            </xsl:map>`;
            assert.deepStrictEqual(JSON.parse(await run(map, json)), {
                number: 1.5,
                boolean: true,
                empty: null,
                text: 'a "b"',
                attribute: 'a',
                element: '<i id="a">1</i>',
                array: ['x', { y: 1 }],
                map: {}
            });
            assert.equal(await run('<xsl:sequence select="[1, 2]"/>', json), '[1,2]');
        });

        it('are written as JSON by xsl:result-document', async () => {
            const xslt = new Xslt();
            await xslt.xsltProcess(
                xmlParser.xmlParse('<r/>'),
                xmlParser.xmlParse(
                    '<xsl:stylesheet version="3.0" xmlns:xsl="http://www.w3.org/1999/XSL/Transform"><xsl:template match="/">' +
                        '<xsl:result-document href="a.json" method="json"><xsl:map><xsl:map-entry key="1" select="2"/></xsl:map>' +
                        '</xsl:result-document></xsl:template></xsl:stylesheet>'
                )
            );
            assert.equal(xslt.getResultDocuments().get('a.json'), '{"1":2}');
        });

        it.each([
            ['repeated keys', '<xsl:map><xsl:map-entry key="1"/><xsl:map-entry key="1"/></xsl:map>', /XTDE3365/],
            ['content that is not a map', '<xsl:map><a/></xsl:map>', /XTTE3375/],
            ['select with content', '<xsl:map-entry key="1" select="1">a</xsl:map-entry>', /XTSE3280/],
            ['the string of a map', '<xsl:value-of select="map{1: 2}"/>', /FOTY0013/],
            ['no key', '<xsl:map-entry select="1"/>', /XTSE0010/],
            ['more than one key', '<xsl:map-entry key="1, 2"/>', /XPTY0004/],
            ['a sequence in JSON', '<xsl:map-entry key="1" select="1, 2"/>', /SERE0023/],
            ['NaN in JSON', '<xsl:map-entry key="1" select="number(\'x\')"/>', /SERE0020/]
        ])('reject %s', async (_name, content, error) => {
            await assert.rejects(run(content, json), error);
        });
    });

    it('writes nested maps and nodes in the text of a map', async () => {
        const result = await new Xslt().xsltProcess(
            xmlParser.xmlParse('<r a="1"/>'),
            xmlParser.xmlParse(
                '<xsl:stylesheet version="3.0" xmlns:xsl="http://www.w3.org/1999/XSL/Transform"><xsl:output method="text"/>' +
                    `<xsl:template match="/"><xsl:sequence select="map{'m': map{'a': r/@a, 'r': r}}"/></xsl:template></xsl:stylesheet>`
            )
        );
        assert.equal(result, '{"m":{"a":"1","r":"<r a=\\"1\\"/>"}}');
    });
});
