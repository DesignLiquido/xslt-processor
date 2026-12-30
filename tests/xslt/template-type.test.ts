import assert from 'assert';

import { XmlParser } from '../../src/dom';
import { Xslt } from '../../src/xslt';

describe('The type of templates', () => {
    const transform = (declarations: string, version = '3.0', xml = '<r a="5"><i>1</i><i>2</i></r>') => {
        const xmlParser = new XmlParser();
        return new Xslt().xsltProcess(
            xmlParser.xmlParse(xml),
            xmlParser.xmlParse(
                `<xsl:stylesheet version="${version}" xmlns:xsl="http://www.w3.org/1999/XSL/Transform" ` +
                    'xmlns:xs="http://www.w3.org/2001/XMLSchema" xmlns:q="urn:q" xmlns:err="http://www.w3.org/2005/xqt-errors" ' +
                    `exclude-result-prefixes="xs q err">${declarations}</xsl:stylesheet>`
            )
        );
    };
    const call = '<xsl:call-template name="t"/>';
    const named = (type: string, content: string, main = `<o>${call}</o>`, version?: string, xml?: string) =>
        transform(
            `<xsl:template match="/">${main}</xsl:template><xsl:template name="t" as="${type}">${content}</xsl:template>`,
            version,
            xml
        );

    it.each([
        ['xs:integer', '<xsl:sequence select="/r/@a"/>', '<o>5</o>'],
        ['xs:integer', '<xsl:param name="p" select="3"/><xsl:sequence select="$p"/>', '<o>3</o>'],
        ['xs:integer*', '<xsl:sequence select="/r/i"/>', '<o>1 2</o>'],
        ['element()', '\n  <a/>\n  ', '<o><a/></o>'],
        ['element()*', '<xsl:sequence select="/r/i"/><b/>', '<o><i>1</i><i>2</i><b/></o>'],
        ['attribute()*', '<xsl:attribute name="x">1</xsl:attribute><xsl:sequence select="/r/@a"/>', '<o x="1" a="5"/>'],
        ['document-node()', '<xsl:sequence select="/"/>', '<o><r a="5"><i>1</i><i>2</i></r></o>'],
        ['document-node(element(r))', '<xsl:copy-of select="/"/>', '<o><r a="5"><i>1</i><i>2</i></r></o>'],
        ['empty-sequence()', '<xsl:if test="false()">x</xsl:if>', '<o/>'],
        ['element(q:e)', '<q:e/>', '<o><q:e xmlns:q="urn:q"/></o>'],
        ['element(q:e)', '<e xmlns="urn:q"/>', '<o><e xmlns="urn:q"/></o>'],
        ['attribute(q:a)', '<xsl:attribute name="q:a">1</xsl:attribute>', '<o q:a="1" xmlns:q="urn:q"/>']
    ])('%s accepts %s', async (type, content, expected) => {
        assert.equal(await named(type, content), expected);
    });

    it.each([
        ['xs:integer', '<xsl:sequence select="/r/i"/>', /XTTE0505.*<xsl:template name="t">.*xs:integer.*2 items/],
        ['xs:integer', 'x', /XTTE0505.*"x" cannot be converted/],
        ['element()', '', /XTTE0505.*it is empty/],
        ['element()', '<xsl:value-of select="1"/>', /XTTE0505.*"#text"/],
        ['element(e)', '<q:e/>', /XTTE0505.*"q:e"/],
        ['document-node()', '<xsl:sequence select="/r"/>', /XTTE0505.*"r"/],
        ['nonsense()', '<a/>', /XPST0051/]
    ])('%s rejects %s', async (type, content, error) => {
        await assert.rejects(named(type, content), error);
    });

    it('checks the attributes copied from the source', async () => {
        const xml = '<r xmlns:z="urn:q" z:a="1"/>';
        const copy = '<xsl:copy-of select="/r/@*"/>';
        assert.equal(await named('attribute(q:a)', copy, undefined, '3.0', xml), '<o z:a="1" xmlns:z="urn:q"/>');
        await assert.rejects(named('attribute(a)', copy, undefined, '3.0', xml), /XTTE0505/);
    });

    it('gives atomic values, not text nodes, with an atomic type', async () => {
        assert.equal(await named('xs:string', '<xsl:value-of select="1"/>', `<o>${call}${call}</o>`), '<o>1 1</o>');
        assert.equal(await named('text()', '<xsl:value-of select="1"/>', `<o>${call}${call}</o>`), '<o>11</o>');
    });

    it('keeps the original nodes and the types in a variable', async () => {
        const variable = (type: string, expression: string) =>
            `<xsl:variable name="v" as="${type}">${call}</xsl:variable><o><xsl:value-of select="${expression}"/></o>`;
        const first = '<xsl:sequence select="/r/i[1]"/>';
        assert.equal(await named('element()', first, variable('element()', '$v is /r/i[1]')), '<o>true</o>');
        const numbers = '<xsl:sequence select="/r/i"/>';
        assert.equal(await named('xs:integer*', numbers, variable('item()*', 'sum($v)')), '<o>3</o>');
        const map = '<xsl:map><xsl:map-entry key="1" select="2"/></xsl:map>';
        assert.equal(await named('map(*)', map, variable('map(*)', '$v?1')), '<o>2</o>');
    });

    it('keeps disable-output-escaping', async () => {
        const content = '<xsl:value-of select="\'&lt;b>\'" disable-output-escaping="yes"/>';
        assert.equal(await named('text()', content), '<o><b></o>');
    });

    it('applies to template rules, xsl:next-match and xsl:apply-templates', async () => {
        const result = await transform(
            '<xsl:template match="/" as="element(o)"><o><xsl:apply-templates/></o></xsl:template>' +
                '<xsl:template match="i" priority="2" as="element(b)"><b><xsl:next-match/></b></xsl:template>' +
                '<xsl:template match="i" as="xs:integer"><xsl:sequence select=". * 2"/></xsl:template>'
        );
        assert.equal(result, '<o><b>2</b><b>4</b></o>');
        await assert.rejects(
            transform('<xsl:template match="i" as="element()"><xsl:value-of select="."/></xsl:template>'),
            /XTTE0505.*<xsl:template match="i">/
        );
    });

    it('is an error that xsl:catch finds', async () => {
        const main = `<o><xsl:try>${call}<xsl:catch errors="err:XTTE0505">caught</xsl:catch></xsl:try></o>`;
        assert.equal(await named('element()', '<a/><b/>', main), '<o>caught</o>');
    });

    it('lets xsl:on-empty see an empty result', async () => {
        assert.equal(await named('element()*', '', `<o>${call}<xsl:on-empty>none</xsl:on-empty></o>`), '<o>none</o>');
    });

    it('is ignored in XSLT 1.0', async () => {
        assert.equal(await named('xs:integer', 'x', undefined, '1.0'), '<o>x</o>');
    });
});
