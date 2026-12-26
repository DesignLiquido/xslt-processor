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
