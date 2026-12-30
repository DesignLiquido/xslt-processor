import assert from 'assert';

import { XmlParser } from '../../src/dom';
import { Xslt } from '../../src/xslt';

describe('xsl:document', () => {
    const transform = (content: string, version = '2.0') => {
        const xmlParser = new XmlParser();
        return new Xslt().xsltProcess(
            xmlParser.xmlParse('<r/>'),
            xmlParser.xmlParse(
                `<xsl:stylesheet version="${version}" xmlns:xsl="http://www.w3.org/1999/XSL/Transform">` +
                    `<xsl:template match="/"><o>${content}</o></xsl:template></xsl:stylesheet>`
            )
        );
    };
    const variable = (type: string, content: string, expression: string) =>
        transform(`<xsl:variable name="v" as="${type}">${content}</xsl:variable><xsl:value-of select="${expression}"/>`);

    it('gives a document in a sequence', async () => {
        const content = '<xsl:document><a/></xsl:document>';
        assert.equal(await variable('document-node(element(a))', content, 'count($v/a)'), '<o>1</o>');
        const documents = '<xsl:for-each select="1 to 3"><xsl:document><a n="{.}"/></xsl:document></xsl:for-each>';
        assert.equal(await variable('document-node()+', documents, 'count($v), $v[2]/a/@n'), '<o>3 2</o>');
    });

    it('writes its content inside an element', async () => {
        assert.equal(await transform('<xsl:document><a/>text</xsl:document>'), '<o><a/>text</o>');
        const unescaped = '<xsl:value-of select="\'&lt;b>\'" disable-output-escaping="yes"/>';
        assert.equal(await transform(`<xsl:document>${unescaped}</xsl:document>`), '<o><b></o>');
    });

    it('has text, not atomic values', async () => {
        const content = '<xsl:document><xsl:sequence select="1, 2"/></xsl:document><xsl:sequence select="3"/>';
        assert.equal(await transform(content), '<o>1 23</o>');
    });

    it("can't have attributes", async () => {
        await assert.rejects(transform('<xsl:document><xsl:attribute name="a"/></xsl:document>'), /XTDE0420.*"a"/);
    });

    it('is only available since XSLT 2.0', async () => {
        assert.equal(await transform('<xsl:value-of select="element-available(\'xsl:document\')"/>'), '<o>true</o>');
        await assert.rejects(transform('<xsl:document><a/></xsl:document>', '1.0'), /Unknown XSLT instruction/);
    });
});
