import assert from 'assert';

import { XmlParser } from "../../src/dom";
import { Xslt } from "../../src/xslt";

describe('fetchFunction option', () => {
    const xmlSource = `<root/>`;

    const includedStylesheet = `<xsl:stylesheet version="2.0" xmlns:xsl="http://www.w3.org/1999/XSL/Transform">
        <xsl:template match="/">
            <output>included</output>
        </xsl:template>
    </xsl:stylesheet>`;

    it('is called with the href URI on xsl:include', async () => {
        const calledWith: string[] = [];

        const xsltSource = `<xsl:stylesheet version="2.0" xmlns:xsl="http://www.w3.org/1999/XSL/Transform">
            <xsl:include href="https://example.com/my-stylesheet.xsl"/>
        </xsl:stylesheet>`;

        const xsltClass = new Xslt({
            fetchFunction: async (uri) => {
                calledWith.push(uri);
                return includedStylesheet;
            }
        });
        const xmlParser = new XmlParser();
        const xml = xmlParser.xmlParse(xmlSource);
        const xslt = xmlParser.xmlParse(xsltSource);
        const result = await xsltClass.xsltProcess(xml, xslt);

        assert.deepStrictEqual(calledWith, ['https://example.com/my-stylesheet.xsl']);
        assert.equal(result, '<output>included</output>');
    });

    it('is called with the href URI on xsl:import', async () => {
        const calledWith: string[] = [];

        const xsltSource = `<xsl:stylesheet version="2.0" xmlns:xsl="http://www.w3.org/1999/XSL/Transform">
            <xsl:import href="https://example.com/imported.xsl"/>
        </xsl:stylesheet>`;

        const xsltClass = new Xslt({
            fetchFunction: async (uri) => {
                calledWith.push(uri);
                return includedStylesheet;
            }
        });
        const xmlParser = new XmlParser();
        const xml = xmlParser.xmlParse(xmlSource);
        const xslt = xmlParser.xmlParse(xsltSource);
        const result = await xsltClass.xsltProcess(xml, xslt);

        assert.deepStrictEqual(calledWith, ['https://example.com/imported.xsl']);
        assert.equal(result, '<output>included</output>');
    });

    it('resolves named templates (xsl:call-template) defined in an xsl:import (#216)', async () => {
        const importedStylesheet = `<xsl:stylesheet version="2.0" xmlns:xsl="http://www.w3.org/1999/XSL/Transform">
            <xsl:template name="generate_bar">
                <span/>
            </xsl:template>
        </xsl:stylesheet>`;

        const xsltSource = `<xsl:stylesheet version="2.0" xmlns:xsl="http://www.w3.org/1999/XSL/Transform">
            <xsl:import href="https://example.com/foo_template.xsl"/>
            <xsl:template match="/">
                <QUX><xsl:call-template name="generate_bar"/></QUX>
            </xsl:template>
        </xsl:stylesheet>`;

        const xsltClass = new Xslt({
            fetchFunction: async () => importedStylesheet
        });
        const xmlParser = new XmlParser();
        const xml = xmlParser.xmlParse(xmlSource);
        const xslt = xmlParser.xmlParse(xsltSource);
        const result = await xsltClass.xsltProcess(xml, xslt);

        assert.equal(result, '<QUX><span></span></QUX>');
    });

    it('propagates errors thrown from fetchFunction', async () => {
        const xsltSource = `<xsl:stylesheet version="2.0" xmlns:xsl="http://www.w3.org/1999/XSL/Transform">
            <xsl:include href="https://example.com/denied.xsl"/>
        </xsl:stylesheet>`;

        const xsltClass = new Xslt({
            fetchFunction: async (uri) => {
                throw new Error(`External loading denied: ${uri}`);
            }
        });
        const xmlParser = new XmlParser();
        const xml = xmlParser.xmlParse(xmlSource);
        const xslt = xmlParser.xmlParse(xsltSource);

        await assert.rejects(
            async () => await xsltClass.xsltProcess(xml, xslt),
            { message: 'External loading denied: https://example.com/denied.xsl' }
        );
    });

    describe('by default', () => {
        const load = async (element: string, response: Response) => {
            jest.spyOn(globalThis, 'fetch').mockResolvedValue(response);
            const xmlParser = new XmlParser();
            const stylesheet = `<xsl:stylesheet version="1.0" xmlns:xsl="http://www.w3.org/1999/XSL/Transform">
                <xsl:${element} href="https://example.com/a.xsl"/>
            </xsl:stylesheet>`;
            return await new Xslt().xsltProcess(xmlParser.xmlParse('<r/>'), xmlParser.xmlParse(stylesheet));
        };

        afterEach(() => {
            jest.restoreAllMocks();
        });

        it.each(['import', 'include'])('xsl:%s rejects a response with an HTTP error status', async (element) => {
            const unavailable = new Response('<html/>', { status: 503, statusText: 'Service Unavailable' });
            await expect(load(element, unavailable)).rejects.toThrow(
                'Could not load "https://example.com/a.xsl": the server answered with HTTP status 503 Service Unavailable.'
            );
            await expect(load(element, new Response('', { status: 404 }))).rejects.toThrow('HTTP status 404.');
        });

        it('does not use a stylesheet sent with an HTTP error status', async () => {
            const stylesheet = '<xsl:stylesheet version="1.0" xmlns:xsl="http://www.w3.org/1999/XSL/Transform"/>';
            await expect(load('import', new Response(stylesheet, { status: 500 }))).rejects.toThrow('HTTP status 500');
            await expect(load('import', new Response(stylesheet))).resolves.toBeDefined();
        });
    });
});
