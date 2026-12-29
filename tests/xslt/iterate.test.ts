import assert from 'assert';

import { XmlParser } from "../../src/dom";
import { Xslt } from "../../src/xslt";

describe('xsl:iterate (XSLT 3.0)', () => {
    const xsltClass = new Xslt();
    const xmlParser = new XmlParser();

    describe('Basic Iteration', () => {
        it('should iterate over a node sequence and output values', async () => {
            const xmlString = `<root>
                <n>1</n>
                <n>2</n>
                <n>3</n>
            </root>`;

            const xsltString = `<?xml version="1.0"?>
            <xsl:stylesheet version="3.0" xmlns:xsl="http://www.w3.org/1999/XSL/Transform">
                <xsl:output method="xml" omit-xml-declaration="yes"/>
                <xsl:template match="/">
                    <result>
                        <xsl:iterate select="//n">
                            <xsl:param name="sum" select="0"/>
                            <item><xsl:value-of select="."/></item>
                            <xsl:next-iteration>
                                <xsl:with-param name="sum" select="$sum + number(.)"/>
                            </xsl:next-iteration>
                        </xsl:iterate>
                    </result>
                </xsl:template>
            </xsl:stylesheet>`;

            const xml = xmlParser.xmlParse(xmlString);
            const xslt = xmlParser.xmlParse(xsltString);
            const result = await xsltClass.xsltProcess(xml, xslt);

            // Should iterate through items outputting values
            assert(result.includes('<item>1</item>'), `Expected to find '<item>1</item>', got: ${result}`);
            assert(result.includes('<item>3</item>'), `Expected to find '<item>3</item>', got: ${result}`);
        });

        it('should process on-completion after iteration finishes', async () => {
            const xmlString = `<root>
                <n>1</n>
                <n>2</n>
                <n>3</n>
            </root>`;

            const xsltString = `<?xml version="1.0"?>
            <xsl:stylesheet version="3.0" xmlns:xsl="http://www.w3.org/1999/XSL/Transform">
                <xsl:output method="xml" omit-xml-declaration="yes"/>
                <xsl:template match="/">
                    <result>
                        <xsl:iterate select="//n">
                            <xsl:param name="count" select="0"/>
                            <xsl:next-iteration>
                                <xsl:with-param name="count" select="$count + 1"/>
                            </xsl:next-iteration>
                            <xsl:on-completion>
                                <final><xsl:value-of select="$count"/></final>
                            </xsl:on-completion>
                        </xsl:iterate>
                    </result>
                </xsl:template>
            </xsl:stylesheet>`;

            const xml = xmlParser.xmlParse(xmlString);
            const xslt = xmlParser.xmlParse(xsltString);
            const result = await xsltClass.xsltProcess(xml, xslt);

            // Should contain final count of 3
            assert(result.includes('<final>3</final>'), `Expected to find '<final>3</final>', got: ${result}`);
        });
    });

    describe('Accumulator Operations', () => {
        it('should accumulate sum across iterations', async () => {
            const xmlString = `<root>
                <n>2</n>
                <n>3</n>
                <n>5</n>
            </root>`;

            const xsltString = `<?xml version="1.0"?>
            <xsl:stylesheet version="3.0" xmlns:xsl="http://www.w3.org/1999/XSL/Transform">
                <xsl:output method="xml" omit-xml-declaration="yes"/>
                <xsl:template match="/">
                    <result>
                        <xsl:iterate select="//n">
                            <xsl:param name="total" select="0"/>
                            <xsl:next-iteration>
                                <xsl:with-param name="total" select="$total + number(.)"/>
                            </xsl:next-iteration>
                            <xsl:on-completion>
                                <sum><xsl:value-of select="$total"/></sum>
                            </xsl:on-completion>
                        </xsl:iterate>
                    </result>
                </xsl:template>
            </xsl:stylesheet>`;

            const xml = xmlParser.xmlParse(xmlString);
            const xslt = xmlParser.xmlParse(xsltString);
            const result = await xsltClass.xsltProcess(xml, xslt);

            // Sum should be 10
            assert(result.includes('<sum>10</sum>'), `Expected to find '<sum>10</sum>', got: ${result}`);
        });

        it('should handle string concatenation in accumulator', async () => {
            const xmlString = `<root>
                <c>a</c>
                <c>b</c>
                <c>c</c>
            </root>`;

            const xsltString = `<?xml version="1.0"?>
            <xsl:stylesheet version="3.0" xmlns:xsl="http://www.w3.org/1999/XSL/Transform">
                <xsl:output method="xml" omit-xml-declaration="yes"/>
                <xsl:template match="/">
                    <result>
                        <xsl:iterate select="//c">
                            <xsl:param name="concat" select="''"/>
                            <xsl:next-iteration>
                                <xsl:with-param name="concat" select="$concat || ."/>
                            </xsl:next-iteration>
                            <xsl:on-completion>
                                <value><xsl:value-of select="$concat"/></value>
                            </xsl:on-completion>
                        </xsl:iterate>
                    </result>
                </xsl:template>
            </xsl:stylesheet>`;

            const xml = xmlParser.xmlParse(xmlString);
            const xslt = xmlParser.xmlParse(xsltString);
            const result = await xsltClass.xsltProcess(xml, xslt);

            // Should concatenate to 'abc'
            assert(result.includes('<value>abc</value>'), `Expected to find '<value>abc</value>', got: ${result}`);
        });
    });

    describe('Multiple Accumulators', () => {
        it('should support multiple iteration parameters', async () => {
            const xmlString = `<root>
                <v>1</v>
                <v>2</v>
                <v>3</v>
                <v>4</v>
            </root>`;

            const xsltString = `<?xml version="1.0"?>
            <xsl:stylesheet version="3.0" xmlns:xsl="http://www.w3.org/1999/XSL/Transform">
                <xsl:output method="xml" omit-xml-declaration="yes"/>
                <xsl:template match="/">
                    <result>
                        <xsl:iterate select="//v">
                            <xsl:param name="sum" select="0"/>
                            <xsl:param name="count" select="0"/>
                            <xsl:next-iteration>
                                <xsl:with-param name="sum" select="$sum + number(.)"/>
                                <xsl:with-param name="count" select="$count + 1"/>
                            </xsl:next-iteration>
                            <xsl:on-completion>
                                <stats>
                                    <total><xsl:value-of select="$sum"/></total>
                                    <items><xsl:value-of select="$count"/></items>
                                </stats>
                            </xsl:on-completion>
                        </xsl:iterate>
                    </result>
                </xsl:template>
            </xsl:stylesheet>`;

            const xml = xmlParser.xmlParse(xmlString);
            const xslt = xmlParser.xmlParse(xsltString);
            const result = await xsltClass.xsltProcess(xml, xslt);

            // Should have sum=10 and count=4
            assert(result.includes('<total>10</total>'), `Expected to find '<total>10</total>', got: ${result}`);
            assert(result.includes('<items>4</items>'), `Expected to find '<items>4</items>', got: ${result}`);
        });
    });

    describe('Complex Iteration Scenarios', () => {
        it('should iterate over node sequences and calculate product', async () => {
            const xmlString = `<root>
                <item>1</item>
                <item>2</item>
                <item>3</item>
            </root>`;

            const xsltString = `<?xml version="1.0"?>
            <xsl:stylesheet version="3.0" xmlns:xsl="http://www.w3.org/1999/XSL/Transform">
                <xsl:output method="xml" omit-xml-declaration="yes"/>
                <xsl:template match="/">
                    <result>
                        <xsl:iterate select="//item">
                            <xsl:param name="prod" select="1"/>
                            <node><xsl:value-of select="."/></node>
                            <xsl:next-iteration>
                                <xsl:with-param name="prod" select="$prod * number(.)"/>
                            </xsl:next-iteration>
                            <xsl:on-completion>
                                <product><xsl:value-of select="$prod"/></product>
                            </xsl:on-completion>
                        </xsl:iterate>
                    </result>
                </xsl:template>
            </xsl:stylesheet>`;

            const xml = xmlParser.xmlParse(xmlString);
            const xslt = xmlParser.xmlParse(xsltString);
            const result = await xsltClass.xsltProcess(xml, xslt);

            // Product should be 1*2*3 = 6
            assert(result.includes('<product>6</product>'), `Expected to find '<product>6</product>', got: ${result}`);
        });

        it('should accumulate value without iteration body output', async () => {
            const xmlString = `<root>
                <v>1</v>
                <v>2</v>
                <v>3</v>
            </root>`;

            const xsltString = `<?xml version="1.0"?>
            <xsl:stylesheet version="3.0" xmlns:xsl="http://www.w3.org/1999/XSL/Transform">
                <xsl:output method="xml" omit-xml-declaration="yes"/>
                <xsl:template match="/">
                    <result>
                        <xsl:iterate select="//v">
                            <xsl:param name="n" select="0"/>
                            <xsl:next-iteration>
                                <xsl:with-param name="n" select="$n + number(.)"/>
                            </xsl:next-iteration>
                            <xsl:on-completion>
                                <final><xsl:value-of select="$n"/></final>
                            </xsl:on-completion>
                        </xsl:iterate>
                    </result>
                </xsl:template>
            </xsl:stylesheet>`;

            const xml = xmlParser.xmlParse(xmlString);
            const xslt = xmlParser.xmlParse(xsltString);
            const result = await xsltClass.xsltProcess(xml, xslt);

            // Should have completion output but no iteration body items
            assert(result.includes('<final>6</final>'), `Expected to find '<final>6</final>', got: ${result}`);
        });
    });

    describe('Error Handling', () => {
        it('should work without on-completion element', async () => {
            const xmlString = `<root>
                <n>1</n>
                <n>2</n>
            </root>`;

            const xsltString = `<?xml version="1.0"?>
            <xsl:stylesheet version="3.0" xmlns:xsl="http://www.w3.org/1999/XSL/Transform">
                <xsl:output method="xml" omit-xml-declaration="yes"/>
                <xsl:template match="/">
                    <result>
                        <xsl:iterate select="//n">
                            <xsl:param name="x" select="0"/>
                            <item><xsl:value-of select="."/></item>
                            <xsl:next-iteration>
                                <xsl:with-param name="x" select="$x + 1"/>
                            </xsl:next-iteration>
                        </xsl:iterate>
                    </result>
                </xsl:template>
            </xsl:stylesheet>`;

            const xml = xmlParser.xmlParse(xmlString);
            const xslt = xmlParser.xmlParse(xsltString);

            // This should work - iterate can work without on-completion
            const result = await xsltClass.xsltProcess(xml, xslt);
            assert(result.includes('result'), `Expected result element in: ${result}`);
        });
    });
});

describe('xsl:iterate with atomic values', () => {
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

    it('makes each value the context item', async () => {
        assert.equal(
            await transform('<xsl:iterate select="1 to 3"><xsl:param name="s" select="0"/><v><xsl:value-of select=". + $s"/></v>' +
                '<xsl:next-iteration><xsl:with-param name="s" select="$s + ."/></xsl:next-iteration></xsl:iterate>',
                '3.0'),
            '<o><v>1</v><v>3</v><v>6</v></o>'
        );
    });
});

describe('xsl:break, xsl:next-iteration and xsl:where-populated (XSLT 3.0)', () => {
    const run = (content: string, options = {}) => {
        const xmlParser = new XmlParser();
        return new Xslt(options).xsltProcess(
            xmlParser.xmlParse('<r><i>1</i><i>2</i><i>3</i></r>'),
            xmlParser.xmlParse(
                '<xsl:stylesheet version="3.0" xmlns:xsl="http://www.w3.org/1999/XSL/Transform" xmlns:p="urn:p" exclude-result-prefixes="p">' +
                `<xsl:template match="/"><o>${content}</o></xsl:template></xsl:stylesheet>`
            )
        );
    };
    const param = '<xsl:param name="s" select="0"/>';
    const add = '<xsl:next-iteration><xsl:with-param name="s" select="$s + ."/></xsl:next-iteration>';
    const completion = '<xsl:on-completion>end:<xsl:value-of select="$s"/></xsl:on-completion>';

    describe('xsl:break', () => {
        it('ends the loop without xsl:on-completion', async () => {
            const loop = (limit: number) => `<xsl:iterate select="/r/i">${param}${completion}<v><xsl:value-of select="."/></v>` +
                `<xsl:choose><xsl:when test="$s + . ge ${limit}"><xsl:break>stop:<xsl:value-of select="$s + ."/></xsl:break></xsl:when>` +
                `<xsl:otherwise>${add}</xsl:otherwise></xsl:choose></xsl:iterate>`;
            assert.equal(await run(loop(3)), '<o><v>1</v><v>2</v>stop:3</o>');
            assert.equal(await run(loop(9)), '<o><v>1</v><v>2</v><v>3</v>end:6</o>');
        });

        it('may have a select attribute, or be empty', async () => {
            assert.equal(await run('<xsl:iterate select="1 to 9"><xsl:break select="., \'x\'"/></xsl:iterate>'), '<o>1 x</o>');
            assert.equal(
                await run('<xsl:iterate select="1 to 9">[{.}]<xsl:if test=". = 2"><xsl:break/></xsl:if></xsl:iterate>'),
                '<o>[1][2]</o>'
            );
        });

        it('only ends the closest xsl:iterate', async () => {
            const inner = '<xsl:iterate select="1 to 9">{.}<xsl:if test=". = 2"><xsl:break/></xsl:if></xsl:iterate>';
            assert.equal(await run(`<xsl:iterate select="1 to 2">[${inner}]</xsl:iterate>`), '<o>[12][12]</o>');
        });

        it.each([
            ['XTSE3120', '<xsl:break/>'],
            ['XTSE3120', '<xsl:iterate select="1"><xsl:break/><a/></xsl:iterate>'],
            ['XTSE3120', '<xsl:iterate select="1"><xsl:if test="true()"><xsl:break/></xsl:if>text</xsl:iterate>'],
            ['XTSE3120', '<xsl:iterate select="1"><xsl:for-each select="1"><xsl:break/></xsl:for-each></xsl:iterate>'],
            ['XTSE3120', '<xsl:iterate select="1"><xsl:next-iteration/><a/></xsl:iterate>'],
            ['XTSE3125', '<xsl:iterate select="1"><xsl:break select="1">x</xsl:break></xsl:iterate>'],
            ['XTSE3130', '<xsl:iterate select="1"><xsl:next-iteration><xsl:with-param name="q" select="1"/></xsl:next-iteration></xsl:iterate>'],
        ])('fails with %s in %s', async (code, content) => {
            await expect(run(content)).rejects.toMatchObject({ message: expect.stringContaining(code) });
        });
    });

    describe('xsl:iterate', () => {
        it('has the position and the size of the sequence', async () => {
            assert.equal(await run('<xsl:iterate select="/r/i">{position()}/{last()} </xsl:iterate>'), '<o>1/3 2/3 3/3 </o>');
        });

        it('keeps the parameters that xsl:next-iteration does not have', async () => {
            const params = `${param}<xsl:param name="t" select="$s + 5"/>`;
            assert.equal(
                await run(`<xsl:iterate select="/r/i">${params}<xsl:on-completion>{$s},{$t}</xsl:on-completion>` +
                    `<xsl:if test=". != 2">${add}</xsl:if></xsl:iterate>`),
                '<o>4,5</o>'
            );
        });

        it('gives the initial parameters to xsl:on-completion if there are no items', async () => {
            assert.equal(await run(`<xsl:iterate select="()">${param}${completion}</xsl:iterate>`), '<o>end:0</o>');
        });

        it('accepts parameters with content, and ignores the ones of the stylesheet', async () => {
            const params = '<xsl:param name="a"><b>x</b></xsl:param><xsl:param name="c"/>';
            assert.equal(
                await run(`<xsl:iterate select="1 to 2">${params}[<xsl:copy-of select="$a"/>{$c}]<xsl:next-iteration>` +
                    '<xsl:with-param name="a">y</xsl:with-param></xsl:next-iteration></xsl:iterate>',
                { parameters: [{ name: 'c', value: 'global' }] }),
                '<o>[<b>x</b>][y]</o>'
            );
        });
    });

    describe('xsl:where-populated', () => {
        it.each([
            ['<ul class="c"><xsl:for-each select="/r/x"><li/></xsl:for-each></ul>', '<o/>'],
            ['<ul class="c"><xsl:for-each select="/r/i"><li/></xsl:for-each></ul>', '<o><ul class="c"><li/><li/><li/></ul></o>'],
            ['<a><xsl:value-of select="\'\'"/></a><b> <xsl:text> </xsl:text></b>', '<o><b> </b></o>'],
            ['<xsl:comment/><xsl:comment>c</xsl:comment>', '<o><!--c--></o>'],
            ['<xsl:attribute name="a"/><xsl:attribute name="b">1</xsl:attribute>', '<o b="1"/>'],
            ['<xsl:sequence select="1, \'\', 2"/>', '<o>1 2</o>'],
        ])('%s gives %s', async (content, expected) => {
            assert.equal(await run(`<xsl:where-populated>${content}</xsl:where-populated>`), expected);
        });

        it('keeps the order, the separators and the namespaces', async () => {
            const populated = (content: string) => `<xsl:where-populated>${content}</xsl:where-populated>`;
            assert.equal(await run(`<a/>${populated('<b/><c>1</c>')}<d/>`), '<o><a/><c>1</c><d/></o>');
            assert.equal(
                await run(`<xsl:sequence select="1"/>${populated('<xsl:sequence select="2"/>')}<xsl:sequence select="3"/>`),
                '<o>1 2 3</o>'
            );
            assert.equal(await run(`<p:a>${populated('<p:b>1</p:b>')}</p:a>`), await run('<p:a><p:b>1</p:b></p:a>'));
        });
    });

    it('are known by element-available()', async () => {
        assert.equal(
            await run('{element-available(\'xsl:break\')} {element-available(\'xsl:where-populated\')}'),
            '<o>true true</o>'
        );
    });
});
