import assert from 'assert';

import { XmlParser } from "../../src/dom";
import { Xslt } from "../../src/xslt";

describe('xsl:with-param and apply-templates', () => {
    it('passes parameters from xsl:with-param to templates (issue 120)', async () => {
        const xmlString = `<?xml version="1.0" encoding="UTF-8"?>
<catalog status="WIP"> 
  <book>
    <title>Learning XML</title>
    <author>John Doe</author>
  </book>
  <book>
    <title>Mastering XSLT</title>
    <author>Jane Smith</author>
  </book>
</catalog>`;

        const xsltString = `<?xml version="1.0" encoding="UTF-8"?>
<xsl:stylesheet version="1.0" 
    xmlns:xsl="http://www.w3.org/1999/XSL/Transform">

  <xsl:template match="/">
    <html>
      <head>
        <title>Book Catalog</title>
      </head>
      <body>
        <h1>Book Catalog</h1>
        <xsl:apply-templates/>
      </body>
    </html>
  </xsl:template>

  <xsl:template match="catalog">
     <ul>
        <xsl:apply-templates select="book">
          <xsl:with-param name="prefix" select="@status"/>
         </xsl:apply-templates>
      </ul>
  </xsl:template>

  <xsl:template match="book">
    <xsl:param name="prefix" />
    <li>
      <strong>
        <xsl:value-of select="$prefix"/> - <xsl:value-of select="title"/>
      </strong>
      <br/>
      <span>by <xsl:value-of select="author"/></span>
    </li>
  </xsl:template>

</xsl:stylesheet>`;

        const xsltClass = new Xslt();
        const xmlParser = new XmlParser();
        const xml = xmlParser.xmlParse(xmlString);
        const xslt = xmlParser.xmlParse(xsltString);

        const outXmlString = await xsltClass.xsltProcess(xml, xslt);

        // The bug reported that the passed parameter was empty. Verify the
        // transformed output contains the expected prefix values.
        assert.ok(outXmlString.indexOf('WIP - Learning XML') !== -1, 'Expected prefix in first item');
        assert.ok(outXmlString.indexOf('WIP - Mastering XSLT') !== -1, 'Expected prefix in second item');
    });

    it('evaluates xsl:param defaults per invocation (issue 176)', async () => {
        const xmlString = `<?xml version="1.0" encoding="UTF-8"?>
<div>
  <button width="100%"/>
  <button width="80"/>
</div>`;

        const xsltString = `<?xml version="1.0" encoding="UTF-8"?>
<xsl:stylesheet xmlns:xsl="http://www.w3.org/1999/XSL/Transform" version="1.0">
  <xsl:template match="div">
    <div><xsl:apply-templates/></div>
  </xsl:template>

  <xsl:template match="button">
    <button>
      <xsl:attribute name="style">width:<xsl:call-template name="widthUnit"/>;</xsl:attribute>
      <xsl:text>OK</xsl:text>
    </button>
  </xsl:template>

  <xsl:template name="widthUnit">
    <xsl:param name="width" select="@width"/>
    <xsl:choose>
      <xsl:when test="contains($width, '%') or contains($width, 'px')"><xsl:value-of select="$width"/></xsl:when>
      <xsl:otherwise><xsl:value-of select="$width"/>px</xsl:otherwise>
    </xsl:choose>
  </xsl:template>
</xsl:stylesheet>`;

        // The whitespace between the buttons in the source is copied by the built-in text template.
        const expectedOutString = `<div>
  <button style="width:100%;">OK</button>
  <button style="width:80px;">OK</button>
</div>`;

        const xsltClass = new Xslt();
        const xmlParser = new XmlParser();
        const xml = xmlParser.xmlParse(xmlString);
        const xslt = xmlParser.xmlParse(xsltString);

        const outXmlString = await xsltClass.xsltProcess(xml, xslt);

        assert.equal(outXmlString, expectedOutString);
    });

    it('supports nested call-template param shadowing', async () => {
        const xmlString = `<?xml version="1.0" encoding="UTF-8"?>
<root><item value="A"/></root>`;

        const xsltString = `<?xml version="1.0" encoding="UTF-8"?>
<xsl:stylesheet xmlns:xsl="http://www.w3.org/1999/XSL/Transform" version="1.0">
  <xsl:template match="/">
    <xsl:call-template name="outer">
      <xsl:with-param name="val" select="'outer'"/>
    </xsl:call-template>
  </xsl:template>

  <xsl:template name="outer">
    <xsl:param name="val"/>
    <xsl:call-template name="inner">
      <xsl:with-param name="val" select="'inner'"/>
    </xsl:call-template>
    <xsl:text>|</xsl:text>
    <xsl:value-of select="$val"/>
  </xsl:template>

  <xsl:template name="inner">
    <xsl:param name="val"/>
    <xsl:value-of select="$val"/>
  </xsl:template>
</xsl:stylesheet>`;

        const expectedOutString = `inner|outer`;

        const xsltClass = new Xslt();
        const xmlParser = new XmlParser();
        const xml = xmlParser.xmlParse(xmlString);
        const xslt = xmlParser.xmlParse(xsltString);

        const outXmlString = await xsltClass.xsltProcess(xml, xslt);

        assert.equal(outXmlString, expectedOutString);
    });

    it('treats empty string param as false (issue 177)', async () => {
        const xmlString = `<?xml version="1.0" encoding="UTF-8"?>
<panel/>`;

        const xsltString = `<?xml version="1.0" encoding="UTF-8"?>
<xsl:stylesheet xmlns:xsl="http://www.w3.org/1999/XSL/Transform" version="1.0">
  <xsl:template match="panel">
    <out>
      <xsl:call-template name="one"/>
    </out>
  </xsl:template>

  <xsl:template match="/">
    <xsl:apply-templates select="panel"/>
  </xsl:template>

  <xsl:template name="one">
    <xsl:param name="width"><xsl:value-of select="@width"/></xsl:param>
    <xsl:call-template name="two">
      <xsl:with-param name="width" select="$width"/>
    </xsl:call-template>
  </xsl:template>

  <xsl:template name="two">
    <xsl:param name="defaultWidth" select="'100%'"/>
    <xsl:param name="width" select="@width"/>
    <xsl:choose>
      <xsl:when test="number($width) &gt;= 0"><xsl:value-of select="$width"/>px</xsl:when>
      <xsl:otherwise><xsl:value-of select="$defaultWidth"/></xsl:otherwise>
    </xsl:choose>
  </xsl:template>
</xsl:stylesheet>`;

        const xsltClass = new Xslt();
        const xmlParser = new XmlParser();
        const xml = xmlParser.xmlParse(xmlString);
        const xslt = xmlParser.xmlParse(xsltString);

        const outXmlString = await xsltClass.xsltProcess(xml, xslt);

        assert.equal(outXmlString, '<out>100%</out>');
    });
});

describe('scope of variables and parameters', () => {
    const transform = async (content: string, version = '1.0', options = {}) => {
        const xmlParser = new XmlParser();
        const stylesheet = xmlParser.xmlParse(
            `<xsl:stylesheet version="${version}" xmlns:xsl="http://www.w3.org/1999/XSL/Transform" xmlns:f="urn:f">
                <xsl:output method="text"/>${content}
            </xsl:stylesheet>`
        );
        const xml = xmlParser.xmlParse('<r><i>1</i><i>2</i><i>3</i></r>');
        return new Xslt(options).xsltProcess(xml, stylesheet);
    };
    /** A named template that writes its parameter `q`, `D` by default. */
    const writeQ = '<xsl:template name="q"><xsl:param name="q" select="\'D\'"/><xsl:value-of select="$q"/></xsl:template>';
    const callQ = '<xsl:call-template name="q"/>';

    it('does not pass a parameter on to templates called further down', async () => {
        expect(await transform(`${writeQ}
            <xsl:template match="/"><xsl:call-template name="a"><xsl:with-param name="q" select="'A'"/></xsl:call-template></xsl:template>
            <xsl:template name="a"><xsl:param name="q"/><xsl:value-of select="$q"/>${callQ}</xsl:template>`)).toBe('AD');
    });

    it('does not replace a default value with a variable of the caller', async () => {
        expect(await transform(
            `${writeQ}<xsl:template match="/"><xsl:variable name="q" select="'A'"/>${callQ}</xsl:template>`
        )).toBe('D');
    });

    it('uses the global variable, not the one of the caller that hides it', async () => {
        expect(await transform(`<xsl:variable name="g" select="'G'"/>
            <xsl:template match="/"><xsl:variable name="g" select="'A'"/><xsl:value-of select="$g"/><xsl:call-template name="a"/></xsl:template>
            <xsl:template name="a"><xsl:value-of select="$g"/></xsl:template>`)).toBe('AG');
    });

    it('rejects a variable of the caller', async () => {
        await expect(transform(`
            <xsl:template match="/"><xsl:variable name="v" select="1"/><xsl:call-template name="a"/></xsl:template>
            <xsl:template name="a"><xsl:value-of select="$v"/></xsl:template>`)).rejects.toThrow('$v');
    });

    it('computes all the values before passing them', async () => {
        expect(await transform(`
            <xsl:template match="/"><xsl:call-template name="a"/></xsl:template>
            <xsl:template name="a">
                <xsl:param name="x" select="1"/><xsl:param name="y" select="2"/>
                <xsl:value-of select="concat($x, $y, ' ')"/>
                <xsl:if test="$x = 1"><xsl:call-template name="a">
                    <xsl:with-param name="x" select="$y"/><xsl:with-param name="y" select="$x"/>
                </xsl:call-template></xsl:if>
            </xsl:template>`)).toBe('12 21 ');
    });

    it('lets the sort keys of xsl:apply-templates use variables', async () => {
        expect(await transform(`<xsl:template match="/">
                <xsl:variable name="sign" select="-1"/>
                <xsl:apply-templates select="//i"><xsl:sort select=". * $sign" data-type="number"/></xsl:apply-templates>
            </xsl:template>`)).toBe('321');
    });

    it('does not let functions see the variables of the caller', async () => {
        expect(await transform(`<xsl:variable name="g" select="'G'"/>
            <xsl:function name="f:a"><xsl:param name="x"/><xsl:sequence select="concat($g, $x)"/></xsl:function>
            <xsl:template match="/"><xsl:variable name="g" select="'A'"/><xsl:value-of select="f:a('x')"/></xsl:template>`, '2.0'
        )).toBe('Gx');
    });

    it.each([
        ['1.0', 'DDD'],
        ['2.0', 'PPP']
    ])('passes parameters through the built-in templates or not: version %s', async (version, expected) => {
        expect(await transform(`
            <xsl:template match="/"><xsl:apply-templates select="r"><xsl:with-param name="q" select="'P'"/></xsl:apply-templates></xsl:template>
            <xsl:template match="i"><xsl:param name="q" select="'D'"/><xsl:value-of select="$q"/></xsl:template>`, version
        )).toBe(expected);
    });

    it('gives the parameters option to the first template only', async () => {
        expect(await transform(
            `${writeQ}<xsl:template match="/"><xsl:param name="q" select="'A'"/><xsl:value-of select="$q"/>${callQ}</xsl:template>`,
            '1.0',
            { parameters: [{ name: 'q', value: 'O' }] }
        )).toBe('OD');
    });

    describe('tunnel parameters', () => {
        const parameter = '<xsl:param name="q" select="\'D\'" tunnel="yes"/><xsl:value-of select="$q"/>';

        it('go through templates that do not declare them', async () => {
            expect(await transform(`
                <xsl:template match="/"><xsl:apply-templates select="r"><xsl:with-param name="q" select="'T'" tunnel="yes"/></xsl:apply-templates></xsl:template>
                <xsl:template match="i"><xsl:call-template name="a"/></xsl:template>
                <xsl:template name="a"><xsl:param name="q" select="'-'"/><xsl:value-of select="$q"/><xsl:call-template name="b"/></xsl:template>
                <xsl:template name="b">${parameter}</xsl:template>`, '2.0')).toBe('-T-T-T');
        });

        it('are different from other parameters with the same name', async () => {
            expect(await transform(`
                <xsl:template match="/"><xsl:call-template name="a"><xsl:with-param name="q" select="'P'"/></xsl:call-template></xsl:template>
                <xsl:template name="a">${parameter}</xsl:template>`, '2.0')).toBe('D');
        });
    });
});

describe('xsl:param with required="yes"', () => {
    const transform = async (body: string, topLevel: string, version = '2.0', parameters: any[] = []) => {
        const xmlParser = new XmlParser();
        return new Xslt({ parameters }).xsltProcess(
            xmlParser.xmlParse('<r/>'),
            xmlParser.xmlParse(
                `<xsl:stylesheet version="${version}" xmlns:xsl="http://www.w3.org/1999/XSL/Transform">
                ${topLevel}<xsl:template match="/"><o>${body}</o></xsl:template></xsl:stylesheet>`
            )
        );
    };
    const named = (parameter: string) =>
        `<xsl:template name="n">${parameter}[<xsl:value-of select="$q"/>]</xsl:template>`;
    const required = named('<xsl:param name="q" required="yes"/>');
    const call = '<xsl:call-template name="n"/>';

    it('rejects a template call without the parameter', async () => {
        await assert.rejects(transform(call, required), /XTDE0700.*"q"/);
        await assert.rejects(transform(call, required, '2.0', [{ name: 'q', value: 'x' }]), /XTDE0700/);
    });

    it('accepts an empty value', async () => {
        const body = `<xsl:call-template name="n"><xsl:with-param name="q" select="''"/></xsl:call-template>`;
        assert.equal(await transform(body, required), '<o>[]</o>');
    });

    it('rejects the transformation without a global parameter', async () => {
        const global = '<xsl:param name="g" required="yes"/>';
        const body = '<xsl:value-of select="$g"/>';
        await assert.rejects(transform(body, global), /XTDE0050.*"g"/);
        assert.equal(await transform(body, global, '2.0', [{ name: 'g', value: 'x' }]), '<o>x</o>');
    });

    it('rejects a default value', async () => {
        await assert.rejects(
            transform(call, named('<xsl:param name="q" required="yes" select="1"/>')),
            /XTSE0010.*select/
        );
        await assert.rejects(
            transform(call, named('<xsl:param name="q" required="yes">1</xsl:param>')),
            /XTSE0010.*content/
        );
    });

    it('is ignored in XSLT 1.0', async () => {
        assert.equal(await transform(call, required, '1.0'), '<o>[]</o>');
    });
});
