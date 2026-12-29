import assert from 'assert';

import { Xslt } from '../../src/xslt';
import { XmlParser } from '../../src/dom';

describe('xsl:apply-template', () => {
    /**
     * Returning: '<div><h2>test1</h2><p> hello<span>replaced text</span></p></div>'
     * Expected is: '<div><h2>test1</h2><p>This is <span>replaced text</span> hello</p></div>'
     */
    it('XSLT apply-template inside text test (https://github.com/DesignLiquido/xslt-processor/issues/108)', async () => {
        const xmlString = `<root>
          <test name="test1">This is <repl>text</repl> hello</test>
        </root>`;

        const xsltString = `<?xml version="1.0"?>
          <xsl:stylesheet xmlns:xsl="http://www.w3.org/1999/XSL/Transform" xmlns:xs="http://www.w3.org/2001/XMLSchema" version="1.0">
            <xsl:template match="repl">
              <span>replaced <xsl:value-of select="." /></span>
            </xsl:template>
            <xsl:template match="/">
              <div>
                <h2><xsl:value-of select="//test/@name" /></h2>
                <p><xsl:apply-templates select="//test/node()" /></p>
              </div>
            </xsl:template>
          </xsl:stylesheet>`;

        const expectedOutString = `<div><h2>test1</h2><p>This is <span>replaced text</span> hello</p></div>`;

        const xsltClass = new Xslt();
        const xmlParser = new XmlParser();
        const xml = xmlParser.xmlParse(xmlString);
        const xslt = xmlParser.xmlParse(xsltString);

        const outXmlString = await xsltClass.xsltProcess(xml, xslt);

        assert.equal(outXmlString, expectedOutString);
        // assert.ok(outXmlString);
    });

    it('XSLT template with text on both sides', async () => {
        const xmlString = `<root>
            <test name="test1">This text lost</test>
        </root>`;

        const xsltString = `<?xml version="1.0"?>
        <xsl:stylesheet xmlns:xsl="http://www.w3.org/1999/XSL/Transform" version="1.0">
          <xsl:template match="/">
            <span>X<xsl:value-of select="//test/@name" />Y</span>
          </xsl:template>
        </xsl:stylesheet>`;

        const expectedOutString = `<span>Xtest1Y</span>`;

        const xsltClass = new Xslt();
        const xmlParser = new XmlParser();
        const xml = xmlParser.xmlParse(xmlString);
        const xslt = xmlParser.xmlParse(xsltString);

        const outXmlString = await xsltClass.xsltProcess(xml, xslt);

        assert.equal(outXmlString, expectedOutString);
    });

    it('https://github.com/DesignLiquido/xslt-processor/issues/110', async () => {
        const xmlString = `<?xml version="1.0"?>
        <?xml-stylesheet type="text/xsl" href="example.xsl"?>
            <Article>
            <Title>My Article</Title>
            <Authors>
                <Author>Mr. Foo</Author>
                <Author>Mr. Bar</Author>
            </Authors>
            <Body>This is my article text.</Body>
        </Article>`;

        const xsltString = `<?xml version="1.0"?>
        <xsl:stylesheet version="1.0" xmlns:xsl="http://www.w3.org/1999/XSL/Transform">

            <xsl:output method="text"/>

            <xsl:template match="/">
                Article - <xsl:value-of select="/Article/Title"/>
                Authors: <xsl:apply-templates select="/Article/Authors/Author"/>
            </xsl:template>

            <xsl:template match="Author">
                - <xsl:value-of select="." />
            </xsl:template>

        </xsl:stylesheet>`;

        // Note: whitespace from XSLT template indentation is preserved in text output mode
        // The space after "Authors:" comes from the XSLT template
        const expectedOutString = "\n                Article - My Article\n                Authors: \n                - Mr. Foo\n                - Mr. Bar";

        const xsltClass = new Xslt();
        const xmlParser = new XmlParser();
        const xml = xmlParser.xmlParse(xmlString);
        const xslt = xmlParser.xmlParse(xsltString);

        const outXmlString = await xsltClass.xsltProcess(xml, xslt);

        assert.equal(outXmlString, expectedOutString);
    });

    // Issue #202: select="/" and select="/*" in xsl:variable must produce equivalent output
    // when the variable is used as root of apply-templates path
    it('variable select="/*" with apply-templates produces HTML output (issue #202)', async () => {
        const xml = `<?xml version="1.0" encoding="UTF-8"?>
<obj>
  <entity>
    <description>Value</description>
    <value>4</value>
  </entity>
</obj>`;

        const xslt = `<?xml version="1.0" encoding="UTF-8"?>
<xsl:stylesheet version="1.0" xmlns:xsl="http://www.w3.org/1999/XSL/Transform">
  <xsl:variable name="ROOT" select="/*" />
  <xsl:template match="/">
    <html><body>
      <xsl:apply-templates select="$ROOT/entity" />
    </body></html>
  </xsl:template>
  <xsl:template match="entity">
    <div style="color: green">
      <span>Value </span>
      <span><xsl:value-of select="value" /></span>
    </div>
  </xsl:template>
</xsl:stylesheet>`;

        const xsltClass = new Xslt();
        const xmlParser = new XmlParser();
        const xmlDoc = xmlParser.xmlParse(xml);
        const xsltDoc = xmlParser.xmlParse(xslt);
        const html = await xsltClass.xsltProcess(xmlDoc, xsltDoc);
        assert.equal(html, '<html><body><div style="color: green"><span>Value </span><span>4</span></div></body></html>');
    });

    it('variable select="/" with apply-templates produces same HTML output as select="/*" (issue #202)', async () => {
        const xml = `<?xml version="1.0" encoding="UTF-8"?>
<obj>
  <entity>
    <description>Value</description>
    <value>4</value>
  </entity>
</obj>`;

        const xslt = `<?xml version="1.0" encoding="UTF-8"?>
<xsl:stylesheet version="1.0" xmlns:xsl="http://www.w3.org/1999/XSL/Transform">
  <xsl:variable name="ROOT" select="/" />
  <xsl:template match="/">
    <html><body>
      <xsl:apply-templates select="$ROOT/obj/entity" />
    </body></html>
  </xsl:template>
  <xsl:template match="entity">
    <div style="color: green">
      <span>Value </span>
      <span><xsl:value-of select="value" /></span>
    </div>
  </xsl:template>
</xsl:stylesheet>`;

        const xsltClass = new Xslt();
        const xmlParser = new XmlParser();
        const xmlDoc = xmlParser.xmlParse(xml);
        const xsltDoc = xmlParser.xmlParse(xslt);
        const html = await xsltClass.xsltProcess(xmlDoc, xsltDoc);
        assert.equal(html, '<html><body><div style="color: green"><span>Value </span><span>4</span></div></body></html>');
    });

    // Reporter uses same $ROOT path for both cases — the real difference:
    // select="/*" → $ROOT is root element <obj>, so $ROOT/entity works
    // select="/"  → $ROOT is document node, so $ROOT/entity finds nothing (needs $ROOT/obj/entity)
    // This test verifies the reporter's exact scenario with select="/" and the WRONG path,
    // confirming it IS a user-error (XPath semantics), not a processor bug.
    it('variable select="/" with apply-templates using wrong path produces empty body (issue #202 - expected behavior)', async () => {
        const xml = `<?xml version="1.0" encoding="UTF-8"?>
<obj>
  <entity>
    <description>Value</description>
    <value>4</value>
  </entity>
</obj>`;

        const xslt = `<?xml version="1.0" encoding="UTF-8"?>
<xsl:stylesheet version="1.0" xmlns:xsl="http://www.w3.org/1999/XSL/Transform">
  <xsl:variable name="ROOT" select="/" />
  <xsl:template match="/">
    <html><body>
      <xsl:apply-templates select="$ROOT/entity" />
    </body></html>
  </xsl:template>
  <xsl:template match="entity">
    <div style="color: green">
      <span>Value </span>
      <span><xsl:value-of select="value" /></span>
    </div>
  </xsl:template>
</xsl:stylesheet>`;

        const xsltClass = new Xslt();
        const xmlParser = new XmlParser();
        const xmlDoc = xmlParser.xmlParse(xml);
        const xsltDoc = xmlParser.xmlParse(xslt);
        const html = await xsltClass.xsltProcess(xmlDoc, xsltDoc);
        // $ROOT/entity from document node finds nothing — empty body is correct XPath behavior
        assert.equal(html, '<html><body></body></html>');
    });
    describe('with xsl:sort', () => {
        const run = async (body: string, xmlText = '<r><i n="2">b</i><i n="3">a</i><i n="1">c</i></r>') => {
            const xmlParser = new XmlParser();
            const xml = xmlParser.xmlParse(xmlText);
            const stylesheet = xmlParser.xmlParse(`<?xml version="1.0" encoding="UTF-8"?>
<xsl:stylesheet version="1.0" xmlns:xsl="http://www.w3.org/1999/XSL/Transform">
  <xsl:output method="text"/>
  <xsl:template match="/">${body}</xsl:template>
  <xsl:template match="i"><xsl:value-of select="."/></xsl:template>
</xsl:stylesheet>`);
            return new Xslt().xsltProcess(xml, stylesheet);
        };

        it('orders selected nodes by text value', async () => {
            assert.equal(await run('<xsl:apply-templates select="r/i"><xsl:sort select="."/></xsl:apply-templates>'), 'abc');
        });

        it('orders selected nodes numerically and descending', async () => {
            assert.equal(
                await run(
                    '<xsl:apply-templates select="r/i"><xsl:sort select="@n" data-type="number" order="descending"/></xsl:apply-templates>',
                    '<r><i n="1">b</i><i n="2">a</i><i n="10">c</i></r>'
                ),
                'cab'
            );
        });

        it('keeps document order without xsl:sort', async () => {
            assert.equal(await run('<xsl:apply-templates select="r/i"/>'), 'bac');
        });
    });

    describe('position() and last() in the applied template', () => {
        const transform = async (xmlString: string, stylesheetBody: string) => {
            const xsltString = `<xsl:stylesheet xmlns:xsl="http://www.w3.org/1999/XSL/Transform" version="1.0">
              <xsl:output method="text"/>
              ${stylesheetBody}
            </xsl:stylesheet>`;

            const xmlParser = new XmlParser();
            return new Xslt({ outputMethod: 'text' }).xsltProcess(
                xmlParser.xmlParse(xmlString),
                xmlParser.xmlParse(xsltString)
            );
        };

        const xmlString = `<list type="letters">
          <item>b</item>
          <item>c</item>
          <item>a</item>
        </list>`;

        const itemTemplate = `<xsl:template match="item">
          <xsl:value-of select="concat(position(), '/', last(), '=', .)"/>
          <xsl:if test="position() != last()">, </xsl:if>
        </xsl:template>`;

        it('refer to the selected nodes', async () => {
            const output = await transform(
                xmlString,
                `<xsl:template match="/"><xsl:apply-templates select="list/item"/></xsl:template>${itemTemplate}`
            );

            assert.equal(output, '1/3=b, 2/3=c, 3/3=a');
        });

        it('follow the order of xsl:sort', async () => {
            const output = await transform(
                xmlString,
                `<xsl:template match="/">
                  <xsl:apply-templates select="list/item"><xsl:sort select="."/></xsl:apply-templates>
                </xsl:template>${itemTemplate}`
            );

            assert.equal(output, '1/3=a, 2/3=b, 3/3=c');
        });

        it('count the child nodes when there is no select attribute', async () => {
            const body = `<xsl:template match="/list"><xsl:apply-templates/></xsl:template>${itemTemplate}`;

            // The four whitespace-only text nodes are children too, and the built-in
            // template copies them, unless they are stripped.
            assert.equal(
                await transform(xmlString, body),
                '\n          2/7=b, \n          4/7=c, \n          6/7=a, \n        '
            );
            assert.equal(
                await transform(xmlString, `<xsl:strip-space elements="list"/>${body}`),
                '1/3=b, 2/3=c, 3/3=a'
            );
        });

        it('count the child nodes when the built-in template processes the parent', async () => {
            const output = await transform(
                `<root><list type="letters"><item>b</item><item>c</item></list></root>`,
                `<xsl:template match="/"><xsl:apply-templates/></xsl:template>${itemTemplate}`
            );

            assert.equal(output, '1/2=b, 2/2=c');
        });

        it('are available in templates for text nodes and in called templates', async () => {
            const output = await transform(
                xmlString,
                `<xsl:template match="/"><xsl:apply-templates select="list/item/text()"/></xsl:template>
                <xsl:template match="text()">
                  <xsl:call-template name="separator"/><xsl:value-of select="."/>
                </xsl:template>
                <xsl:template name="separator"><xsl:if test="position() &gt; 1">-</xsl:if></xsl:template>`
            );

            assert.equal(output, 'b-c-a');
        });

        it('include whitespace-only text nodes that are not stripped', async () => {
            const body = `<xsl:template match="/list"><xsl:apply-templates/></xsl:template>
                <xsl:template match="item"><xsl:value-of select="."/></xsl:template>
                <xsl:template match="text()[not(normalize-space())]">[<xsl:value-of select="position()"/>]</xsl:template>`;

            // A text() template runs for each whitespace-only child, as the built-in template does.
            assert.equal(await transform(xmlString, body), '[1]b[3]c[5]a[7]');
            assert.equal(await transform(xmlString, `<xsl:strip-space elements="list"/>${body}`), 'bca');
        });
    });
});

describe('built-in template rules', () => {
    const run = (content: string, declarations = '') => {
        const xmlParser = new XmlParser();
        return new Xslt({ documentLoader: () => xmlParser.xmlParse('<d>D<b>B</b></d>') }).xsltProcess(
            xmlParser.xmlParse('<r a="1" b="2">t</r>'),
            xmlParser.xmlParse(
                '<xsl:stylesheet version="1.0" xmlns:xsl="http://www.w3.org/1999/XSL/Transform"><xsl:output method="text"/>' +
                `${declarations}<xsl:template match="/">${content}</xsl:template></xsl:stylesheet>`
            )
        );
    };

    it('write the value of attributes', async () => {
        assert.equal(await run('<xsl:apply-templates select="/r/@a"/>'), '1');
        assert.equal(await run('<xsl:apply-templates select="/r/@*"/>', '<xsl:template match="@b">x</xsl:template>'), '1x');
    });

    it('do not process attributes unless they are selected', async () => {
        assert.equal(await run('<xsl:apply-templates/>'), 't');
    });

    it('process the children of a document', async () => {
        const content = '<xsl:apply-templates select="document(\'d.xml\')" mode="m"/>';
        assert.equal(await run(content), 'DB');
        assert.equal(await run(content, '<xsl:template match="b" mode="m">x</xsl:template>'), 'Dx');
    });

    describe('with on-no-match', () => {
        const source = '<r xmlns:q="urn:q" a="1"><b c="2">t<e/></b><!--x--></r>';
        const transform = (declarations: string) => {
            const xmlParser = new XmlParser();
            return new Xslt().xsltProcess(
                xmlParser.xmlParse(source),
                xmlParser.xmlParse(
                    '<xsl:stylesheet version="3.0" xmlns:xsl="http://www.w3.org/1999/XSL/Transform">' +
                        `${declarations}</xsl:stylesheet>`
                )
            );
        };
        const attribute = '<xsl:template match="@c"><xsl:attribute name="d">3</xsl:attribute></xsl:template>';
        const element = '<xsl:template match="e"><f/></xsl:template>';

        it.each([
            ['shallow-copy', '<r xmlns:q="urn:q" a="1"><b d="3">t<f/></b><!--x--></r>'],
            ['deep-copy', source],
            ['shallow-skip', '<o d="3"><f/></o>'],
            ['deep-skip', '<o/>'],
            ['text-only-copy', '<o>t<f/></o>']
        ])('uses %s', async (onNoMatch, expected) => {
            const root = onNoMatch.endsWith('-copy') && onNoMatch !== 'text-only-copy'
                ? ''
                : '<xsl:template match="/"><o><xsl:apply-templates/></o></xsl:template>';
            const declarations = `<xsl:mode on-no-match="${onNoMatch}"/>${root}${attribute}${element}`;
            assert.equal(await transform(declarations), expected);
        });

        it('works in stylesheets without templates', async () => {
            assert.equal(await transform('<xsl:mode on-no-match="shallow-copy"/>'), source);
        });

        it('fails if there is no template', async () => {
            await assert.rejects(transform(`<xsl:mode on-no-match="fail"/>${element}`), /XTDE0555/);
        });

        it('only applies to the declared mode', async () => {
            const template = (mode: string) =>
                `<xsl:template match="/"><o><xsl:apply-templates select="r/b" ${mode}/></o></xsl:template>`;
            const mode = '<xsl:mode name="m" on-no-match="shallow-copy"/>';
            assert.equal(await transform(mode + template('mode="m"')), '<o><b c="2">t<e/></b></o>');
            assert.equal(await transform(mode + template('')), '<o>t</o>');
        });

        it('rejects invalid and conflicting values', async () => {
            await assert.rejects(transform('<xsl:mode on-no-match="copy"/>'), /XTSE0020/);
            await assert.rejects(
                transform('<xsl:mode on-no-match="deep-copy"/><xsl:mode on-no-match="fail"/>'),
                /XTSE0545/
            );
        });
    });
});
