import assert from 'assert';

import { XmlParser, xmlGetAttribute, xmlText, xmlTransformedText } from '../../src/dom';

import { Xslt } from '../../src/xslt';

describe('General XML', () => {
    it('Self-closing tags disabled', () => {
        const xmlString = `<root><typeA /><typeB /></root>`;

        const xmlParser = new XmlParser();
        const outXmlString = xmlText(xmlParser.xmlParse(xmlString), {
            cData: true,
            selfClosingTags: false,
            escape: true,
            outputMethod: 'xml'
        });
        assert.equal(outXmlString, '<root><typeA></typeA><typeB></typeB></root>');
    });

    it('preserves comment boundaries in transformed serialization', () => {
        const xmlString = '<root><!--1234567890 1234567890--></root>';

        const xmlParser = new XmlParser();
        const outXmlString = xmlTransformedText(xmlParser.xmlParse(xmlString), {
            cData: true,
            selfClosingTags: true,
            escape: true,
            outputMethod: 'xml'
        });

        assert.equal(outXmlString, xmlString);
    });

    it('keeps the content after a DOCTYPE declaration', () => {
        const xmlString = '<!DOCTYPE note SYSTEM "note.dtd"><note><to>Tove</to><from>Jani</from></note>';

        const xmlParser = new XmlParser();
        const outXmlString = xmlText(xmlParser.xmlParse(xmlString));

        assert.equal(outXmlString, '<note><to>Tove</to><from>Jani</from></note>');
    });

    it('reads the DOCTYPE declaration, which is not a node', () => {
        const xmlDocument = new XmlParser().xmlParse(`<!DOCTYPE note PUBLIC "-//X//Note" 'note.dtd' [
            <!-- <!ENTITY no SYSTEM "no.gif" NDATA gif> -->
            <!ATTLIST to code ID #IMPLIED>
            <!NOTATION gif SYSTEM "gif">
            <!ENTITY text "]>">
            <!ENTITY logo SYSTEM "logo.gif" NDATA gif>
        ]><note/>`);

        const doctype = xmlDocument.doctype;
        assert.equal(doctype.name, 'note');
        assert.equal(doctype.publicId, '-//X//Note');
        assert.equal(doctype.systemId, 'note.dtd');
        assert.deepEqual(Array.from(doctype.idAttributes), [['to', 'code']]);
        assert.deepEqual(Array.from(doctype.unparsedEntities), [['logo', 'logo.gif']]);
        assert.deepEqual(xmlDocument.childNodes.map((n) => n.nodeName), ['note']);
    });

    it('resolves unparsed-entity-uri() against the location of the document', async () => {
        const xmlParser = new XmlParser();
        const source = '<!DOCTYPE r [<!NOTATION g SYSTEM "g"><!ENTITY l SYSTEM "../l.gif" NDATA g>]><r/>';
        const stylesheet = `<xsl:stylesheet version="1.0" xmlns:xsl="http://www.w3.org/1999/XSL/Transform">
            <xsl:output method="text"/>
            <xsl:template match="/">
                <xsl:value-of select="unparsed-entity-uri('l')"/>
                <xsl:for-each select="document('http://b.com/x/y.xml')">|<xsl:value-of select="unparsed-entity-uri('l')"/></xsl:for-each>
            </xsl:template>
        </xsl:stylesheet>`;
        const run = (documentUri?: string) =>
            new Xslt({ documentLoader: () => xmlParser.xmlParse(source) }).xsltProcess(
                xmlParser.xmlParse(source, documentUri),
                xmlParser.xmlParse(stylesheet)
            );

        assert.equal(await run('https://a.com/b/c/d.xml'), 'https://a.com/b/l.gif|http://b.com/l.gif');
        assert.equal(await run('b/c/d.xml'), 'b/l.gif|http://b.com/l.gif');
        assert.equal(await run(), '../l.gif|http://b.com/l.gif');
    });

    describe('line endings', () => {
        it('reads those of Windows and old Mac files as line feeds', () => {
            const xmlString = '<root>\r\n<a>1\r2</a>\r\n<!--3\r\n4--><![CDATA[5\r\n6]]></root>';

            const outXmlString = xmlText(new XmlParser().xmlParse(xmlString));

            assert.equal(outXmlString, '<root>\n<a>1\n2</a>\n<!--3\n4-->5\n6</root>');
        });

        it('keeps a carriage return written as a reference', () => {
            const root = new XmlParser().xmlParse('<root>1&#13;\r\n2</root>').documentElement;

            assert.equal(root.childNodes[0].nodeValue, '1\r\n2');
        });

        it('are found by expressions', async () => {
            const xmlParser = new XmlParser();
            const outXmlString = await new Xslt().xsltProcess(
                xmlParser.xmlParse('<root>red\r\ngreen\r\nblue</root>'),
                xmlParser.xmlParse(
                    `<xsl:stylesheet version="2.0" xmlns:xsl="http://www.w3.org/1999/XSL/Transform">
                        <xsl:template match="/">
                            <o><xsl:for-each select="tokenize(root, '\\n')">[<xsl:value-of select="."/>]</xsl:for-each></o>
                        </xsl:template>
                    </xsl:stylesheet>`
                )
            );

            assert.equal(outXmlString, '<o>[red][green][blue]</o>');
        });
    });

    describe('internal DTD subset', () => {
        const parse = (subset: string, document: string) =>
            xmlText(new XmlParser().xmlParse(`<!DOCTYPE r [${subset}]>${document}`));

        it('replaces the references to its entities, which may have elements', () => {
            assert.equal(
                parse('<!ENTITY a "x &amp; y"><!ENTITY b "<b>[&a;]</b>">', '<r k="&a;">&b;</r>'),
                '<r k="x &amp; y"><b>[x &amp; y]</b></r>'
            );
        });

        it('keeps quotes of an entity inside an attribute value', () => {
            const document = new XmlParser().xmlParse(`<!DOCTYPE r [<!ENTITY q 'a "b" &#39;c&#39;'>]><r k="&q;" l='&q;'/>`);
            assert.equal(xmlGetAttribute(document.documentElement, 'k'), `a "b" 'c'`);
            assert.equal(xmlGetAttribute(document.documentElement, 'l'), `a "b" 'c'`);
        });

        it('does not replace references in comments and CDATA sections', () => {
            const document = new XmlParser().xmlParse(
                '<!DOCTYPE r [<!ENTITY a "x">]><r><!--&a;--><![CDATA[&a;]]></r>'
            );
            assert.deepEqual(document.documentElement.childNodes.map((n) => n.nodeValue), ['&a;', '&a;']);
        });

        it('uses the first declaration of an entity, and does not change the predefined ones', () => {
            assert.equal(parse('<!ENTITY a "1"><!ENTITY a "2"><!ENTITY gt "3">', '<r>&a;&gt;</r>'), '<r>1&gt;</r>');
        });

        it('rejects entities that refer to themselves', () => {
            assert.throws(
                () => parse('<!ENTITY a "&b;"><!ENTITY b "&a;">', '<r>&a;</r>'),
                /contains a reference to itself/
            );
        });

        it.each(['<r>&e9;</r>', '<r k="&e9;"/>'])('rejects entities that expand to a huge text: %s', (document) => {
            let subset = '<!ENTITY e0 "0123456789">';
            for (let i = 1; i <= 9; i++) {
                subset += `<!ENTITY e${i} "${`&e${i - 1};`.repeat(10)}">`;
            }
            assert.throws(() => parse(subset, document), /expand to more than 10000000 characters/);
        });

        it('adds the attributes with a default value', () => {
            const subset =
                '<!ENTITY e "E"><!ATTLIST i a CDATA "1&e;" b (x|y) "x" c CDATA #IMPLIED d NMTOKENS #FIXED " p  q ">' +
                '<!ATTLIST i a CDATA "2">';
            const document = new XmlParser().xmlParse(`<!DOCTYPE r [${subset}]><r><i/><i a="0" b="y"/></r>`);
            assert.deepEqual(
                document.documentElement.childNodes.map((i) => ['a', 'b', 'c', 'd'].map((name) => xmlGetAttribute(i, name) ?? null)),
                [['1E', 'x', null, 'p q'], ['0', 'y', null, 'p q']]
            );
        });

        it('uses a default namespace declaration', () => {
            const document = new XmlParser().xmlParse('<!DOCTYPE r [<!ATTLIST r xmlns CDATA "urn:r">]><r/>');
            assert.equal(document.documentElement.namespaceUri, 'urn:r');
        });

        it('is read in HTML documents too', () => {
            const document = new XmlParser().xmlParse(
                '<!DOCTYPE html [<!ENTITY a "<b>1</b>"><!ATTLIST p c CDATA "d">]><html><p>&a;</p></html>'
            );
            assert.equal(xmlText(document), '<html><p c="d"><b>1</b></p></html>');
        });
    });
});
