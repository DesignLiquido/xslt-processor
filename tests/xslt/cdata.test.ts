import { XmlParser, Xslt } from '../../src/index';

describe('CDATA sections in a template', () => {
    const transform = (xml: string, body: string, output = ''): Promise<string> => {
        const parser = new XmlParser();
        const stylesheet =
            '<xsl:stylesheet version="1.0" xmlns:xsl="http://www.w3.org/1999/XSL/Transform">' +
            `${output}${body}</xsl:stylesheet>`;
        return new Xslt().xsltProcess(parser.xmlParse(xml), parser.xmlParse(stylesheet));
    };

    // The expected results are those of xsltproc.
    it.each([
        ['alone', '<r><![CDATA[<b> & c]]></r>', '<r>&lt;b&gt; &amp; c</r>'],
        ['between text and instructions', '<r>a<![CDATA[<b>]]>c<xsl:value-of select="d"/><![CDATA[!]]></r>', '<r>a&lt;b&gt;cx!</r>'],
        ['with whitespace around it', '<r>\n  <![CDATA[a\n  b]]>\n</r>', '<r>\n  a\n  b\n</r>'],
        ['with only whitespace', '<r> <![CDATA[ ]]> </r>', '<r/>'],
        ['in xsl:variable', '<r><xsl:variable name="v"><![CDATA[a<b]]></xsl:variable><xsl:value-of select="$v"/></r>', '<r>a&lt;b</r>'],
        ['in xsl:attribute', '<r><xsl:attribute name="k"><![CDATA[a<b]]></xsl:attribute></r>', '<r k="a&lt;b"/>'],
        ['in xsl:if', '<r><xsl:if test="d"><![CDATA[yes]]></xsl:if></r>', '<r>yes</r>']
    ])('%s', async (_name, content, expected) => {
        expect(await transform('<d>x</d>', `<xsl:template match="/">${content}</xsl:template>`)).toBe(expected);
    });

    it('with the text output method', async () => {
        const output = await transform(
            '<d/>',
            '<xsl:template match="/"><![CDATA[if (1 < 2 && a) {}]]></xsl:template>',
            '<xsl:output method="text"/>'
        );
        expect(output).toBe('if (1 < 2 && a) {}');
    });

    it('with braces in a version 3.0 stylesheet', async () => {
        const parser = new XmlParser();
        const stylesheet =
            '<xsl:stylesheet version="3.0" xmlns:xsl="http://www.w3.org/1999/XSL/Transform">' +
            '<xsl:template match="/"><style><![CDATA[p { color: red; }]]></style></xsl:template></xsl:stylesheet>';
        const output = await new Xslt().xsltProcess(parser.xmlParse('<d/>'), parser.xmlParse(stylesheet));
        expect(output).toBe('<style>p { color: red; }</style>');
    });

    it('in a script of an HTML page', async () => {
        const parser = new XmlParser();
        const stylesheet = `<xsl:stylesheet version="1.0" xmlns:xsl="http://www.w3.org/1999/XSL/Transform">
            <xsl:output method="html"/>
            <xsl:template match="/"><script><![CDATA[if (1 < 2) {}]]></script></xsl:template>
        </xsl:stylesheet>`;
        // The options of the report in issue #95.
        const xslt = new Xslt({ cData: true, escape: false, selfClosingTags: false });
        const output = await xslt.xsltProcess(parser.xmlParse('<d/>'), parser.xmlParse(stylesheet));
        expect(output).toBe('<script>if (1 < 2) {}</script>');
    });
});
