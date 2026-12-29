/* eslint-disable no-console */
/* eslint-disable no-undef */
import assert from 'assert';

import { Xslt } from '../src/xslt';
import { XmlParser } from '../src/dom';

// TODO: Test "xsl" prefix bound to non-XSL namespace (edge case)

describe('namespaces', () => {
    it('non-"xsl" prefix in stylesheet test', async () => {
        const xmlString = (
            `<root>
                <test name="test1" />
                <test name="test2" />
                <test name="test3" />
                <test name="test4" />
            </root>`
        );

        const xsltString =
            `<?xml version="1.0"?>
            <abc:stylesheet version="1.0" xmlns:abc="http://www.w3.org/1999/XSL/Transform">
                <abc:template match="test">
                    <span>
                        <abc:value-of select="@name" />
                    </span>
                </abc:template>
                <abc:template match="/">
                    <div>
                        <abc:apply-templates select="//test" />
                    </div>
                </abc:template>
            </abc:stylesheet>`;

        const expectedOutString = `<div><span>test1</span><span>test2</span><span>test3</span><span>test4</span></div>`;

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

    it('namespace-uri() test', async () => {
        const xmlString = (
            `<root xmlns="http://example.com">
                <test />
                <test xmlns="http://example.test/2" />
                <test xmlns="" />
            </root>`
        );

        const xsltString =
            `<?xml version="1.0"?>
            <xsl:stylesheet version="1.0" xmlns:xsl="http://www.w3.org/1999/XSL/Transform"
                            xmlns:ex="http://example.com"
                            xmlns:ex2="http://example.test/2">
                <xsl:template match="ex:test | ex2:test | test">
                    <span>
                        <xsl:value-of select="namespace-uri()" />
                    </span>
                </xsl:template>
                <xsl:template match="/">
                    <div>
                        <xsl:apply-templates select="//ex:test | //ex2:test | //test" />
                    </div>
                </xsl:template>
            </xsl:stylesheet>`;

        // namespace-uri() returns the namespace URI of the context node:
        // - First <test /> inherits xmlns="http://example.com" from root
        // - Second <test xmlns="http://example.test/2" /> has its own namespace
        // - Third <test xmlns="" /> has empty (no) namespace
        const expectedOutString = `<div><span>http://example.com</span><span>http://example.test/2</span><span></span></div>`;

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

    it('namespace per node', async () => {
        const xmlString = `<?xml version="1.0" encoding="ISO-8859-1"?>
            <ClinicalDocument xmlns="http://testnamespace">
                <test name="test1" />
                <test name="test2" />
                <test name="test3" />
                <test name="test5" />
            </ClinicalDocument>`;

        const xsltString = `<?xml version="1.0"?>
            <xsl:stylesheet version="1.0"
                xmlns:xsl="http://www.w3.org/1999/XSL/Transform"
                xmlns:n="http://testnamespace">
                <xsl:template match="/">
                    <xsl:copy-of select="n:ClinicalDocument/n:test" />
                </xsl:template>
            </xsl:stylesheet>`;

        const expectedOutString = `<test xmlns="http://testnamespace" name="test1"/>` +
            `<test xmlns="http://testnamespace" name="test2"/>` +
            `<test xmlns="http://testnamespace" name="test3"/>` +
            `<test xmlns="http://testnamespace" name="test5"/>`;

        const xsltClass = new Xslt();
        // Uncomment to see how XPath resolves.
        // xsltClass.xPath.xPathLog = console.log;
        const xmlParser = new XmlParser();
        const xml = xmlParser.xmlParse(xmlString);
        const xslt = xmlParser.xmlParse(xsltString);
        const outXmlString = await xsltClass.xsltProcess(
            xml,
            xslt
        );

        assert.equal(outXmlString, expectedOutString);
    });

    it('supports prefixed variable names in XPath references', async () => {
        const xmlString = (
            `<root>
                <quantity>12.34</quantity>
            </root>`
        );

        const xsltString = `<?xml version="1.0"?>
            <xsl:stylesheet version="1.0"
                xmlns:xsl="http://www.w3.org/1999/XSL/Transform"
                xmlns:myns="http://www.example.com">
                <xsl:template match="/">
                    <out>
                        <xsl:for-each select="/*/quantity">
                            <xsl:variable name="myns:contentStrings_1">
                                <xsl:value-of select="concat('Q-', string(.))" />
                            </xsl:variable>
                            <xsl:variable name="myns:sContent_1" select="string($myns:contentStrings_1)" />
                            <xsl:value-of select="$myns:sContent_1" />
                        </xsl:for-each>
                    </out>
                </xsl:template>
            </xsl:stylesheet>`;

        const xsltClass = new Xslt();
        const xmlParser = new XmlParser();
        const xml = xmlParser.xmlParse(xmlString);
        const xslt = xmlParser.xmlParse(xsltString);
        const outXmlString = await xsltClass.xsltProcess(xml, xslt);

        assert.equal(outXmlString, '<out>Q-12.34</out>');
    });
});

describe('names without a prefix', () => {
    const source =
        '<r xmlns:p="urn:p" xml:lang="en"><e a="1" p:a="2">none</e><p:e>p</p:e><e xmlns="urn:d">d</e> <p:s> </p:s></r>';
    const run = (declarations: string, content: string, attributes = '', version = '2.0') => {
        const xmlParser = new XmlParser();
        return new Xslt().xsltProcess(
            xmlParser.xmlParse(source),
            xmlParser.xmlParse(
                `<xsl:stylesheet version="${version}" xmlns:xsl="http://www.w3.org/1999/XSL/Transform" xmlns:p="urn:p" ${attributes}>` +
                `<xsl:output method="text"/>${declarations}<xsl:template match="/">${content}</xsl:template></xsl:stylesheet>`
            )
        );
    };
    const all = (select: string) => `<xsl:for-each select="${select}">[<xsl:value-of select="."/>]</xsl:for-each>`;

    describe.each(['1.0', '2.0', '3.0'])('in XSLT %s', (version) => {
        it.each([
            ['//e', '[none]'],
            ['//p:e', '[p]'],
            ['//e/@a', '[1]'],
            ['//e/@p:a', '[2]'],
            ['/*/@xml:lang', '[en]'],
            ['/*/@lang', ''],
        ])('%s finds "%s"', async (expression, expected) => {
            assert.equal(await run('', all(expression), '', version), expected);
        });

        it.each([
            ['e', 'x|p|d'],
            ['p:e', 'none|x|d'],
            ['p:*', 'none|x|d'],
            ['r/e', 'x|p|d'],
            ['e[1]', 'x|p|d'],
            ['*', 'x|x|x'],
        ])('match="%s" gives "%s"', async (match, expected) => {
            const declarations = `<xsl:template match="${match}" mode="m">x</xsl:template>`;
            const content = [1, 2, 3].map((n) => `<xsl:apply-templates select="/*/*[${n}]" mode="m"/>`).join('|');
            assert.equal(await run(declarations, content, '', version), expected);
        });

        it.each([
            ['@a', 'x2'],
            ['@p:a', '1x'],
            ['@p:*', '1x'],
            ['@*', 'xx'],
        ])('match="%s" gives "%s"', async (match, expected) => {
            const declarations = `<xsl:template match="${match}" priority="1">x</xsl:template>` +
                '<xsl:template match="@*" priority="0"><xsl:value-of select="."/></xsl:template>';
            assert.equal(await run(declarations, '<xsl:apply-templates select="//e/@*"/>', '', version), expected);
        });
    });

    it('xsl:number counts nodes with the same namespace', async () => {
        const number = (attributes: string) =>
            run('', `<xsl:for-each select="/*/*"><xsl:number ${attributes}/>,</xsl:for-each>`);
        assert.equal(await number(''), '1,1,1,1,');
        assert.equal(await number('count="e" level="any"'), '1,1,1,1,');
        assert.equal(await number('count="p:*"'), ',1,,2,');
        assert.equal(await number('count="e" level="any" xpath-default-namespace="urn:d"'), '0,0,1,1,');
    });

    it('xsl:key uses the namespace', async () => {
        const key = (attributes: string) =>
            run(`<xsl:key name="k" match="e" use="'x'" ${attributes}/>`, all("key('k', 'x')"));
        assert.equal(await key(''), '[none]');
        assert.equal(await key('xpath-default-namespace="urn:d"'), '[d]');
    });

    describe('with xpath-default-namespace', () => {
        it('are in that namespace, except for attributes', async () => {
            const attributes = 'xpath-default-namespace="urn:d"';
            assert.equal(await run('', all('//e'), attributes), '[d]');
            assert.equal(await run('', all('//p:e'), attributes), '[p]');
            assert.equal(await run('', all('/*/*/@a'), attributes), '[1]');
        });

        it('are in the one of the closest element', async () => {
            const content = `${all('//e')}<a xsl:xpath-default-namespace="">${all('//e')}</a>` +
                `<a xpath-default-namespace="urn:x">${all('//e')}</a>`;
            assert.equal(await run('', content, 'xpath-default-namespace="urn:d"'), '[d][none][d]');
        });

        it('are in the one of the template that has the pattern', async () => {
            const declarations =
                '<xsl:template match="e" xpath-default-namespace="urn:d">D</xsl:template><xsl:template match="e">N</xsl:template>' +
                '<xsl:template match="p:s"/>';
            assert.equal((await run(declarations, '<xsl:apply-templates select="//e | //p:e | /*/*"/>')).trim(), 'NpD');
        });

        it('are in that namespace in xsl:strip-space', async () => {
            const copy = '[<xsl:apply-templates select="//p:s"/>]';
            assert.equal(await run('<xsl:strip-space elements="s"/>', copy), '[ ]');
            assert.equal(await run('<xsl:strip-space elements="s" xpath-default-namespace="urn:p"/>', copy), '[]');
        });

        it('does not write the attribute of a literal result element', async () => {
            const result = await run('', '<a xsl:xpath-default-namespace="urn:d"/>', '');
            assert.equal(result, '');
            const xmlParser = new XmlParser();
            const output = await new Xslt().xsltProcess(xmlParser.xmlParse('<r/>'), xmlParser.xmlParse(
                '<a xsl:version="2.0" xsl:xpath-default-namespace="urn:d" xmlns:xsl="http://www.w3.org/1999/XSL/Transform"/>'
            ));
            assert.equal(output, '<a/>');
        });
    });
});
