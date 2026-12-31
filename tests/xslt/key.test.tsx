import assert from 'assert';

import { XmlParser } from "../../src/dom";
import { Xslt } from "../../src/xslt";

describe('xsl:key', () => {
    it('Deep path match with numeric key value and value-of (issue #181)', async () => {
        const xmlSource = `<Response>
            <Content>
                <Cities>
                    <City ID="10" Name="New York"/>
                    <City ID="20" Name="London"/>
                </Cities>
            </Content>
        </Response>`;

        const xsltSource = `<?xml version="1.0" encoding="UTF-8"?>
        <xsl:stylesheet version="1.0" xmlns:xsl="http://www.w3.org/1999/XSL/Transform">
            <xsl:key name="Cities" match="/Response/Content/Cities/City" use="@ID"/>
            <xsl:template match="/">
                <result><xsl:value-of select="key('Cities', 10)/@Name"/></result>
            </xsl:template>
        </xsl:stylesheet>`;

        const xsltClass = new Xslt();
        const xmlParser = new XmlParser();
        const xml = xmlParser.xmlParse(xmlSource);
        const xslt = xmlParser.xmlParse(xsltSource);
        const resultingXml = await xsltClass.xsltProcess(xml, xslt);
        assert.equal(resultingXml, '<result>New York</result>');
    });

    it('Multiple nodes sharing the same key value', async () => {
        const xmlSource = `<items>
            <item category="fruit" name="Apple"/>
            <item category="fruit" name="Banana"/>
            <item category="vegetable" name="Carrot"/>
        </items>`;

        const xsltSource = `<?xml version="1.0" encoding="UTF-8"?>
        <xsl:stylesheet version="1.0" xmlns:xsl="http://www.w3.org/1999/XSL/Transform">
            <xsl:key name="byCategory" match="item" use="@category"/>
            <xsl:template match="/">
                <result>
                    <xsl:for-each select="key('byCategory', 'fruit')">
                        <name><xsl:value-of select="@name"/></name>
                    </xsl:for-each>
                </result>
            </xsl:template>
        </xsl:stylesheet>`;

        const xsltClass = new Xslt();
        const xmlParser = new XmlParser();
        const xml = xmlParser.xmlParse(xmlSource);
        const xslt = xmlParser.xmlParse(xsltSource);
        const resultingXml = await xsltClass.xsltProcess(xml, xslt);
        assert.equal(resultingXml, '<result><name>Apple</name><name>Banana</name></result>');
    });

    it('Trivial', async () => {
        const xmlSource = `<persons>
            <person name="Tarzan" id="050676"/>
            <person name="Donald" id="070754"/>
            <person name="Dolly" id="231256"/>
        </persons> `;

        const xsltSource = `<?xml version="1.0" encoding="UTF-8"?>
        <xsl:stylesheet version="1.0" xmlns:xsl="http://www.w3.org/1999/XSL/Transform">

            <xsl:key name="preg" match="person" use="@id"/>

            <xsl:template match="/">
                <html>
                    <body>
                        <xsl:for-each select="key('preg','050676')">
                            <p>Name: <xsl:value-of select="@name"/></p>
                        </xsl:for-each>
                    </body>
                </html>
            </xsl:template>

        </xsl:stylesheet> `;

        const xsltClass = new Xslt();
        const xmlParser = new XmlParser();
        const xml = xmlParser.xmlParse(xmlSource);
        const xslt = xmlParser.xmlParse(xsltSource);
        const resultingXml = await xsltClass.xsltProcess(xml, xslt);
        assert.equal(resultingXml, '<html><body><p>Name: Tarzan</p></body></html>');
    });
    describe('key() with a node-set argument', () => {
        const run = async (keyDeclaration: string, select: string) => {
            const xmlParser = new XmlParser();
            const xml = xmlParser.xmlParse(
                '<r><i k="x" tags="a b">1</i><i k="y" tags="b">2</i><i k="x" tags="c">3</i><ref>y</ref><ref>x</ref></r>'
            );
            const xslt = xmlParser.xmlParse(`<xsl:stylesheet version="1.0" xmlns:xsl="http://www.w3.org/1999/XSL/Transform">
                <xsl:output method="text"/>
                ${keyDeclaration}
                <xsl:template match="/"><xsl:for-each select="${select}"><xsl:value-of select="."/></xsl:for-each></xsl:template>
            </xsl:stylesheet>`);
            return new Xslt().xsltProcess(xml, xslt);
        };

        it('uses the string-value of the node', async () => {
            assert.equal(await run('<xsl:key name="g" match="i" use="@k"/>', "key('g', r/i[1]/@k)"), '13');
        });

        it('returns the union for every node, in document order', async () => {
            assert.equal(await run('<xsl:key name="g" match="i" use="@k"/>', "key('g', r/ref)"), '123');
        });

        it('does not treat Object.prototype names as key values', async () => {
            assert.equal(await run('<xsl:key name="g" match="i" use="@k"/>', "key('g', 'constructor')"), '');
        });
    });

    it('indexes a node under every value when use selects a node-set', async () => {
        const xmlParser = new XmlParser();
        const xml = xmlParser.xmlParse('<r><i><t>a</t><t>b</t>1</i><i><t>b</t>2</i></r>');
        const xslt = xmlParser.xmlParse(`<xsl:stylesheet version="1.0" xmlns:xsl="http://www.w3.org/1999/XSL/Transform">
            <xsl:output method="text"/>
            <xsl:key name="byTag" match="i" use="t"/>
            <xsl:template match="/">
                <xsl:value-of select="count(key('byTag', 'a'))"/>,<xsl:value-of select="count(key('byTag', 'b'))"/>
            </xsl:template>
        </xsl:stylesheet>`);
        assert.equal(await new Xslt().xsltProcess(xml, xslt), '1,2');
    });
});

describe('xsl:key with content (XSLT 2.0)', () => {
    const count = (key: string, value: string, version = '2.0') => {
        const xmlParser = new XmlParser();
        return new Xslt().xsltProcess(
            xmlParser.xmlParse('<r><i a="x y">1</i><i a="y">2</i></r>'),
            xmlParser.xmlParse(
                `<xsl:stylesheet version="${version}" xmlns:xsl="http://www.w3.org/1999/XSL/Transform">${key}` +
                    `<xsl:template match="/"><o><xsl:value-of select="count(key('k', '${value}'))"/></o></xsl:template></xsl:stylesheet>`
            )
        );
    };

    it.each([
        ['<xsl:value-of select="@a"/>', 'x y', 1],
        ['<xsl:sequence select="tokenize(@a, \' \')"/>', 'y', 2],
        ['<xsl:sequence select="@a, text()"/>', '2', 1],
        [
            '<xsl:variable name="n" select="number(.)"/><xsl:choose><xsl:when test="$n > 1">big</xsl:when>' +
                '<xsl:otherwise>small</xsl:otherwise></xsl:choose>',
            'big',
            1
        ]
    ])('%s has the value "%s" for %d node(s)', async (content, value, expected) => {
        assert.equal(await count(`<xsl:key name="k" match="i">${content}</xsl:key>`, value), `<o>${expected}</o>`);
    });

    it('needs either use or content', async () => {
        await assert.rejects(count('<xsl:key name="k" match="i" use="@a">x</xsl:key>', 'x'), /XTSE1205/);
        await assert.rejects(count('<xsl:key name="k" match="i"/>', 'x'), /missing required parameters: use/);
        await assert.rejects(count('<xsl:key name="k" match="i">x</xsl:key>', 'x', '1.0'), /missing required parameters: use/);
    });
});

describe('key() in the parts of a transformation', () => {
    const SOURCE = '<r><g id="1"><i k="x" t="a b">1</i><i k="y">2</i></g><g id="2"><i k="x">3</i></g></r>';
    const OTHER = '<r><i k="x">E1</i><i k="x">E2</i></r>';
    const BY_K = '<xsl:key name="k" match="i" use="@k"/>';

    const run = (declarations: string, body: string, version = '2.0') => {
        const xmlParser = new XmlParser();
        const documentLoader = (uri: string) => uri.endsWith('other.xml') ? xmlParser.xmlParse(OTHER) : null;
        return new Xslt({ documentLoader }).xsltProcess(
            xmlParser.xmlParse(SOURCE),
            xmlParser.xmlParse(
                `<xsl:stylesheet version="${version}" xmlns:xsl="http://www.w3.org/1999/XSL/Transform"><xsl:output method="text"/>` +
                    `${declarations}<xsl:template match="/">${body}</xsl:template></xsl:stylesheet>`
            )
        );
    };
    const list = (select: string) => `<xsl:for-each select="${select}">[<xsl:value-of select="."/>]</xsl:for-each>`;

    it.each([
        ["key('k', 'x', r/g[2])", '[3]'],
        ["key('k', 'x', r/g[1]/i[1])", '[1]'],
        ["key('k', 'x', /)", '[1][3]'],
        ["key('k', 'x', document('other.xml'))", '[E1][E2]'],
        ["document('other.xml')/key('k', 'x')", '[E1][E2]'],
        ["key('k', ('y', 'x'))", '[1][2][3]']
    ])('%s gives %s', async (select, expected) => {
        assert.equal(await run(BY_K, list(select)), expected);
    });

    it.each(['r/none', 'r/g', "'a'"])('the third argument can not be %s', async (top) => {
        await assert.rejects(run(BY_K, list(`key('k', 'x', ${top})`)), /XPTY0004/);
    });

    it('looks in the document of the context node', async () => {
        const body = `<xsl:for-each select="document('other.xml')">${list("key('k', 'x')")}</xsl:for-each>`;
        assert.equal(await run(BY_K, body, '1.0'), '[E1][E2]');
    });

    it('looks in the tree of a variable', async () => {
        const body = `<xsl:variable name="v"><i k="x">T</i></xsl:variable>${list("key('k', 'x', $v)")}${list("key('k', 'x')")}`;
        assert.equal(await run(BY_K, body), '[T][1][3]');
    });

    it('looks in the source document if the context item is not a node', async () => {
        const body = `<xsl:for-each select="('x', 'y')">${list("key('k', .)")}</xsl:for-each>`;
        assert.equal(await run(BY_K, body), '[1][3][2]');
    });

    it('matches an absolute pattern in another document', async () => {
        const key = '<xsl:key name="k" match="/r/i" use="@k"/>';
        assert.equal(await run(key, list("key('k', 'x', document('other.xml'))")), '[E1][E2]');
    });

    it('can use global variables in match and use, but not local ones', async () => {
        const variable = '<xsl:variable name="s" select="\'x\'"/>';
        const local = '<xsl:variable name="s" select="\'local\'"/>';
        const use = '<xsl:key name="k" match="i" use="concat(@k, $s)"/>';
        assert.equal(await run(use + variable, local + list("key('k', 'xx')"), '1.0'), '[1][3]');
        const match = '<xsl:key name="k" match="i[@k = $s]" use="1"/>';
        assert.equal(await run(match + variable, local + list("key('k', '1')")), '[1][3]');
    });

    it('can be used by a global variable declared before the variables of the key', async () => {
        const declarations = '<xsl:variable name="v" select="count(key(\'k\', \'x!\'))"/>' +
            '<xsl:key name="k" match="i" use="concat(@k, $s)"/><xsl:variable name="s" select="\'!\'"/>';
        assert.equal(await run(declarations, '<xsl:value-of select="$v"/>', '1.0'), '2');
    });

    it('fails if the key depends on itself', async () => {
        await assert.rejects(run('<xsl:key name="k" match="i" use="key(\'k\', \'x\')"/>', list("key('k', 'x')")), /XTDE0640/);
    });

    it('gives each node once, in document order, with several declarations', async () => {
        const keys = `${BY_K}<xsl:key name="k" match="i" use="substring(@k, 1, 1)"/><xsl:key name="k" match="g" use="'x'"/>`;
        assert.equal(await run(keys, list("key('k', 'x')"), '1.0'), '[12][1][3][3]');
    });

    it('can match the document node', async () => {
        assert.equal(await run('<xsl:key name="k" match="/" use="\'d\'"/>', '<xsl:value-of select="count(key(\'k\', \'d\'))"/>'), '1');
    });
});
