import assert from 'assert';

import { Xslt } from '../../src/xslt';
import { XmlParser } from '../../src/dom';

describe('xsl:on-empty / xsl:on-non-empty (XSLT 3.0)', () => {
    const xsltClass = new Xslt();
    const xmlParser = new XmlParser();

    it('handles xsl:on-empty when for-each selects nothing', async () => {
        const xmlString = `<root><items/></root>`;

        const xsltString = `<?xml version="1.0"?>
        <xsl:stylesheet version="3.0" xmlns:xsl="http://www.w3.org/1999/XSL/Transform">
            <xsl:output method="xml" omit-xml-declaration="yes"/>
            <xsl:template match="/">
                <result>
                    <xsl:for-each select="//missing">
                        <xsl:on-empty><empty>none</empty></xsl:on-empty>
                        <xsl:on-non-empty><should-not>no</should-not></xsl:on-non-empty>
                        <item>should-not-run</item>
                    </xsl:for-each>
                </result>
            </xsl:template>
        </xsl:stylesheet>`;

        const xml = xmlParser.xmlParse(xmlString);
        const xslt = xmlParser.xmlParse(xsltString);
        const result = await xsltClass.xsltProcess(xml, xslt);

        assert(result.includes('<empty>none</empty>'), `Expected empty fallback, got: ${result}`);
        assert(!result.includes('should-not-run'), `Did not expect normal body, got: ${result}`);
    });

    it('handles xsl:on-non-empty for for-each when selection is non-empty', async () => {
        const xmlString = `<root><item>1</item><item>2</item></root>`;

        const xsltString = `<?xml version="1.0"?>
        <xsl:stylesheet version="3.0" xmlns:xsl="http://www.w3.org/1999/XSL/Transform">
            <xsl:output method="xml" omit-xml-declaration="yes"/>
            <xsl:template match="/">
                <result>
                    <xsl:for-each select="//item">
                        <xsl:on-non-empty>
                            <list>
                                <xsl:for-each select="//item">
                                    <i><xsl:value-of select="."/></i>
                                </xsl:for-each>
                            </list>
                        </xsl:on-non-empty>
                        <xsl:on-empty><empty>none</empty></xsl:on-empty>
                    </xsl:for-each>
                </result>
            </xsl:template>
        </xsl:stylesheet>`;

        const xml = xmlParser.xmlParse(xmlString);
        const xslt = xmlParser.xmlParse(xsltString);
        const result = await xsltClass.xsltProcess(xml, xslt);

        assert(result.includes('<list>'), `Expected list wrapper, got: ${result}`);
        assert(result.includes('<i>1</i>'), `Expected item 1, got: ${result}`);
        assert(result.includes('<i>2</i>'), `Expected item 2, got: ${result}`);
        assert(!result.includes('<empty>none</empty>'), `Did not expect empty fallback, got: ${result}`);
    });

    it('runs normal for-each body when on-non-empty is not present', async () => {
        const xmlString = `<root><item>1</item><item>2</item></root>`;

        const xsltString = `<?xml version="1.0"?>
        <xsl:stylesheet version="3.0" xmlns:xsl="http://www.w3.org/1999/XSL/Transform">
            <xsl:output method="xml" omit-xml-declaration="yes"/>
            <xsl:template match="/">
                <result>
                    <xsl:for-each select="//item">
                        <xsl:on-empty><empty>none</empty></xsl:on-empty>
                        <i><xsl:value-of select="."/></i>
                    </xsl:for-each>
                </result>
            </xsl:template>
        </xsl:stylesheet>`;

        const xml = xmlParser.xmlParse(xmlString);
        const xslt = xmlParser.xmlParse(xsltString);
        const result = await xsltClass.xsltProcess(xml, xslt);

        assert(result.includes('<i>1</i>'), `Expected item 1, got: ${result}`);
        assert(result.includes('<i>2</i>'), `Expected item 2, got: ${result}`);
        assert(!result.includes('<empty>none</empty>'), `Did not expect empty fallback, got: ${result}`);
    });

    it('handles xsl:on-empty for apply-templates when selection is empty', async () => {
        const xmlString = `<root><item>1</item></root>`;

        const xsltString = `<?xml version="1.0"?>
        <xsl:stylesheet version="3.0" xmlns:xsl="http://www.w3.org/1999/XSL/Transform">
            <xsl:output method="xml" omit-xml-declaration="yes"/>
            <xsl:template match="/">
                <result>
                    <xsl:apply-templates select="//missing">
                        <xsl:on-empty><empty>none</empty></xsl:on-empty>
                    </xsl:apply-templates>
                </result>
            </xsl:template>
        </xsl:stylesheet>`;

        const xml = xmlParser.xmlParse(xmlString);
        const xslt = xmlParser.xmlParse(xsltString);
        const result = await xsltClass.xsltProcess(xml, xslt);

        assert(result.includes('<empty>none</empty>'), `Expected empty fallback, got: ${result}`);
    });

    it('handles xsl:on-non-empty for apply-templates when selection is non-empty', async () => {
        const xmlString = `<root><item>1</item></root>`;

        const xsltString = `<?xml version="1.0"?>
        <xsl:stylesheet version="3.0" xmlns:xsl="http://www.w3.org/1999/XSL/Transform">
            <xsl:output method="xml" omit-xml-declaration="yes"/>
            <xsl:template match="/">
                <result>
                    <xsl:apply-templates select="//item">
                        <xsl:on-non-empty><has-items>yes</has-items></xsl:on-non-empty>
                    </xsl:apply-templates>
                </result>
            </xsl:template>
        </xsl:stylesheet>`;

        const xml = xmlParser.xmlParse(xmlString);
        const xslt = xmlParser.xmlParse(xsltString);
        const result = await xsltClass.xsltProcess(xml, xslt);

        assert(result.includes('<has-items>yes</has-items>'), `Expected non-empty marker, got: ${result}`);
    });

    describe('among other instructions', () => {
        const run = (content: string) =>
            new Xslt().xsltProcess(
                xmlParser.xmlParse('<r><i>1</i><i>2</i></r>'),
                xmlParser.xmlParse(
                    '<xsl:stylesheet version="3.0" xmlns:xsl="http://www.w3.org/1999/XSL/Transform">' +
                        `<xsl:template match="/r">${content}</xsl:template></xsl:stylesheet>`
                )
            );

        const list = (select: string) => `<ul>
            <xsl:on-non-empty><li>First</li></xsl:on-non-empty>
            <xsl:for-each select="${select}"><li><xsl:value-of select="."/></li></xsl:for-each>
            <xsl:on-non-empty select="'Last'"/>
            <xsl:on-empty>None</xsl:on-empty>
        </ul>`;

        it('writes xsl:on-non-empty in its place if the others write something', async () => {
            assert.equal(await run(list('i')), '<ul><li>First</li><li>1</li><li>2</li>Last</ul>');
        });

        it('writes xsl:on-empty if the others write nothing', async () => {
            assert.equal(await run(list('missing')), '<ul>None</ul>');
        });

        it.each([
            ['an empty string', '<xsl:value-of select="\'\'"/>', '<o>none</o>'],
            ['an empty atomic value', '<xsl:sequence select="\'\'"/>', '<o>none</o>'],
            ['a variable', '<xsl:variable name="v" select="1"/>', '<o>none</o>'],
            ['an empty element', '<e/>', '<o><e/></o>'],
            ['an attribute', '<xsl:attribute name="a">1</xsl:attribute>', '<o a="1"/>'],
            ['a comment', '<xsl:comment>c</xsl:comment>', '<o><!--c--></o>']
        ])('checks whether %s is content', async (_name, content, expected) => {
            assert.equal(await run(`<o>${content}<xsl:on-empty select="'none'"/></o>`), expected);
        });

        it('keeps the separators of atomic values', async () => {
            const content = '<xsl:sequence select="1, 2"/><xsl:sequence select="3"/><xsl:on-empty>none</xsl:on-empty>';
            assert.equal(await run(`<o>${content}</o>`), '<o>1 2 3</o>');
        });

        it('has the variables declared before it', async () => {
            const content = '<xsl:variable name="v" select="5"/><xsl:on-empty select="$v"/>';
            assert.equal(await run(`<o>${content}</o>`), '<o>5</o>');
        });

        it('works in other instructions', async () => {
            const onEmpty = '<xsl:value-of select="missing"/><xsl:on-empty>none</xsl:on-empty>';
            assert.equal(await run(`<o><xsl:if test="true()">${onEmpty}</xsl:if></o>`), '<o>none</o>');
            assert.equal(await run(`<xsl:copy>${onEmpty}</xsl:copy>`), '<r>none</r>');
            assert.equal(await run(`<o><xsl:iterate select="i">${onEmpty}</xsl:iterate></o>`), '<o>nonenone</o>');
        });

        it('rejects content after xsl:on-empty, and select with content', async () => {
            await assert.rejects(run('<o><xsl:on-empty>a</xsl:on-empty><b/></o>'), /XTSE0010/);
            await assert.rejects(run('<o><xsl:on-empty select="1">a</xsl:on-empty></o>'), /XTSE3185/);
        });
    });
});
