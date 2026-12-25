import assert from 'assert';

import { XmlParser, xmlText, xmlTransformedText } from '../../src/dom';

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
});
