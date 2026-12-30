import assert from 'assert';

import { XmlParser } from '../../src/dom';
import { Xslt } from '../../src/xslt';

const NAMESPACE = 'urn:q';

describe('Namespaces of created nodes', () => {
    const source = `<r xmlns:z="${NAMESPACE}" z:a="1"><z:e z:k="3"/><e/></r>`;
    const createStylesheet = (content: string, declarations = '', attributes = '') =>
        new XmlParser().xmlParse(
            `<xsl:stylesheet version="3.0" xmlns:xsl="http://www.w3.org/1999/XSL/Transform" xmlns:q="${NAMESPACE}" ${attributes}>` +
                `${declarations}<xsl:template match="/">${content}</xsl:template></xsl:stylesheet>`
        );
    const transform = (content: string, declarations?: string, attributes?: string) =>
        new Xslt().xsltProcess(new XmlParser().xmlParse(source), createStylesheet(content, declarations, attributes));
    const evaluate = (content: string, expression: string, attributes = 'exclude-result-prefixes="q"') =>
        transform(
            `<xsl:variable name="v">${content}</xsl:variable>[<xsl:value-of select="${expression}"/>]`,
            '<xsl:output method="text"/>',
            attributes
        );

    describe('in XPath', () => {
        it.each([
            ['<q:e/>', 'count($v/q:e), count($v/e)', '1 0'],
            ['<q:e/>', 'namespace-uri($v/*), name($v/*)', 'urn:q q:e'],
            ['<q:e/>', '$v/* instance of element(q:e)', 'true'],
            ['<e/>', 'count($v/e)', '1'],
            ['<e q:a="1"/>', 'count($v/e/@q:a), count($v/e/@a)', '1 0'],
            ['<e xml:lang="en"/>', '$v/e/@xml:lang', 'en'],
            ['<xsl:element name="q:e"/>', 'count($v/q:e)', '1'],
            ['<xsl:element name="e" namespace="urn:q"/>', 'count($v/q:e)', '1'],
            ['<e><xsl:attribute name="q:a">1</xsl:attribute></e>', 'count($v/e/@q:a)', '1'],
            ['<xsl:copy-of select="/r/q:e"/>', 'count($v/q:e/@q:k)', '1'],
            ['<xsl:for-each select="/r/q:e"><xsl:copy/></xsl:for-each>', 'count($v/q:e)', '1']
        ])('%s: %s is %s', async (content, expression, expected) => {
            assert.equal(await evaluate(content, expression), `[${expected}]`);
        });

        it('uses the default namespace of the stylesheet for literal elements', async () => {
            assert.equal(await evaluate('<e/>', 'count($v/e), count($v/q:e)', 'xmlns="urn:q"'), '[0 1]');
            assert.equal(
                await evaluate('<e/>', 'count($v/e)', 'xmlns="urn:q" xpath-default-namespace="urn:q"'),
                '[1]'
            );
        });

        it('works in match patterns', async () => {
            const result = await transform(
                '<xsl:variable name="v"><q:e/></xsl:variable><xsl:apply-templates select="$v/*"/>',
                '<xsl:template match="q:e"><a/></xsl:template><xsl:template match="e"><b/></xsl:template>'
            );
            assert.equal(result, '<a/>');
        });

        it('finds copies of HTML elements without a prefix', async () => {
            const html = new XmlParser().xmlParse('<html xmlns="http://www.w3.org/1999/xhtml"><div/></html>');
            html.contentType = 'text/html';
            const content =
                '<xsl:variable name="v"><xsl:copy-of select="/html/div"/></xsl:variable><o><xsl:value-of select="count($v/div)"/></o>';
            assert.equal(await new Xslt().xsltProcess(html, createStylesheet(content)), '<o>1</o>');
        });
    });

    it('are in the document of xsltProcessToDocument()', async () => {
        const result = await new Xslt().xsltProcessToDocument(
            new XmlParser().xmlParse(source),
            createStylesheet('<q:e q:a="1"/>')
        );
        assert.equal(result.documentElement.namespaceUri, NAMESPACE);
        assert.equal(result.documentElement.getAttributeNS(NAMESPACE, 'a'), '1');
    });

    describe('of xsl:element', () => {
        it.each([
            ['<xsl:element name="q:e"><q:f/></xsl:element>', '<q:e xmlns:q="urn:q"><q:f/></q:e>'],
            ['<xsl:element name="e" namespace="urn:z"><xsl:element name="f" namespace="urn:z"/></xsl:element>', '<e xmlns="urn:z"><f/></e>'],
            ['<xsl:element name="p:e" namespace="urn:{\'z\'}"/>', '<p:e xmlns:p="urn:z"/>'],
            ['<xsl:element name="q:e" namespace=""/>', '<e/>']
        ])('%s writes %s', async (content, expected) => {
            assert.equal(await transform(content), expected);
        });

        it('is the default namespace of the stylesheet, without a prefix', async () => {
            assert.equal(await transform('<xsl:element name="e"/>', '', 'xmlns="urn:d"'), '<e xmlns="urn:d"/>');
        });

        it('gives a warning if the prefix is not declared', async () => {
            const xslt = new Xslt();
            const warnings: string[] = [];
            xslt.warningsCallback = (message: string) => warnings.push(message);
            const stylesheet = createStylesheet('<xsl:element name="u:e"/>');
            assert.equal(await xslt.xsltProcess(new XmlParser().xmlParse(source), stylesheet), '<u:e/>');
            assert.deepEqual(warnings, ['<xsl:element>: the prefix of "u:e" is not declared.']);
        });
    });

    describe('of xsl:attribute', () => {
        const attribute = (name: string, namespace?: string, value = '1') =>
            `<xsl:attribute name="${name}"${namespace ? ` namespace="${namespace}"` : ''}>${value}</xsl:attribute>`;

        it.each([
            ['a prefix of the stylesheet', attribute('q:a'), '<o q:a="1" xmlns:q="urn:q"/>'],
            ['an expression', attribute('p:a', "{'urn:z'}"), '<o p:a="1" xmlns:p="urn:z"/>'],
            [
                'no prefix',
                attribute('a', 'urn:z') + attribute('b', 'urn:z') + attribute('c', 'urn:y'),
                '<o ns0:a="1" xmlns:ns0="urn:z" ns0:b="1" ns1:c="1" xmlns:ns1="urn:y"/>'
            ],
            ['the same name with another prefix', attribute('q:a') + attribute('w:a', 'urn:q', '2'), '<o q:a="2" xmlns:q="urn:q"/>'],
            ['xml', attribute('xml:lang'), '<o xml:lang="1"/>']
        ])('works with %s', async (_, content, expected) => {
            assert.equal(await transform(`<o>${content}</o>`), expected);
        });

        it('does not change the namespace of the element', async () => {
            assert.equal(
                await transform(`<q:o>${attribute('q:a', 'urn:z')}</q:o>`),
                '<q:o xmlns:q="urn:q" ns0:a="1" xmlns:ns0="urn:z"/>'
            );
        });

        it('is declared for attribute sets', async () => {
            const set = `<xsl:attribute-set name="s">${attribute('q:a')}</xsl:attribute-set>`;
            assert.equal(await transform('<o xsl:use-attribute-sets="s"/>', set), '<o q:a="1" xmlns:q="urn:q"/>');
        });
    });

    it('are declared again if a closer declaration hides them', async () => {
        const content = '<xsl:element name="p:a" namespace="urn:1"><xsl:element name="p:b" namespace="urn:2">' +
            '<xsl:element name="p:c" namespace="urn:1"/></xsl:element></xsl:element>';
        assert.equal(await transform(content), '<p:a xmlns:p="urn:1"><p:b xmlns:p="urn:2"><p:c xmlns:p="urn:1"/></p:b></p:a>');
    });
});
