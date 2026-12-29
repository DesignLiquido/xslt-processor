import assert from 'assert';

import { XmlParser } from '../../src/dom';
import { Xslt, XsltOptions } from '../../src/xslt';

describe('The type of variables and parameters', () => {
    const transform = (content: string, declarations = '', version = '3.0', options: Partial<XsltOptions> = {}) => {
        const xmlParser = new XmlParser();
        return new Xslt(options).xsltProcess(
            xmlParser.xmlParse('<r a="5" d="2024-01-02"><i>1</i><i>2</i><p:q xmlns:p="urn:q">x</p:q></r>'),
            xmlParser.xmlParse(
                `<xsl:stylesheet version="${version}" xmlns:xsl="http://www.w3.org/1999/XSL/Transform" ` +
                    'xmlns:xs="http://www.w3.org/2001/XMLSchema" xmlns:s="http://www.w3.org/2001/XMLSchema" xmlns:q="urn:q" ' +
                    `exclude-result-prefixes="xs s q">${declarations}<xsl:template match="/">${content}</xsl:template></xsl:stylesheet>`
            )
        );
    };
    const variable = (type: string, value: string, expression: string, version?: string) => {
        const [attribute, content] = value.startsWith('<') ? ['', value] : [` select="${value}"`, ''];
        return transform(
            `<xsl:variable name="v" as="${type}"${attribute}>${content}</xsl:variable><o><xsl:value-of select="${expression}"/></o>`,
            '',
            version
        );
    };

    it.each([
        ['xs:integer', '/r/@a', '$v instance of xs:integer, $v + 1', 'true 6'],
        ['xs:integer', '<xsl:value-of select="2 + 3"/>', '$v + 1', '6'],
        ['xs:integer*', '/r/i', 'sum($v), count($v)', '3 2'],
        ['xs:integer*', '<xsl:for-each select="1 to 3"><xsl:sequence select=". * 2"/></xsl:for-each>', '$v', '2 4 6'],
        ['xs:string', '<xsl:text>a</xsl:text>', '$v instance of xs:string', 'true'],
        ['xs:date', '/r/@d', 'year-from-date($v)', '2024'],
        ['xs:boolean', "'false'", 'not($v)', 'true'],
        ['xs:double', '3', '$v', '3'],
        ['s:integer', '/r/@a', '$v + 1', '6'],
        ['xs:integer?', '()', 'count($v)', '0'],
        ['xs:string*', "['a', 'b']", 'count($v)', '2']
    ])('%s converts %s', async (type, value, expression, expected) => {
        assert.equal(await variable(type, value, expression), `<o>${expected}</o>`);
    });

    it.each([
        ['element()', '/r', 'name($v/i[1]/..)', 'r'],
        ['element(i)+', '/r/i', 'count($v)', '2'],
        ['element(q:q)', '/r/*[3]', '$v', 'x'],
        ['element()*', '<a/><b/>', 'for $e in $v return name($e)', 'a b'],
        ['element()', '<xsl:sequence select="/r"/>', '$v is /r', 'true'],
        ['attribute(a)', '/r/@a', '$v', '5'],
        ['attribute()', '<xsl:attribute name="x">1</xsl:attribute>', 'name($v)', 'x'],
        ['document-node()', '/', 'count($v/r)', '1'],
        ['document-node(element(r))', '/', 'count($v/r)', '1'],
        ['node()*', '/r/i, /r/@a', 'count($v)', '3'],
        ['item()*', '1, /r', 'count($v)', '2'],
        ['map(*)', "map{'k': 1}", '$v?k', '1'],
        ['map(xs:string, xs:integer)', "map{'k': 1}", '$v?k', '1'],
        ['array(*)', '[1, 2]', '$v?2', '2'],
        ['function(*)', 'function($x) { $x + 1 }', '$v(1)', '2'],
        ['empty-sequence()', '()', 'count($v)', '0']
    ])('%s accepts %s', async (type, value, expression, expected) => {
        assert.equal(await variable(type, value, expression), `<o>${expected}</o>`);
    });

    it.each([
        ['xs:integer', "'a'", /XTTE0570.*name="v".*xs:integer.*"a" cannot be converted/],
        ['xs:integer', '1.5', /1.5 is not an integer/],
        ['xs:integer', '1, 2', /it has 2 items/],
        ['xs:integer', '()', /it is empty/],
        ['xs:positiveInteger', '-1', /cannot be converted/],
        ['xs:string', "map{'k': 1}", /it has a map/],
        ['element()', '/r/@a', /it has the node "a"/],
        ['element(x)', '/r', /it has the node "r"/],
        ['element(q)', '/r/*[3]', /it has the node "p:q"/],
        ['document-node(element(x))', '/', /it has a document/],
        ['map(*)', '1', /it has the value "1"/],
        ['empty-sequence()', '1', /it must be empty/],
        ['xs:nonsense', '1', /XPST0051/],
        ['nonsense()', '1', /XPST0051/],
        ['z:integer', '1', /XPST0051/]
    ])('%s rejects %s', async (type, value, error) => {
        await assert.rejects(variable(type, value, '1'), error);
    });

    it('takes text with expressions as one item', async () => {
        const content = '<xsl:variable name="v" as="xs:string">a{1 + 1}b</xsl:variable><o><xsl:value-of select="$v"/></o>';
        assert.equal(await transform(content), '<o>a2b</o>');
    });

    it('is a document without as', async () => {
        const content = '<xsl:variable name="v"><a/><b/></xsl:variable><o><xsl:value-of select="count($v), count($v/*)"/></o>';
        assert.equal(await transform(content), '<o>1 2</o>');
    });

    it('is ignored in XSLT 1.0', async () => {
        assert.equal(await variable('xs:integer', '/r/@d', '$v', '1.0'), '<o>2024-01-02</o>');
    });

    describe('of parameters', () => {
        const template = (param: string) => `<xsl:template name="t">${param}<o><xsl:value-of select="$p + 1"/></o></xsl:template>`;
        const call = (value: string) =>
            `<xsl:call-template name="t"><xsl:with-param name="p" ${value}/></xsl:call-template>`;
        const param = '<xsl:param name="p" as="xs:integer"/>';

        it('converts the value given to a template', async () => {
            assert.equal(await transform(call('select="r/@a"'), template(param)), '<o>6</o>');
            await assert.rejects(transform(call('select="r/@d"'), template(param)), /XTTE0590.*name="p"/);
            await assert.rejects(transform(call('select="r/@d" as="xs:integer"'), template(param)), /XTTE0570/);
        });

        it('converts the default value', async () => {
            const withDefault = '<xsl:param name="p" as="xs:integer" select="/r/i[2]"/>';
            assert.equal(await transform('<xsl:call-template name="t"/>', template(withDefault)), '<o>3</o>');
            await assert.rejects(
                transform('<xsl:call-template name="t"/>', template(withDefault.replace('i[2]', '@d'))),
                /XTTE0600/
            );
        });

        it('is an empty sequence by default, if the type allows it', async () => {
            const count = (type: string) =>
                `<xsl:template name="t"><xsl:param name="p" as="${type}"/><o><xsl:value-of select="count($p)"/></o></xsl:template>`;
            assert.equal(await transform('<xsl:call-template name="t"/>', count('xs:string?')), '<o>0</o>');
            await assert.rejects(transform('<xsl:call-template name="t"/>', count('xs:string')), /XTDE0610/);
        });

        it('converts the parameters of the stylesheet', async () => {
            const content = '<o><xsl:value-of select="$p + 1"/></o>';
            const run = (value: any) => transform(content, param, '2.0', { parameters: [{ name: 'p', value }] });
            assert.equal(await run('41'), '<o>42</o>');
            await assert.rejects(run('x'), /XTTE0590/);
        });

        it('converts the arguments and the result of functions', async () => {
            const definition = (type: string, result = 'xs:integer') =>
                `<xsl:function name="q:f" as="${result}"><xsl:param name="n" as="${type}"/><xsl:sequence select="$n"/></xsl:function>`;
            const content = (argument: string) => `<o><xsl:value-of select="q:f(${argument})"/></o>`;
            assert.equal(await transform(content('/r/@a'), definition('xs:integer')), '<o>5</o>');
            await assert.rejects(transform(content('/r/i'), definition('xs:integer')), /XTTE0790.*2 items/);
            await assert.rejects(transform(content('/r/i'), definition('item()*')), /XTTE0780.*2 items/);
        });

        it('converts the parameters of xsl:iterate', async () => {
            const iterate = (next: string) =>
                `<o><xsl:iterate select="r/i"><xsl:param name="p" as="xs:integer" select="0"/>
                    <xsl:on-completion><xsl:value-of select="$p"/></xsl:on-completion>
                    <xsl:next-iteration><xsl:with-param name="p" select="${next}"/></xsl:next-iteration></xsl:iterate></o>`;
            assert.equal(await transform(iterate('$p + number(.)')), '<o>3</o>');
            await assert.rejects(transform(iterate("'x'")), /XTTE0590/);
        });
    });
});
