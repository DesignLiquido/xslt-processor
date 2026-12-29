import { Xslt } from '../../src/xslt';
import { XmlParser } from '../../src/dom';

const xml =
    '<r dt="2024-05-06T23:15:05.5-05:00" d="2024-05-06-05:00" t="23:15:05.5-05:00" ' +
    'p="P1Y2M3DT4H5M6.5S" n="-P14M"><d>2024-01-31</d><d>2024-02-29</d></r>';

/** Runs the content of a template that matches the root element. */
async function transform(content: string, version = '2.0', declarations = '') {
    const xmlParser = new XmlParser();
    const stylesheet =
        `<xsl:stylesheet version="${version}" xmlns:xsl="http://www.w3.org/1999/XSL/Transform" ` +
        'xmlns:xs="http://www.w3.org/2001/XMLSchema" xmlns:f="urn:f" xmlns:fn="http://www.w3.org/2005/xpath-functions" ' +
        `exclude-result-prefixes="xs f fn">${declarations}<xsl:template match="r">${content}</xsl:template></xsl:stylesheet>`;
    return await new Xslt().xsltProcess(xmlParser.xmlParse(xml), xmlParser.xmlParse(stylesheet));
}

const evaluate = (expression: string, version?: string) =>
    transform(`[<xsl:value-of select="${expression}"/>]`, version);

describe.each(['2.0', '3.0'])('Date and time functions in XSLT %s', (version) => {
    it.each([
        // Components
        ['year-from-dateTime(@dt)', '2024'],
        ['month-from-dateTime(@dt)', '5'],
        ['day-from-dateTime(@dt)', '6'],
        ['hours-from-dateTime(@dt)', '23'],
        ['minutes-from-dateTime(@dt)', '15'],
        ['seconds-from-dateTime(@dt)', '5.5'],
        ['timezone-from-dateTime(@dt)', '-PT5H'],
        ['year-from-date(@d)', '2024'],
        ['month-from-date(@d)', '5'],
        ['day-from-date(@d)', '6'],
        ['timezone-from-date(@d)', '-PT5H'],
        ['hours-from-time(@t)', '23'],
        ['minutes-from-time(@t)', '15'],
        ['seconds-from-time(@t)', '5.5'],
        ['timezone-from-time(@t)', '-PT5H'],
        ['years-from-duration(@p)', '1'],
        ['months-from-duration(@p)', '2'],
        ['days-from-duration(@p)', '3'],
        ['hours-from-duration(@p)', '4'],
        ['minutes-from-duration(@p)', '5'],
        ['seconds-from-duration(@p)', '6.5'],
        ['years-from-duration(@n)', '-1'],
        ['months-from-duration(@n)', '-2'],
        // Typed arguments
        ["year-from-date(xs:date('2024-05-06'))", '2024'],
        ["days-from-duration(xs:date('2024-03-01') - xs:date('2024-02-01'))", '29'],
        ["days-from-duration(xs:dayTimeDuration('PT36H'))", '1'],
        ["fn:year-from-date(xs:date('2024-05-06'))", '2024'],
        // Empty sequences
        ['year-from-date(@missing)', ''],
        ['empty(years-from-duration(()))', 'true'],
        ["empty(timezone-from-date(xs:date('2024-05-06')))", 'true'],
        ["empty(adjust-date-to-timezone((), xs:dayTimeDuration('PT1H')))", 'true'],
        // Time zones
        ["adjust-dateTime-to-timezone(@dt, xs:dayTimeDuration('PT0S'))", '2024-05-07T04:15:05.5Z'],
        ["adjust-date-to-timezone(@d, xs:dayTimeDuration('-PT10H'))", '2024-05-05-10:00'],
        ["adjust-time-to-timezone(@t, xs:dayTimeDuration('PT5H30M'))", '09:45:05.5+05:30'],
        ['adjust-dateTime-to-timezone(@dt, ())', '2024-05-06T23:15:05.5'],
        ["timezone-from-dateTime(adjust-dateTime-to-timezone(xs:dateTime('2024-05-06T00:00:00Z'))) eq implicit-timezone()", 'true'],
        // Formatting
        ["format-dateTime(@dt, '[D01]/[M01]/[Y0001] [H01]:[m01]')", '06/05/2024 23:15'],
        ["format-date(@d, '[FNn], [D1o] [MNn] [Y]')", 'Monday, 6th May 2024'],
        ["format-date(xs:date('2024-05-06'), '[D] de [Mn] de [Y]', 'pt', (), ())", '6 de maio de 2024'],
        ["format-time(@t, '[h]:[m01] [PN]')", '11:15 PM'],
        ["empty(format-date((), '[Y]'))", 'true'],
        ["format-date(current-date(), '[Y0001]-[M01]-[D01][Z01:01t]') eq string(current-date())", 'true'],
        // The results have a type
        ['adjust-dateTime-to-timezone(@dt) eq xs:dateTime(@dt)', 'true'],
        ["timezone-from-dateTime(@dt) + xs:dayTimeDuration('PT1H')", '-PT4H'],
        ["current-date() gt xs:date('2024-01-01')", 'true'],
        ["current-date() + xs:dayTimeDuration('P1D') gt current-date()", 'true'],
        ['current-dateTime() instance of xs:dateTime', 'true'],
        ['xs:date(current-dateTime()) eq current-date()', 'true'],
        ['xs:time(current-dateTime()) eq current-time()', 'true'],
        ['timezone-from-dateTime(current-dateTime()) eq implicit-timezone()', 'true'],
    ])('%s is "%s"', async (expression, expected) => {
        expect(await evaluate(expression, version)).toBe(`[${expected}]`);
    });

    it.each([
        ["year-from-date('2024-02-30')"],
        ['year-from-date(//d)'],
        ["adjust-date-to-timezone(@d, xs:dayTimeDuration('P1D'))"],
        ["format-date(@d, '[H]')"],
        ["format-date(@d, '[yyyy]')"],
    ])('%s is an error', async (expression) => {
        await expect(evaluate(expression, version)).rejects.toThrow();
    });
});

describe('Date and time functions in a stylesheet', () => {
    afterEach(() => {
        jest.useRealTimers();
    });

    it('work in predicates, for each item, and in patterns', async () => {
        const result = await transform(
            '<xsl:for-each select="d[day-from-date(.) = 29]">[<xsl:value-of select="."/>]</xsl:for-each>' +
            '<xsl:apply-templates select="d"/>',
            '2.0',
            '<xsl:template match="d[month-from-date(.) = 1]">January</xsl:template><xsl:template match="d"/>'
        );
        expect(result).toBe('[2024-02-29]January');
    });

    it('can be passed as functions in XSLT 3.0', async () => {
        expect(await evaluate("string-join(for-each(//d, day-from-date#1) ! string(.), ' ')", '3.0')).toBe('[31 29]');
    });

    it('the current time is the one of the start, and is the same during the transformation', async () => {
        jest.useFakeTimers({ now: new Date('2024-05-06T12:00:00Z'), doNotFake: ['nextTick', 'setImmediate', 'queueMicrotask'] });
        const log = jest.spyOn(console, 'log').mockImplementation(() => {
            jest.setSystemTime(new Date('2025-01-01T00:00:00Z'));
        });
        try {
            const time = "<xsl:value-of select=\"adjust-dateTime-to-timezone(current-dateTime(), xs:dayTimeDuration('PT0S'))\"/>";
            const declarations = `<xsl:function name="f:now">${time}</xsl:function>`;
            const message = '<xsl:message>later</xsl:message>';
            const result = await transform(
                `[${time}]${message}[${time}]<xsl:for-each select="d">[${time}]</xsl:for-each>[<xsl:value-of select="f:now()"/>]`,
                '2.0',
                declarations
            );
            expect(Date.now()).toBe(new Date('2025-01-01T00:00:00Z').getTime());
            expect(result).toBe('[2024-05-06T12:00:00Z]'.repeat(5));
        } finally {
            log.mockRestore();
        }
    });
});

describe.each(['2.0', '3.0'])('string, sequence and document functions in XSLT %s', (version) => {
    const loadDocument = (uri: string) => {
        if (uri === 'broken.xml') {
            throw new Error('Broken');
        }
        return uri === 'a.xml' ? new XmlParser().xmlParse('<a><b/></a>') : null;
    };
    const run = async (expression: string, options = {}) => {
        const xmlParser = new XmlParser();
        return new Xslt({ documentLoader: loadDocument, ...options }).xsltProcess(
            xmlParser.xmlParse('<r><i k="a">1</i><i k="b">2</i><i k="a">1<!--c--></i></r>'),
            xmlParser.xmlParse(
                `<xsl:stylesheet version="${version}" xmlns:xsl="http://www.w3.org/1999/XSL/Transform">` +
                `<xsl:template match="/">[<xsl:value-of select="${expression}"/>]</xsl:template></xsl:stylesheet>`
            )
        );
    };

    it.each([
        ['codepoints-to-string((72, 105))', 'Hi'],
        ["string-to-codepoints('Hi')", '72 105'],
        ["compare(/r/i[1], '2')", '-1'],
        ["string-length(normalize-unicode('e\u0301'))", '1'],
        ["index-of(/r/i, '1')", '1 3'],
        ['deep-equal(/r/i[1], /r/i[2])', 'false'],
        ['deep-equal(/r/i[1], /r/i[3])', 'true'],
        ["name(doc('a.xml')/a/b)", 'b'],
        ["name(fn:doc('a.xml')/a/b)", 'b'],
        ["doc('a.xml') is document('a.xml')", 'true'],
        ["local-name(doc('')/*)", 'stylesheet'],
        ['count(doc(()))', '0'],
        ["doc-available('a.xml'), doc-available('b.xml'), doc-available('broken.xml')", 'true false false'],
    ])('%s is "%s"', async (expression, expected) => {
        expect(await run(expression)).toBe(`[${expected}]`);
    });

    it('doc() and error() stop the transformation', async () => {
        await expect(run("doc('b.xml')")).rejects.toThrow('FODC0002');
        await expect(run("error((), 'Broken')")).rejects.toThrow('FOER0000: Broken');
    });

    it('loads each document once', async () => {
        const documentLoader = jest.fn(loadDocument);
        await run("doc-available('a.xml'), doc('a.xml'), document('a.xml')", { documentLoader });
        expect(documentLoader).toHaveBeenCalledTimes(1);
    });

    it('collection() uses the collectionLoader', async () => {
        const nodes = ['<x>1</x>', '<x>2</x>'].map((text) => new XmlParser().xmlParse(text));
        const collectionLoader = jest.fn((uri?: string) => (uri === undefined || uri === 'c' ? nodes : null));
        expect(await run('collection()/x, count(collection() | collection())', { collectionLoader })).toBe('[1 2 2]');
        expect(collectionLoader).toHaveBeenCalledTimes(1);
        expect(await run("collection('c')/x", { collectionLoader })).toBe('[1 2]');
        await expect(run("collection('d')", { collectionLoader })).rejects.toThrow('FODC0002');
        await expect(run('collection()')).rejects.toThrow('FODC0002');
    });
});

describe('dateTime()', () => {
    it.each([
        ["dateTime(xs:date('2024-02-29'), xs:time('10:20:30.5'))", '2024-02-29T10:20:30.5'],
        // The time zone may come from any of them.
        ["dateTime(xs:date('2024-02-29Z'), xs:time('10:20:30'))", '2024-02-29T10:20:30Z'],
        ["dateTime(xs:date('2024-02-29'), xs:time('10:20:30-05:00'))", '2024-02-29T10:20:30-05:00'],
        ['dateTime(@d, @t)', '2024-05-06T23:15:05.5-05:00'],
        ["count(dateTime((), xs:time('10:20:30')))", '0'],
    ])('%s is "%s"', async (expression, expected) => {
        expect(await evaluate(expression)).toBe(`[${expected}]`);
    });

    it('fails with two time zones', async () => {
        await expect(evaluate("dateTime(xs:date('2024-02-29Z'), xs:time('10:20:30+01:00'))")).rejects.toThrow('FORG0008');
    });
});

describe('idref()', () => {
    const document = `<!DOCTYPE r [<!ATTLIST i id ID #IMPLIED to IDREFS #IMPLIED one IDREF #IMPLIED>]>
        <r><i id="a" to="b c"/><i id="b" one="a"/><i id="c" to="a b"/><j to="a"/></r>`;

    it.each([
        // `to` is not declared in `j`.
        ["idref('a')/../@id", 'b c'],
        ["idref('a')/name()", 'one to'],
        ["idref(('b', 'c'))/../@id", 'a c'],
        ["count(idref('z'))", '0'],
        ["count(id('a')/idref(@id))", '2'],
        ["count(idref('a', /r/j))", '2'],
    ])('%s is "%s"', async (expression, expected) => {
        const xmlParser = new XmlParser();
        const result = await new Xslt().xsltProcess(
            xmlParser.xmlParse(document),
            xmlParser.xmlParse(
                '<xsl:stylesheet version="2.0" xmlns:xsl="http://www.w3.org/1999/XSL/Transform"><xsl:template match="/">' +
                `[<xsl:value-of select="${expression}"/>]</xsl:template></xsl:stylesheet>`
            )
        );
        expect(result).toBe(`[${expected}]`);
    });
});

describe('type-available()', () => {
    it.each([
        ["type-available('xs:integer')", 'true'],
        ["type-available('xs:anyType')", 'true'],
        ["type-available('Q{http://www.w3.org/2001/XMLSchema}date')", 'true'],
        ["type-available('xs:nope')", 'false'],
        ["type-available('integer')", 'false'],
        ["type-available('f:integer')", 'false'],
    ])('%s is %s', async (expression, expected) => {
        expect(await evaluate(expression)).toBe(`[${expected}]`);
    });

    it('uses the prefixes declared around it', async () => {
        const content = '<a xmlns:z="http://www.w3.org/2001/XMLSchema"><xsl:value-of select="type-available(\'z:int\')"/></a>';
        expect(await transform(content)).toContain('true');
    });

    it('fails with a name that is not valid', async () => {
        await expect(evaluate("type-available('a b')")).rejects.toThrow('XTDE1428');
        await expect(evaluate("type-available('z:int')")).rejects.toThrow('XTDE1428');
    });
});

describe('unparsed-text(), static-base-uri() and resolve-uri()', () => {
    const base = 'http://example.com/s';
    const texts: { [uri: string]: string } = {
        [`${base}/a.txt`]: '\uFEFFmain',
        [`${base}/sub/a.txt`]: 'sub',
        [`${base}/lib/a.txt`]: 'lib',
        [`${base}/invalid.txt`]: 'a\u0001',
        [`${base}/emoji.txt`]: '\u{1F600}',
        'a.txt': 'unresolved'
    };
    const loadText = (uri: string) => {
        if (uri.endsWith('broken.txt')) {
            throw new Error('Connection lost');
        }
        return texts[uri] ?? null;
    };
    const stylesheet = (content: string) =>
        `<xsl:stylesheet version="2.0" xmlns:xsl="http://www.w3.org/1999/XSL/Transform" xmlns:f="urn:f">${content}</xsl:stylesheet>`;
    const run = async (content: string, options = {}, imported = '') => {
        const xmlParser = new XmlParser();
        return new Xslt({
            stylesheetUri: `${base}/main.xsl`,
            textLoader: loadText,
            fetchFunction: async () => stylesheet(imported),
            ...options
        }).xsltProcess(
            xmlParser.xmlParse('<r/>'),
            xmlParser.xmlParse(stylesheet(
                `${imported ? '<xsl:import href="lib/i.xsl"/>' : ''}<xsl:output method="text"/>` +
                `<xsl:template match="/">${content}</xsl:template>`
            ))
        );
    };
    const valueOf = (expression: string, options = {}) => run(`<xsl:value-of select="${expression}"/>`, options);

    it.each([
        ["unparsed-text('a.txt')", 'main'],
        ["string-length(unparsed-text('a.txt'))", '4'],
        [`unparsed-text('${base}/sub/a.txt', 'utf-8')`, 'sub'],
        ["unparsed-text('emoji.txt')", '\u{1F600}'],
        ['count(unparsed-text(()))', '0'],
        ["unparsed-text-available('a.txt'), unparsed-text-available(())", 'true false'],
        ["unparsed-text-available('no.txt'), unparsed-text-available('broken.txt')", 'false false'],
        ["unparsed-text-available('invalid.txt'), unparsed-text-available('a.txt#x')", 'false false'],
        ['static-base-uri()', `${base}/main.xsl`],
        ["resolve-uri('sub/a.txt')", `${base}/sub/a.txt`],
        ["resolve-uri('a.txt', 'http://example.org/')", 'http://example.org/a.txt'],
    ])('%s is "%s"', async (expression, expected) => {
        expect(await valueOf(expression)).toBe(expected);
    });

    it.each([
        ['no.txt', 'is not available'],
        ['broken.txt', 'Connection lost'],
        ['invalid.txt', 'characters that XML does not allow'],
        ['a.txt#x', 'fragment identifier'],
    ])('unparsed-text() fails with %s', async (uri, message) => {
        await expect(valueOf(`unparsed-text('${uri}')`)).rejects.toThrow('FOUT1170');
        await expect(valueOf(`unparsed-text('${uri}')`)).rejects.toThrow(message);
    });

    it('gives the URI as it is written if the location of the stylesheet is not known', async () => {
        const options = { stylesheetUri: undefined };
        expect(await valueOf("unparsed-text('a.txt'), count(static-base-uri())", options)).toBe('unresolved 0');
    });

    it('is not available without a loader', async () => {
        expect(await valueOf("unparsed-text-available('a.txt')", { textLoader: undefined })).toBe('false');
    });

    it('loads each text once for each encoding', async () => {
        const textLoader = jest.fn(loadText);
        await valueOf(
            "unparsed-text-available('a.txt'), unparsed-text('a.txt'), unparsed-text('a.txt', 'latin1')",
            { textLoader }
        );
        expect(textLoader.mock.calls).toEqual([[`${base}/a.txt`, undefined], [`${base}/a.txt`, 'latin1']]);
    });

    it('resolve URIs against xml:base', async () => {
        const read = '<xsl:value-of select="unparsed-text(\'a.txt\')"/>';
        expect(await run(`<a xml:base="sub/">${read}</a>-${read}`)).toBe('sub-main');
    });

    it('resolve URIs against the module that has the expression', async () => {
        const content = '<xsl:call-template name="t"/>-<xsl:value-of select="f:f()"/>-<xsl:value-of select="$v"/>-' +
            '<xsl:value-of select="unparsed-text(\'a.txt\')"/>';
        const imported = '<xsl:variable name="v" select="static-base-uri()"/>' +
            '<xsl:function name="f:f"><xsl:sequence select="unparsed-text(\'a.txt\')"/></xsl:function>' +
            '<xsl:template name="t"><xsl:value-of select="unparsed-text(\'a.txt\')"/></xsl:template>';
        expect(await run(content, {}, imported)).toBe(`lib-lib-${base}/lib/i.xsl-main`);
    });
});

describe.each(['2.0', '3.0'])('Regular expressions in XSLT %s', (version) => {
    it.each([
        ["matches('ABC', 'b', 'i')", 'true'],
        ["matches('a-1.b', '^\\i\\c*$')", 'true'],
        ["matches('1a', '^\\i\\c*$')", 'false'],
        ["replace('a1b22', '[\\p{Nd}-[2]]', '#')", 'a#b22'],
        ["replace('2024-05-06', '(\\d+)-(\\d+)-(\\d+)', '$3/$2/$1')", '06/05/2024'],
        ["count(tokenize(',a,,b', ','))", '4'],
        ["string-join(tokenize(' a  b '), '|')", 'a|b'],
        ["replace(d[1], '-', '')", '20240131'],
    ])('%s is "%s"', async (expression, expected) => {
        expect(await evaluate(expression, version)).toBe(`[${expected}]`);
    });

    it('fail with the code of the error', async () => {
        await expect(evaluate("matches('a', '(')", version)).rejects.toThrow('FORX0002');
        await expect(evaluate("matches('a', 'a', 'z')", version)).rejects.toThrow('FORX0001');
    });
});

describe('element-available()', () => {
    it.each([
        ['xsl:for-each-group', 'true'],
        ['xsl:try', 'true'],
        ['xsl:template', 'true'],
        ['xsl:source-document', 'false'],
        ['f:if', 'false'],
        ['if', 'false'],
        ['z:if', 'false'],
        ['Q{http://www.w3.org/1999/XSL/Transform}if', 'true'],
    ])('%s is %s', async (name, expected) => {
        expect(await evaluate(`element-available('${name}')`)).toBe(`[${expected}]`);
    });

    it('uses the namespaces declared around it', async () => {
        const uri = 'http://www.w3.org/1999/XSL/Transform';
        expect(await transform(
            `<a xmlns:t="${uri}"><xsl:value-of select="element-available('t:if')"/></a>`
        )).toContain('true');
        expect(await transform(
            `<a xmlns="${uri}x" xmlns:xsl="${uri}"><xsl:value-of select="element-available('if')"/></a>`
        )).toContain('false');
    });
});

describe('function-available()', () => {
    const declarations = '<xsl:function name="f:one"><xsl:param name="a"/><xsl:sequence select="$a"/></xsl:function>';
    const isAvailable = (args: string, version = '2.0') =>
        transform(`<xsl:value-of select="function-available(${args})"/>`, version, declarations);

    it.each([
        ["'matches'", 'true'],
        ["'fn:matches', 3", 'true'],
        ["'matches', 4", 'false'],
        ["'substring-before'", 'true'],
        ["'current-group'", 'true'],
        ["'unparsed-text', 2", 'true'],
        ["'key', 1", 'false'],
        ["'xs:date', 1", 'true'],
        ["'f:one'", 'true'],
        ["'f:one', 1", 'true'],
        ["'f:one', 2", 'false'],
        ["'f:two'", 'false'],
        ["'nope'", 'false'],
    ])('%s is %s', async (args, expected) => {
        expect(await isAvailable(args)).toBe(expected);
    });

    it('depends on the version for the functions of XSLT 3.0', async () => {
        expect(await isAvailable("'xml-to-json'", '2.0')).toBe('false');
        expect(await isAvailable("'xml-to-json'", '3.0')).toBe('true');
    });
});

describe('QNames and namespaces in scope', () => {
    const source = '<p:r xmlns:p="urn:p" xmlns="urn:d"><p:e at="p:v"/><q xmlns:p="urn:p2"/></p:r>';
    const stylesheet = (declarations: string, namespaces = 'xmlns:a="urn:p"') =>
        `<xsl:stylesheet version="2.0" xmlns:xsl="http://www.w3.org/1999/XSL/Transform" xmlns:xs="http://www.w3.org/2001/XMLSchema" ${namespaces}>` +
        `${declarations}</xsl:stylesheet>`;
    const run = async (main: string, imported = '') => {
        const xmlParser = new XmlParser();
        return new Xslt({ fetchFunction: async () => imported }).xsltProcess(
            xmlParser.xmlParse(source),
            xmlParser.xmlParse(stylesheet(main))
        );
    };
    const inTemplate = (content: string) =>
        run(`<xsl:output method="text"/><xsl:template match="/">${content}</xsl:template>`);
    const valueOf = (expression: string) => `<xsl:value-of select="${expression}"/>`;

    it.each([
        ["QName('urn:p', 'b:x') eq xs:QName('a:x')", 'true'],
        ["resolve-QName(/a:r/a:e/@at, /a:r/a:e) eq xs:QName('a:v')", 'true'],
        ["namespace-uri-from-QName(resolve-QName('p:x', /a:r/*[2]))", 'urn:p2'],
        ["namespace-uri-from-QName(resolve-QName('x', /a:r/a:e))", 'urn:d'],
        ["node-name(/*) eq xs:QName('a:r')", 'true'],
        ['node-name(/*)', 'p:r'],
        ['in-scope-prefixes(/a:r/a:e)', 'xml p '],
        ["'z:x' castable as xs:QName", 'false'],
    ])('%s is "%s"', async (expression, expected) => {
        expect(await inTemplate(valueOf(expression))).toBe(expected);
    });

    it('an unknown prefix is an error', async () => {
        await expect(inTemplate(valueOf("xs:QName('z:x')"))).rejects.toThrow('FONS0004');
    });

    it('expressions use the prefixes declared around them', async () => {
        const content =
            `<o xmlns:n="urn:p">${valueOf("xs:QName('n:x') eq xs:QName('a:x')")},${valueOf('count(/n:r/n:e)')}</o>,` +
            `<i xmlns:a="urn:z">${valueOf('count(/a:r)')}</i>,${valueOf('count(/a:r)')}`;
        expect(await inTemplate(content)).toBe('true,1,0,1');
    });

    it('each module uses its own prefixes, also in patterns', async () => {
        const main = '<xsl:import href="b.xsl"/><xsl:output method="text"/>' +
            '<xsl:template match="/"><xsl:apply-templates select="a:r"/></xsl:template>' +
            '<xsl:template match="a:e[@at]">main</xsl:template>';
        const imported = stylesheet(
            '<xsl:template match="a:r[1]" priority="9">wrong</xsl:template>' +
            '<xsl:template match="b:r[1]">imported <xsl:value-of select="count(a:e)"/> <xsl:apply-templates select="b:e"/></xsl:template>',
            'xmlns:a="urn:other" xmlns:b="urn:p"'
        );
        expect(await run(main, imported)).toBe('imported 0main');
    });
});

describe('URIs of documents and nodes', () => {
    const base = 'https://example.com/styles';
    const documents: { [uri: string]: string } = {
        [`${base}/a.xml`]: '<d n="main"><ref>b.xml</ref></d>',
        [`${base}/b.xml`]: '<d n="main b"/>',
        [`${base}/lib/a.xml`]: '<d n="lib"/>',
        [`${base}/sub/a.xml`]: '<d n="sub"/>',
        'https://example.com/data/a.xml': '<d n="data"/>',
        'https://example.com/data/b.xml': '<d n="data b"/>',
        'https://example.com/data/other/b.xml': '<d n="other b"/>',
        'a.xml': '<d n="as written"/>',
        'b.xml': '<d n="b as written"/>'
    };
    const loadDocument = (uri: string) => (documents[uri] ? new XmlParser().xmlParse(documents[uri]) : null);
    const stylesheet = (content: string) =>
        `<xsl:stylesheet version="2.0" xmlns:xsl="http://www.w3.org/1999/XSL/Transform" xmlns:fn="http://www.w3.org/2005/xpath-functions">${content}</xsl:stylesheet>`;
    const run = async (content: string, options = {}, imported = '', documentUri = 'https://example.com/data/r.xml') => {
        const xmlParser = new XmlParser();
        return new Xslt({
            stylesheetUri: `${base}/main.xsl`,
            documentLoader: loadDocument,
            fetchFunction: async () => stylesheet(imported),
            ...options
        }).xsltProcess(
            xmlParser.xmlParse('<r><u>a.xml</u><u>b.xml</u><u xml:base="other/">b.xml</u><e/></r>', documentUri),
            xmlParser.xmlParse(stylesheet(
                `${imported ? '<xsl:import href="lib/i.xsl"/>' : ''}<xsl:output method="text"/>` +
                `<xsl:template match="/">${content}</xsl:template>`
            ))
        );
    };
    const valueOf = (expression: string, options = {}, documentUri?: string) =>
        run(`<xsl:value-of select="${expression}" separator="|"/>`, options, '', documentUri);

    it.each([
        // A string is relative to the stylesheet
        ["document('a.xml')/d/@n", 'main'],
        ["doc('a.xml')/d/@n", 'main'],
        ["doc('../data/a.xml')/d/@n", 'data'],
        ["doc('https://example.com/data/a.xml')/d/@n", 'data'],
        ["doc-available('a.xml'), doc-available('c.xml')", 'true|false'],
        ["doc('a.xml') is doc('sub/../a.xml')", 'true'],
        ["document(('a.xml', 'b.xml', 'a.xml', 'c.xml'))/d/@n", 'main|main b'],
        // A node is relative to its document and to xml:base
        ['document(/r/u[1])/d/@n', 'data'],
        ['document(/r/u)/d/@n', 'data|data b|other b'],
        ["document(document('a.xml')/d/ref)/d/@n", 'main b'],
        ['doc(/r/u[1])/d/@n', 'main'],
        // The second argument of document()
        ["document('a.xml', /)/d/@n", 'data'],
        ["document('b.xml', /r/u[3])/d/@n", 'other b'],
        ["document(/r/u[1], document(''))/d/@n", 'main'],
        ["name(document('', /)/*)", 'r'],
        ['name(document(/r/e)/*)', 'r'],
        ["local-name(document('')/*)", 'stylesheet'],
    ])('%s is "%s"', async (expression, expected) => {
        expect(await valueOf(expression)).toBe(expected);
    });

    it('are given as they are written if the location is not known', async () => {
        const options = { stylesheetUri: undefined };
        expect(await valueOf("doc('a.xml')/d/@n", options)).toBe('as written');
        expect(await valueOf('document(/r/u[2])/d/@n', options, null as any)).toBe('b as written');
    });

    it('are resolved against xml:base in the stylesheet', async () => {
        const read = '<xsl:value-of select="doc(\'a.xml\')/d/@n"/>';
        expect(await run(`<a xml:base="sub/">${read}</a>-${read}`)).toBe('sub-main');
    });

    it('are resolved against the module that has the expression', async () => {
        const read = '<xsl:value-of select="doc(\'a.xml\')/d/@n, count(document(\'\')//xsl:template)"/>';
        const imported = `<xsl:template name="t">${read}</xsl:template><xsl:template name="u"/>`;
        expect(await run(`<xsl:call-template name="t"/>-${read}`, {}, imported)).toBe('lib 2-main 1');
    });

    it.each([
        ['<xsl:variable name="v">a.xml</xsl:variable>', '$v'],
        ['<xsl:variable name="v"><u>a.xml</u></xsl:variable>', '$v/u'],
        ['<xsl:variable name="v" as="element()"><u>a.xml</u></xsl:variable>', '$v'],
    ])('are resolved against the stylesheet in the content of a variable: %s', async (variable, expression) => {
        const read = `${variable}<xsl:value-of select="document(${expression})/d/@n"/>`;
        expect(await run(read)).toBe('main');
        expect(await run('<xsl:call-template name="t"/>', {}, `<xsl:template name="t">${read}</xsl:template>`)).toBe('lib');
    });

    it('are resolved for the collectionLoader, except the default collection', async () => {
        const collectionLoader = jest.fn((): any[] => []);
        await valueOf("count(collection('c')), count(collection()), count(collection('sub/../c'))", { collectionLoader });
        expect(collectionLoader.mock.calls).toEqual([[`${base}/c`], [undefined]]);
    });

    it.each([
        // The source document
        ['base-uri(/)', 'https://example.com/data/r.xml'],
        ['base-uri()', 'https://example.com/data/r.xml'],
        ['/r/u[1]/base-uri()', 'https://example.com/data/r.xml'],
        ['/r/u[3]/base-uri()', 'https://example.com/data/other/'],
        ['base-uri(/r/u[3]/text()), base-uri(/r/u[3]/@*)', 'https://example.com/data/other/|https://example.com/data/other/'],
        ['document-uri(/)', 'https://example.com/data/r.xml'],
        ['fn:document-uri(/)', 'https://example.com/data/r.xml'],
        ['count(document-uri(/r))', '0'],
        ['count(base-uri(())), count(document-uri(()))', '0|0'],
        ['count(base-uri(/r/namespace::xml))', '0'],
        // Loaded documents, and the stylesheet
        ["base-uri(doc('a.xml')/d)", `${base}/a.xml`],
        ["document-uri(doc('sub/../a.xml'))", `${base}/a.xml`],
        ["doc(document-uri(doc('a.xml'))) is doc('a.xml')", 'true'],
        ["document-uri(document(''))", `${base}/main.xsl`],
        ["function-available('base-uri', 0), function-available('document-uri', 1)", 'true|true'],
    ])('%s is "%s"', async (expression, expected) => {
        expect(await valueOf(expression)).toBe(expected);
    });

    it('base-uri() and document-uri() give nothing if the location is not known', async () => {
        const expression = "count(base-uri(/r)), count(document-uri(/)), count(base-uri(document('')))";
        expect(await valueOf(expression, { stylesheetUri: undefined }, null as any)).toBe('0|0|0');
    });

    it('base-uri() of a temporary tree is the one of the stylesheet, and document-uri() gives nothing', async () => {
        const read = '<xsl:variable name="v"><u/><u xml:base="x/"/></xsl:variable>' +
            '<xsl:value-of select="$v/u/base-uri(), count(document-uri($v))"/>';
        expect(await run(read)).toBe(`${base}/main.xsl ${base}/x/ 0`);
        expect(await run(`<a xml:base="sub/">${read}</a>`)).toBe(`${base}/sub/ ${base}/sub/x/ 0`);
    });

    it.each(['base-uri', 'document-uri'])('%s() fails with an item that is not a node', async (name) => {
        await expect(valueOf(`${name}('a')`)).rejects.toThrow('XPTY0004');
        await expect(run(`<xsl:for-each select="1"><xsl:value-of select="${name}()"/></xsl:for-each>`)).rejects.toThrow('XPTY0004');
    });
});
