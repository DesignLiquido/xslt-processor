import assert from 'assert';

import { XmlParser } from '../../src/dom';
import { Xslt } from '../../src/xslt';

describe('xsl:assert', () => {
    const run = (content: string) => {
        const xmlParser = new XmlParser();
        return new Xslt().xsltProcess(
            xmlParser.xmlParse('<r a="1"/>'),
            xmlParser.xmlParse(
                '<xsl:stylesheet version="3.0" xmlns:xsl="http://www.w3.org/1999/XSL/Transform" xmlns:e="urn:e" xmlns:xs="http://www.w3.org/2001/XMLSchema" ' +
                    'xmlns:err="http://www.w3.org/2005/xqt-errors" exclude-result-prefixes="e err xs">' +
                    `<xsl:template match="/"><o>${content}</o></xsl:template></xsl:stylesheet>`
            )
        );
    };

    it('writes nothing if the test is true', async () => {
        assert.equal(await run('<xsl:assert test="r/@a = 1">message</xsl:assert>x'), '<o>x</o>');
    });

    it('stops with its message if the test is false', async () => {
        await assert.rejects(
            run('<xsl:assert test="r/@b">b is <xsl:value-of select="\'missing\'"/></xsl:assert>'),
            /XTMM9001: xsl:assert failed: b is missing$/
        );
        await assert.rejects(run('<xsl:assert test="r/@b" select="\'no b\'"/>'), /failed: no b$/);
        await assert.rejects(run('<xsl:assert test="r/@b"/>'), /failed: r\/@b$/);
    });

    it('fails if the test has an error', async () => {
        await assert.rejects(run('<xsl:assert test="xs:date(\'x\')">m</xsl:assert>'), /XTMM9001.*failed: m \(.*FORG0001/);
        await assert.rejects(run('<xsl:assert test="$missing">m</xsl:assert>'), /^(XPathDynamicError: |XPathStaticError: |Error: )?XPST0008/);
        await assert.rejects(run('<xsl:assert/>'), /XTSE0010/);
    });

    it.each([
        ['xsl:assert', '<xsl:assert test="false()"/>', 'err:XTMM9001'],
        ['xsl:assert with error-code', '<xsl:assert test="false()" error-code="e:{\'own\'}"/>', 'e:own'],
        ['xsl:assert with a URI', '<xsl:assert test="false()" error-code="Q{{urn:e}}own"/>', 'e:own'],
        ['xsl:message', '<xsl:message terminate="yes"/>', 'err:XTMM9000'],
        ['xsl:message with error-code', '<xsl:message terminate="yes" error-code="e:own"/>', 'e:own']
    ])('xsl:catch finds the code of %s', async (_name, instruction, code) => {
        const log = jest.spyOn(console, 'log').mockImplementation(() => {});
        try {
            const other = code.startsWith('e:') ? 'err:own' : 'e:XTMM9001';
            const content =
                `<xsl:try>${instruction}<xsl:catch errors="${other}">other</xsl:catch><xsl:catch errors="${code}">caught</xsl:catch></xsl:try>`;
            assert.equal(await run(content), '<o>caught</o>');
        } finally {
            log.mockRestore();
        }
    });
});
