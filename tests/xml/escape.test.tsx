import assert from 'assert';

import { XmlParser, xmlText } from '../../src/dom';

describe('escape', () => {
    let xmlParser: XmlParser;

    beforeAll(() => {
        xmlParser = new XmlParser();
    });

    it('accepts already escaped ampersand', () => {
        const xmlString = '<root>Fish&amp;pie</root>';

        const outXmlString = xmlText(xmlParser.xmlParse(xmlString));

        assert.equal(outXmlString, xmlString);
    });

    it('escapes non-escaped ampersand', () => {
        const xmlString = '<root>Fish&pie</root>';

        const outXmlString = xmlText(xmlParser.xmlParse(xmlString));

        assert.equal(outXmlString, '<root>Fish&amp;pie</root>');
    });

    it('accepts non-escaped ">" between elements', () => {
        const xmlString = '<root>Fish>pie</root>';

        const outXmlString = xmlText(xmlParser.xmlParse(xmlString));

        assert.equal(outXmlString, '<root>Fish&gt;pie</root>');
    });

    it('accepts non-escaped "\'" between elements', () => {
        const xmlString = "<root>Fish'pie</root>";

        const outXmlString = xmlText(xmlParser.xmlParse(xmlString));

        assert.equal(outXmlString, "<root>Fish'pie</root>");
    });

    it("accepts non-escaped '\"' between elements", () => {
        const xmlString = '<root>Fish"pie</root>';

        const outXmlString = xmlText(xmlParser.xmlParse(xmlString));

        assert.equal(outXmlString, '<root>Fish"pie</root>');
    });

    it('accepts non-escaped ">" in attributes', () => {
        const xmlString = '<root dish="eat>hunger">Fish</root>';

        const outXmlString = xmlText(xmlParser.xmlParse(xmlString));

        assert.equal(outXmlString, '<root dish="eat&gt;hunger">Fish</root>');
    });

    it('accepts non-escaped "\'" in attributes', () => {
        const xmlString = '<root dish="eat\'hunger">Fish</root>';

        const outXmlString = xmlText(xmlParser.xmlParse(xmlString));

        assert.equal(outXmlString, '<root dish="eat\'hunger">Fish</root>');
    });

    it("accepts non-escaped '\"' in attributes", () => {
        const xmlString = "<root dish='eat\"hunger'>Fish</root>";
        const outXmlString = xmlText(xmlParser.xmlParse(xmlString));

        assert.equal(outXmlString, '<root dish="eat&quot;hunger">Fish</root>');
    });

    it('reads line breaks and tabs in attributes as spaces', () => {
        const xmlString = '<root dish="fish\n  and\tpie" drink=\'black\r\ntea\'>Fish</root>';

        const outXmlString = xmlText(xmlParser.xmlParse(xmlString));

        assert.equal(outXmlString, '<root dish="fish   and pie" drink="black tea">Fish</root>');
    });

    it('keeps line breaks and tabs written as references in attributes', () => {
        const xmlString = '<root dish="fish&#10;and&#9;pie&#13;">Fish</root>';

        const outXmlString = xmlText(xmlParser.xmlParse(xmlString));

        assert.equal(outXmlString, xmlString);
    });
});
