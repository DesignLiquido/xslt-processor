import assert from 'assert';

import { XmlParser } from '../../src/dom';
import { Xslt, XsltOptions } from '../../src/xslt';

const XSL = 'xmlns:xsl="http://www.w3.org/1999/XSL/Transform"';

const MODULES: { [uri: string]: string } = {
    'static.xsl': `<xsl:stylesheet version="3.0" ${XSL}><xsl:variable name="debug" static="yes" select="true()"/></xsl:stylesheet>`,
    'named.xsl': `<xsl:stylesheet version="2.0" ${XSL}><xsl:template name="t">1</xsl:template>` +
        '<xsl:template name="t" use-when="false()">2</xsl:template></xsl:stylesheet>',
    'broken.xsl': '<broken/>'
};

const stylesheet = (body: string, declarations = '', version = '2.0', attributes = '') =>
    `<xsl:stylesheet version="${version}" ${XSL} ${attributes}>${declarations}` +
    `<xsl:template match="/"><o>${body}</o></xsl:template></xsl:stylesheet>`;

const run = (xslt: string, options: Partial<XsltOptions> = {}) => {
    const xmlParser = new XmlParser();
    const fetchFunction = async (uri: string) => MODULES[uri];
    return new Xslt({ fetchFunction, ...options }).xsltProcess(xmlParser.xmlParse('<r/>'), xmlParser.xmlParse(xslt));
};

describe('use-when', () => {
    it.each([
        ['instructions', '<xsl:text use-when="false()">a</xsl:text><xsl:text use-when="true()">b</xsl:text>', '<o>b</o>'],
        ['literal elements', '<a xsl:use-when="false()"/><b xsl:use-when="true()"/>', '<o><b/></o>'],
        ['the content of an unused element', '<a xsl:use-when="false()"><b xsl:use-when="$unknown"/></a>', '<o/>'],
        [
            'branches of xsl:choose',
            '<xsl:choose><xsl:when test="true()" use-when="false()">1</xsl:when><xsl:otherwise>2</xsl:otherwise></xsl:choose>',
            '<o>2</o>'
        ],
        [
            'what the processor supports',
            '<a xsl:use-when="element-available(\'xsl:next-match\')"/><b xsl:use-when="function-available(\'unknown\')"/>' +
                '<c xsl:use-when="system-property(\'xsl:version\') = \'2.0\'"/>',
            '<o><a/><c/></o>'
        ],
        ['whitespace around an unused element', 'hello <a xsl:use-when="false()"/> <b/>', '<o>hello <b/></o>']
    ])('applies to %s', async (_name, body, expected) => {
        assert.equal(await run(stylesheet(body)), expected);
    });

    it('writes use-when as an attribute if a literal element has it without a prefix', async () => {
        assert.equal(await run(stylesheet('<a use-when="false()"/>')), '<o><a use-when="false()"/></o>');
    });

    it('applies to declarations', async () => {
        const declarations = '<xsl:template name="t" use-when="true()">1</xsl:template>' +
            '<xsl:template name="t" use-when="false()">2</xsl:template>';
        assert.equal(await run(stylesheet('<xsl:call-template name="t"/>', declarations)), '<o>1</o>');
    });

    it('applies to xsl:import and xsl:include, and inside the modules', async () => {
        const declarations = '<xsl:import href="broken.xsl" use-when="false()"/>' +
            '<xsl:include href="broken.xsl" use-when="false()"/><xsl:import href="named.xsl"/>';
        assert.equal(await run(stylesheet('<xsl:call-template name="t"/>', declarations)), '<o>1</o>');
    });

    it('applies to the whole stylesheet', async () => {
        assert.equal(await run(stylesheet('a', '', '2.0', 'use-when="false()"')), '');
        assert.equal(await run(`<a xsl:version="2.0" ${XSL} xsl:use-when="false()">b</a>`), '');
    });

    it('applies to simplified stylesheets', async () => {
        assert.equal(await run(`<a xsl:version="2.0" ${XSL}><b xsl:use-when="false()"/>c</a>`), '<a>c</a>');
    });

    it('does not change the stylesheet document', async () => {
        const xmlParser = new XmlParser();
        const xslt = xmlParser.xmlParse(stylesheet(
            '<a xsl:use-when="$p"/><b xsl:use-when="not($p)"/>',
            '<xsl:param name="p" static="yes" select="true()"/>',
            '3.0'
        ));
        const xml = xmlParser.xmlParse('<r/>');
        assert.equal(await new Xslt().xsltProcess(xml, xslt), '<o><a/></o>');
        const parameters = [{ name: 'p', value: false }];
        assert.equal(await new Xslt({ parameters }).xsltProcess(xml, xslt), '<o><b/></o>');
    });

    it('can not use the variables of the stylesheet or the source document', async () => {
        const variable = '<xsl:variable name="v" select="1"/>';
        await assert.rejects(run(stylesheet('<a xsl:use-when="$v"/>', variable)), /XPST0008/);
        assert.equal(await run(stylesheet('<a xsl:use-when="/r"/>')), '<o/>');
    });

    it('applies to packages', async () => {
        const body = `<xsl:package name="p" version="3.0" ${XSL}><xsl:template match="/"><o><a xsl:use-when="false()"/></o>` +
            '</xsl:template></xsl:package>';
        assert.equal(await run(body), '<o/>');
    });
});

describe('static variables and parameters (XSLT 3.0)', () => {
    it('can depend on the ones before them', async () => {
        const declarations = '<xsl:param name="level" static="yes" select="3"/>' +
            '<xsl:variable name="high" static="yes" select="$level gt 5"/>';
        const xslt = stylesheet('<a xsl:use-when="$high"/><xsl:value-of select="$level"/>', declarations, '3.0');
        assert.equal(await run(xslt), '<o>3</o>');
        assert.equal(await run(xslt, { parameters: [{ name: 'level', value: 7 }] }), '<o><a/>7</o>');
    });

    it('can come from an imported module', async () => {
        const xslt = stylesheet('<a xsl:use-when="$debug"/>', '<xsl:import href="static.xsl"/>', '3.0');
        assert.equal(await run(xslt), '<o><a/></o>');
    });

    it('can choose the modules to import', async () => {
        const declarations = '<xsl:param name="debug" static="yes" select="false()"/>' +
            '<xsl:import href="broken.xsl" use-when="$debug"/><xsl:import href="named.xsl" use-when="not($debug)"/>';
        assert.equal(await run(stylesheet('<xsl:call-template name="t"/>', declarations, '3.0')), '<o>1</o>');
    });
});
