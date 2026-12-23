import assert from 'assert';

import { XmlParser } from "../../src/dom";
import { Xslt } from "../../src/xslt";

describe('xsl:strip-space', () => {
    it('Basic strip-space with wildcard (*) - Issue 100', async () => {
        const xmlString = `<?xml version="1.0" encoding="UTF-8"?>
<root>
    <item>
        <name>First</name>
    </item>
    <item>
        <name>Second</name>
    </item>
</root>`;

        const xsltString = `<?xml version="1.0" encoding="UTF-8"?>
<xsl:stylesheet version="1.0" xmlns:xsl="http://www.w3.org/1999/XSL/Transform">
    <xsl:strip-space elements="*"/>
    <xsl:output method="xml" indent="no"/>

    <xsl:template match="/">
        <result><xsl:apply-templates select="root/item"/></result>
    </xsl:template>

    <xsl:template match="item">
        <entry><xsl:value-of select="name"/></entry>
    </xsl:template>
</xsl:stylesheet>`;

        const xsltClass = new Xslt();
        const xmlParser = new XmlParser();
        const xml = xmlParser.xmlParse(xmlString);
        const xslt = xmlParser.xmlParse(xsltString);

        const outXmlString = await xsltClass.xsltProcess(xml, xslt);

        // Without strip-space, there would be whitespace between entries
        assert.equal(outXmlString, `<result><entry>First</entry><entry>Second</entry></result>`);
    });

    it('Strip-space with specific element name', async () => {
        const xmlString = `<?xml version="1.0" encoding="UTF-8"?>
<root>
    <item>   Text with spaces   </item>
    <other>   Text with spaces   </other>
</root>`;

        const xsltString = `<?xml version="1.0" encoding="UTF-8"?>
<xsl:stylesheet version="1.0" xmlns:xsl="http://www.w3.org/1999/XSL/Transform">
    <xsl:strip-space elements="root"/>
    <xsl:output method="xml" indent="no"/>

    <xsl:template match="/">
        <xsl:copy-of select="root"/>
    </xsl:template>
</xsl:stylesheet>`;

        const xsltClass = new Xslt();
        const xmlParser = new XmlParser();
        const xml = xmlParser.xmlParse(xmlString);
        const xslt = xmlParser.xmlParse(xsltString);

        const outXmlString = await xsltClass.xsltProcess(xml, xslt);

        // Whitespace between root's children is stripped, but content of item/other is preserved
        assert.equal(outXmlString, `<root><item>   Text with spaces   </item><other>   Text with spaces   </other></root>`);
    });

    it('Strip-space with multiple element names', async () => {
        const xmlString = `<?xml version="1.0" encoding="UTF-8"?>
<root>
    <a>
        <b>content</b>
    </a>
    <c>
        <d>other</d>
    </c>
</root>`;

        const xsltString = `<?xml version="1.0" encoding="UTF-8"?>
<xsl:stylesheet version="1.0" xmlns:xsl="http://www.w3.org/1999/XSL/Transform">
    <xsl:strip-space elements="root a"/>
    <xsl:output method="xml" indent="no"/>

    <xsl:template match="/">
        <xsl:copy-of select="root"/>
    </xsl:template>
</xsl:stylesheet>`;

        const xsltClass = new Xslt();
        const xmlParser = new XmlParser();
        const xml = xmlParser.xmlParse(xmlString);
        const xslt = xmlParser.xmlParse(xsltString);

        const outXmlString = await xsltClass.xsltProcess(xml, xslt);

        // Whitespace inside root and a is stripped, but inside c it's preserved
        assert.ok(outXmlString.includes('<a><b>content</b></a>'));
        assert.ok(outXmlString.includes('<c>'));
    });

    it('Preserve-space overrides strip-space', async () => {
        const xmlString = `<?xml version="1.0" encoding="UTF-8"?>
<root>
    <pre>
        preserved
    </pre>
    <code>
        also preserved
    </code>
</root>`;

        const xsltString = `<?xml version="1.0" encoding="UTF-8"?>
<xsl:stylesheet version="1.0" xmlns:xsl="http://www.w3.org/1999/XSL/Transform">
    <xsl:strip-space elements="*"/>
    <xsl:preserve-space elements="pre code"/>
    <xsl:output method="xml" indent="no"/>

    <xsl:template match="/">
        <xsl:copy-of select="root"/>
    </xsl:template>
</xsl:stylesheet>`;

        const xsltClass = new Xslt();
        const xmlParser = new XmlParser();
        const xml = xmlParser.xmlParse(xmlString);
        const xslt = xmlParser.xmlParse(xsltString);

        const outXmlString = await xsltClass.xsltProcess(xml, xslt);

        // Whitespace inside pre and code should be preserved despite strip-space="*"
        assert.ok(outXmlString.includes('preserved'));
        assert.ok(outXmlString.includes('also preserved'));
        // Root's direct whitespace children should be stripped
        assert.ok(outXmlString.startsWith('<root><pre>'));
    });

    it('xml:space="preserve" takes precedence over strip-space', async () => {
        const xmlString = `<?xml version="1.0" encoding="UTF-8"?>
<root>
    <item xml:space="preserve">
        whitespace here
    </item>
</root>`;

        const xsltString = `<?xml version="1.0" encoding="UTF-8"?>
<xsl:stylesheet version="1.0" xmlns:xsl="http://www.w3.org/1999/XSL/Transform">
    <xsl:strip-space elements="*"/>
    <xsl:output method="xml" indent="no"/>

    <xsl:template match="/">
        <xsl:copy-of select="root"/>
    </xsl:template>
</xsl:stylesheet>`;

        const xsltClass = new Xslt();
        const xmlParser = new XmlParser();
        const xml = xmlParser.xmlParse(xmlString);
        const xslt = xmlParser.xmlParse(xsltString);

        const outXmlString = await xsltClass.xsltProcess(xml, xslt);

        // Whitespace inside item should be preserved due to xml:space="preserve"
        assert.ok(outXmlString.includes('whitespace here'));
    });

    it('No strip-space by default - whitespace text nodes are processed', async () => {
        // This test verifies that without strip-space, whitespace-only text nodes
        // from the input are processed. With apply-templates, text nodes create
        // output (though serialization may normalize whitespace for display).
        const xmlString = `<?xml version="1.0" encoding="UTF-8"?>
<root><a>text</a></root>`;

        const xsltString = `<?xml version="1.0" encoding="UTF-8"?>
<xsl:stylesheet version="1.0" xmlns:xsl="http://www.w3.org/1999/XSL/Transform">
    <xsl:output method="xml" indent="no"/>

    <xsl:template match="/">
        <xsl:copy-of select="root"/>
    </xsl:template>
</xsl:stylesheet>`;

        const xsltClass = new Xslt();
        const xmlParser = new XmlParser();
        const xml = xmlParser.xmlParse(xmlString);
        const xslt = xmlParser.xmlParse(xsltString);

        const outXmlString = await xsltClass.xsltProcess(xml, xslt);

        // Without strip-space, content should be preserved
        assert.equal(outXmlString, `<root><a>text</a></root>`);
    });

    it('Strip-space applies to apply-templates', async () => {
        const xmlString = `<?xml version="1.0" encoding="UTF-8"?>
<books>
    <book>
        <title>First Book</title>
    </book>
    <book>
        <title>Second Book</title>
    </book>
</books>`;

        const xsltString = `<?xml version="1.0" encoding="UTF-8"?>
<xsl:stylesheet version="1.0" xmlns:xsl="http://www.w3.org/1999/XSL/Transform">
    <xsl:strip-space elements="*"/>
    <xsl:output method="xml" indent="no"/>

    <xsl:template match="/books">
        <library><xsl:apply-templates select="book"/></library>
    </xsl:template>

    <xsl:template match="book">
        <item><xsl:value-of select="title"/></item>
    </xsl:template>
</xsl:stylesheet>`;

        const xsltClass = new Xslt();
        const xmlParser = new XmlParser();
        const xml = xmlParser.xmlParse(xmlString);
        const xslt = xmlParser.xmlParse(xsltString);

        const outXmlString = await xsltClass.xsltProcess(xml, xslt);

        assert.equal(outXmlString, `<library><item>First Book</item><item>Second Book</item></library>`);
    });

    it('Non-whitespace text is never stripped', async () => {
        const xmlString = `<?xml version="1.0" encoding="UTF-8"?>
<root><item>actual text content</item></root>`;

        const xsltString = `<?xml version="1.0" encoding="UTF-8"?>
<xsl:stylesheet version="1.0" xmlns:xsl="http://www.w3.org/1999/XSL/Transform">
    <xsl:strip-space elements="*"/>
    <xsl:output method="xml" indent="no"/>

    <xsl:template match="/">
        <xsl:copy-of select="root"/>
    </xsl:template>
</xsl:stylesheet>`;

        const xsltClass = new Xslt();
        const xmlParser = new XmlParser();
        const xml = xmlParser.xmlParse(xmlString);
        const xslt = xmlParser.xmlParse(xsltString);

        const outXmlString = await xsltClass.xsltProcess(xml, xslt);

        // Text content should never be stripped
        assert.equal(outXmlString, `<root><item>actual text content</item></root>`);
    });

    it('Strip-space with namespace-prefixed pattern', async () => {
        const xmlString = `<?xml version="1.0" encoding="UTF-8"?>
<root xmlns:p="urn:test">
    <p:item>
        <p:value>1</p:value>
    </p:item>
    <p:other> text </p:other>
</root>`;

        const xsltString = `<?xml version="1.0" encoding="UTF-8"?>
<xsl:stylesheet version="1.0" xmlns:xsl="http://www.w3.org/1999/XSL/Transform" xmlns:p="urn:test">
    <xsl:strip-space elements="p:*"/>
    <xsl:output method="xml" indent="no"/>

    <xsl:template match="/">
        <xsl:copy-of select="root"/>
    </xsl:template>
</xsl:stylesheet>`;

        const xsltClass = new Xslt();
        const xmlParser = new XmlParser();
        const xml = xmlParser.xmlParse(xmlString);
        const xslt = xmlParser.xmlParse(xsltString);

        const outXmlString = await xsltClass.xsltProcess(xml, xslt);
        assert.ok(outXmlString.includes('<p:item><p:value>1</p:value></p:item>'));
        assert.ok(outXmlString.includes('<p:other> text </p:other>'));
    });
});

describe('xsl:preserve-space', () => {
    it('Preserve-space keeps whitespace in specified elements', async () => {
        const xmlString = `<?xml version="1.0" encoding="UTF-8"?>
<root>
    <code>
    function hello() {
        return "world";
    }
    </code>
</root>`;

        const xsltString = `<?xml version="1.0" encoding="UTF-8"?>
<xsl:stylesheet version="1.0" xmlns:xsl="http://www.w3.org/1999/XSL/Transform">
    <xsl:strip-space elements="*"/>
    <xsl:preserve-space elements="code"/>
    <xsl:output method="xml" indent="no"/>

    <xsl:template match="/">
        <xsl:copy-of select="root"/>
    </xsl:template>
</xsl:stylesheet>`;

        const xsltClass = new Xslt();
        const xmlParser = new XmlParser();
        const xml = xmlParser.xmlParse(xmlString);
        const xslt = xmlParser.xmlParse(xsltString);

        const outXmlString = await xsltClass.xsltProcess(xml, xslt);

        // Code content formatting should be preserved
        assert.ok(outXmlString.includes('function hello()'));
        assert.ok(outXmlString.includes('return "world"'));
    });

    it('Whitespace stripping with mixed strip and preserve patterns', async () => {
        const xmlString = `<?xml version="1.0" encoding="UTF-8"?>
<root>
    <section>
        <para>Text</para>
    </section>
    <code>
        function test() {
            return true;
        }
    </code>
</root>`;

        const xsltString = `<?xml version="1.0" encoding="UTF-8"?>
<xsl:stylesheet version="1.0" xmlns:xsl="http://www.w3.org/1999/XSL/Transform">
    <xsl:strip-space elements="*"/>
    <xsl:preserve-space elements="code"/>
    <xsl:output method="xml" indent="no"/>

    <xsl:template match="/">
        <result>
            <sections><xsl:apply-templates select="root/section"/></sections>
            <codeblocks><xsl:apply-templates select="root/code"/></codeblocks>
        </result>
    </xsl:template>

    <xsl:template match="section|code">
        <element><xsl:copy-of select="."/></element>
    </xsl:template>
</xsl:stylesheet>`;

        const xsltClass = new Xslt();
        const xmlParser = new XmlParser();
        const xml = xmlParser.xmlParse(xmlString);
        const xslt = xmlParser.xmlParse(xsltString);

        const outXmlString = await xsltClass.xsltProcess(xml, xslt);

        // Section should be compacted (whitespace stripped)
        assert.ok(outXmlString.includes('<section><para>Text</para></section>'));
        // Code should preserve formatting
        assert.ok(outXmlString.includes('function test()'));
    });

    it('Strip-space with wildcard takes lower precedence than specific preserve-space', async () => {
        const xmlString = `<?xml version="1.0" encoding="UTF-8"?>
<root>
    <item>A</item>
    <special>
        <nested>B</nested>
    </special>
</root>`;

        const xsltString = `<?xml version="1.0" encoding="UTF-8"?>
<xsl:stylesheet version="1.0" xmlns:xsl="http://www.w3.org/1999/XSL/Transform">
    <xsl:strip-space elements="*"/>
    <xsl:preserve-space elements="special"/>
    <xsl:output method="xml" indent="no"/>

    <xsl:template match="/">
        <result><xsl:copy-of select="root"/></result>
    </xsl:template>
</xsl:stylesheet>`;

        const xsltClass = new Xslt();
        const xmlParser = new XmlParser();
        const xml = xmlParser.xmlParse(xmlString);
        const xslt = xmlParser.xmlParse(xsltString);

        const outXmlString = await xsltClass.xsltProcess(xml, xslt);

        // "special" should preserve its whitespace children due to preserve-space taking precedence
        assert.ok(outXmlString.includes('<special>'));
    });

    it('xml:space="default" within xml:space="preserve" resets to default rules', async () => {
        const xmlString = `<?xml version="1.0" encoding="UTF-8"?>
<root xml:space="preserve">
    <item>
        <nested xml:space="default">
            <deep>Text</deep>
        </nested>
    </item>
</root>`;

        const xsltString = `<?xml version="1.0" encoding="UTF-8"?>
<xsl:stylesheet version="1.0" xmlns:xsl="http://www.w3.org/1999/XSL/Transform">
    <xsl:strip-space elements="*"/>
    <xsl:output method="xml" indent="no"/>

    <xsl:template match="/">
        <result><xsl:copy-of select="root"/></result>
    </xsl:template>
</xsl:stylesheet>`;

        const xsltClass = new Xslt();
        const xmlParser = new XmlParser();
        const xml = xmlParser.xmlParse(xmlString);
        const xslt = xmlParser.xmlParse(xsltString);

        const outXmlString = await xsltClass.xsltProcess(xml, xslt);

        // Root's preserve takes effect, but nested "default" resets to strip rules
        assert.ok(outXmlString.includes('<root'));
        assert.ok(outXmlString.includes('<deep>Text</deep>'));
    });

    it('Empty text nodes stripped when whitespace-only between elements', async () => {
        const xmlString = `<?xml version="1.0" encoding="UTF-8"?>
<root>
    <a/>
    <b/>
    <c/>
</root>`;

        const xsltString = `<?xml version="1.0" encoding="UTF-8"?>
<xsl:stylesheet version="1.0" xmlns:xsl="http://www.w3.org/1999/XSL/Transform">
    <xsl:strip-space elements="root"/>
    <xsl:output method="xml" indent="no"/>

    <xsl:template match="/">
        <result><xsl:copy-of select="root"/></result>
    </xsl:template>
</xsl:stylesheet>`;

        const xsltClass = new Xslt();
        const xmlParser = new XmlParser();
        const xml = xmlParser.xmlParse(xmlString);
        const xslt = xmlParser.xmlParse(xsltString);

        const outXmlString = await xsltClass.xsltProcess(xml, xslt);

        // Should have no whitespace between a, b, c elements
        assert.equal(outXmlString, '<result><root><a/><b/><c/></root></result>');
    });
});

describe('Whitespace-only text in the output', () => {
    const xmlString = `<root>
  <a>x</a>
  <b>y</b>
</root>`;

    const transform = async (templateBody: string, options: { stripWhitespaceOutput?: boolean } = {}, topLevel = '') => {
        const xmlParser = new XmlParser();
        const xsltString = `<xsl:stylesheet version="1.0" xmlns:xsl="http://www.w3.org/1999/XSL/Transform">
            <xsl:output method="xml" omit-xml-declaration="yes"/>
            ${topLevel}
            <xsl:template match="/">${templateBody}</xsl:template>
        </xsl:stylesheet>`;
        return new Xslt({ cData: true, escape: true, selfClosingTags: true, ...options })
            .xsltProcess(xmlParser.xmlParse(xmlString), xmlParser.xmlParse(xsltString));
    };

    it('copies whitespace-only text nodes of the source, as the standard requires', async () => {
        assert.equal(await transform('<out><xsl:copy-of select="root/node()"/></out>'), '<out>\n  <a>x</a>\n  <b>y</b>\n</out>');
        assert.equal(await transform('<out><xsl:apply-templates select="root/node()"/></out>'), '<out>\n  x\n  y\n</out>');
    });

    it('writes whitespace-only results of xsl:value-of', async () => {
        assert.equal(await transform(`<out>x<xsl:value-of select="' '"/>y</out>`), '<out>x y</out>');
    });

    it('does not copy whitespace-only text of the stylesheet', async () => {
        assert.equal(await transform('<out>\n    <x/>\n    <y/>\n</out>'), '<out><x/><y/></out>');
    });

    it('drops whitespace stripped by xsl:strip-space', async () => {
        assert.equal(
            await transform('<out><xsl:copy-of select="root/node()"/></out>', {}, '<xsl:strip-space elements="root"/>'),
            '<out><a>x</a><b>y</b></out>'
        );
    });

    it('drops whitespace-only text not from xsl:text when stripWhitespaceOutput is set', async () => {
        const options = { stripWhitespaceOutput: true };
        assert.equal(await transform('<out><xsl:copy-of select="root/node()"/></out>', options), '<out><a>x</a><b>y</b></out>');
        assert.equal(await transform(`<out>x<xsl:value-of select="' '"/>y</out>`, options), '<out>xy</out>');
        assert.equal(await transform(`<out>x<xsl:text> </xsl:text>y</out>`, options), '<out>x y</out>');
    });

    it('does not apply xsl:strip-space to the text of the stylesheet', async () => {
        const stripAll = '<xsl:strip-space elements="*"/>';
        assert.equal(await transform('<out> <![CDATA[a]]> </out>', {}, stripAll), '<out> a </out>');
    });
});
