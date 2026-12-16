import assert from 'assert';

import { Xslt } from '../src/xslt';
import { XmlParser } from '../src/dom';

const HEAD = `<?xml version="1.0"?><xsl:stylesheet version="1.0" xmlns:xsl="http://www.w3.org/1999/XSL/Transform"><xsl:template match="/"><r><xsl:value-of select="'&lt;b&gt;x&lt;/b&gt;'" `;
const TAIL = `/></r></xsl:template></xsl:stylesheet>`;

const xslt = (attributes: string): string => HEAD + attributes + TAIL;

describe('disable-output-escaping on xsl:value-of', () => {
    it('writes the value unescaped when the attribute is yes', async () => {
        const parser = new XmlParser();
        const out = await new Xslt().xsltProcess(
            parser.xmlParse('<root/>'),
            parser.xmlParse(xslt('disable-output-escaping="yes"'))
        );
        assert.equal(out, '<r><b>x</b></r>');
    });

    it('escapes the value by default', async () => {
        const parser = new XmlParser();
        const out = await new Xslt().xsltProcess(
            parser.xmlParse('<root/>'),
            parser.xmlParse(xslt(''))
        );
        assert.equal(out, '<r>&lt;b&gt;x&lt;/b&gt;</r>');
    });

    it('escapes the value when the attribute is no', async () => {
        const parser = new XmlParser();
        const out = await new Xslt().xsltProcess(
            parser.xmlParse('<root/>'),
            parser.xmlParse(xslt('disable-output-escaping="no"'))
        );
        assert.equal(out, '<r>&lt;b&gt;x&lt;/b&gt;</r>');
    });
});
