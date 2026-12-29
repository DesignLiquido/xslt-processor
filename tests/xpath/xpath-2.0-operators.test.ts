import { Xslt } from '../../src/xslt';
import { XmlParser } from '../../src/dom';

const xml = '<r><i k="b">2</i><i k="a">10</i><i>1</i><except>5</except><is>6</is><n>x</n></r>';

async function evaluate(expression: string, version = '2.0') {
    const xmlParser = new XmlParser();
    const stylesheet =
        `<xsl:stylesheet version="${version}" xmlns:xsl="http://www.w3.org/1999/XSL/Transform" ` +
        'xmlns:xs="http://www.w3.org/2001/XMLSchema" exclude-result-prefixes="xs">' +
        `<xsl:template match="/">[<xsl:value-of select="${expression}"/>]</xsl:template></xsl:stylesheet>`;
    return await new Xslt().xsltProcess(xmlParser.xmlParse(xml), xmlParser.xmlParse(stylesheet));
}

describe.each(['2.0', '3.0'])('XPath 2.0 operators in XSLT %s', (version) => {
    it.each([
        // idiv
        ['7 idiv 2', '3'],
        ['-7 idiv 2', '-3'],
        ['1 + 7 idiv 2', '4'],
        ['//i[2] idiv 3', '3'],
        ['//missing idiv 3', ''],
        // is
        ['//i[1] is //i[1]', 'true'],
        ['//i[1] is //i[2]', 'false'],
        ["//i[@k = 'a'] is /r/i[2]", 'true'],
        ['//i[1]/@k is //i[1]/@k', 'true'],
        ['//missing is //i[1]', ''],
        ["if (//missing is //i[1]) then 'y' else 'n'", 'n'],
        // intersect, except and union
        ['//i intersect //i[@k]', '2 10'],
        ['//i except //i[@k]', '1'],
        ['count(//i except //i)', '0'],
        ['count(//i intersect //n)', '0'],
        ['(//i[3], //i[1]) except //n', '2 1'],
        ['count(//i/@* except //i[1]/@k)', '1'],
        ['count(//n | //i except //i[1])', '3'],
        ['count(//n union //i intersect //i[1])', '2'],
        ['//i[1] union //n', '2 x'],
        // cast as
        ["'5' cast as xs:integer + 1", '6'],
        ["'5' cast as xs:integer * 2", '10'],
        ['//i[2] cast as xs:integer', '10'],
        ["'true' cast as xs:boolean", 'true'],
        ['2 cast as xs:boolean', 'true'],
        ['-1 cast as xs:boolean', 'true'],
        ['0 cast as xs:boolean', 'false'],
        ["number('x') cast as xs:boolean", 'false'],
        ['xs:boolean(0.5)', 'true'],
        ['2 castable as xs:boolean', 'true'],
        ["'2' castable as xs:boolean", 'false'],
        ['5 cast as xs:string', '5'],
        ['1.5 cast as xs:integer', '1'],
        ["('1.5' cast as xs:decimal) cast as xs:integer", '1'],
        ["'1.5' castable as xs:integer", 'false'],
        ['1.5 castable as xs:integer', 'true'],
        ['//missing cast as xs:integer?', ''],
        ['//i[1] castable as xs:integer', 'true'],
        ['//n castable as xs:integer', 'false'],
        // a leading minus or plus applies first
        ['-1 instance of xs:integer', 'true'],
        ['-1 cast as xs:string', '-1'],
        ['-//i[1] cast as xs:string', '-2'],
        ['-//i[1] * -3', '6'],
        ['5 - -//i[1]', '7'],
        ['+//i[2]', '10'],
        ['-(//i[1] | //missing)', '-2'],
        // the context item in a predicate
        ['(1 to 5)[. &gt; 3]', '4 5'],
        // constructor functions with a node
        ['xs:integer(//i[2]) + 1', '11'],
        ['xs:string(//n)', 'x'],
        ['xs:integer(//missing)', ''],
        ['count(xs:string(//missing))', '0'],
        ['xs:integer(//missing) + 1', ''],
        ['empty(xs:integer(//missing))', 'true'],
        ["if (xs:integer(//missing) gt 1) then 'y' else 'n'", 'n'],
        ['sum((xs:integer(//missing), 2))', '2'],
        ['xs:string(//i[2]/@k)', 'a'],
        ['xs:integer(//i[2]) instance of xs:integer', 'true'],
        // xs:date
        ["xs:date('2024-05-06')", '2024-05-06'],
        ["concat('2024-05-06+05:30' cast as xs:date, '!')", '2024-05-06+05:30!'],
        ["'42' castable as xs:date", 'false'],
        ["xs:date('2024-05-06') instance of xs:date", 'true'],
        // xs:dateTime
        ["xs:dateTime('2024-05-06T10:00:00+05:30')", '2024-05-06T10:00:00+05:30'],
        ["xs:date(xs:dateTime('2024-05-06T23:30:00-05:00'))", '2024-05-06-05:00'],
        ["'2024-05-06' castable as xs:dateTime", 'false'],
        ["xs:dateTime('2024-05-06T10:00:00') instance of xs:date", 'false'],
        // xs:time
        ["xs:time('10:00:00+05:30')", '10:00:00+05:30'],
        ["(xs:time('10:00:00'), xs:time('11:00:00'))", '10:00:00 11:00:00'],
        ["xs:time(xs:dateTime('2024-05-06T23:30:00-05:00'))", '23:30:00-05:00'],
        ["'25:00:00' castable as xs:time", 'false'],
        ["xs:time('10:00:00') instance of xs:time", 'true'],
        // xs:duration, xs:QName and the gregorian types
        ["xs:duration('PT36H')", 'P1DT12H'],
        ["xs:yearMonthDuration('P13M')", 'P1Y1M'],
        ["'PT36H' cast as xs:dayTimeDuration", 'P1DT12H'],
        ["xs:dayTimeDuration('PT1H') instance of xs:duration", 'true'],
        ["xs:duration('PT1H') instance of xs:dayTimeDuration", 'false'],
        ["'P1D' castable as xs:yearMonthDuration", 'false'],
        ["(xs:gYear('2024'), xs:gMonth('--05'))", '2024 --05'],
        ["'xs:a' cast as xs:QName", 'xs:a'],
        ["namespace-uri-from-QName('xs:a' cast as xs:QName)", 'http://www.w3.org/2001/XMLSchema'],
        ["xs:gYearMonth(xs:date('2024-05-06'))", '2024-05'],
        ["xs:date('2024-05-06') instance of xs:gYear", 'false'],
        // names are not reserved
        ['//except', '5'],
        ['//except except //is', '5'],
        ['//is is //is', 'true'],
    ])('%s is "%s"', async (expression, expected) => {
        expect(await evaluate(expression, version)).toBe(`[${expected}]`);
    });

    it.each([
        ['1 idiv 0', 'Division by zero'],
        ["'x' idiv 2", 'Cannot calculate NaN idiv 2'],
        ['//i is //i[1]', 'a single node'],
        ['1 is 2', 'requires node operands'],
        ['(1, 2) except 1', 'requires sequences of nodes'],
        ['(1, 2) intersect 1', 'requires sequences of nodes'],
        ["'1.5' cast as xs:integer", 'Cannot cast "1.5" to xs:integer'],
        ["xs:integer('1.5')", 'Cannot cast'],
        ['xs:integer(//n)', 'Cannot cast "x" to xs:integer'],
        ['xs:integer(//i)', 'sequence of 3 items'],
        ["'2' cast as xs:boolean", 'Cannot cast "2" to xs:boolean'],
        ["xs:time('10:00:00') = xs:date('2024-05-06')", 'a date and a time'],
        ["xs:time('10:00:00') eq xs:date('2024-05-06')", 'time and date'],
        ["xs:gYear('2024') lt xs:gYear('2025')", 'values with an order'],
        ["xs:duration('P1D') &lt; xs:duration('P2D')", 'values with an order'],
        ["xs:yearMonthDuration('P1M') lt xs:dayTimeDuration('P31D')", 'values with an order'],
        ["xs:duration('P1Y') = xs:gYear('2024')", 'expected xs:duration, got xs:gYear'],
        ['//n cast as xs:integer', 'Cannot cast "x" to xs:integer'],
        ['//i cast as xs:integer', 'expected a single item, got 3 items'],
        ['//missing cast as xs:integer', 'expected a single item, got an empty sequence'],
        ['1 cast as xs:nothing', 'Unknown atomic type: xs:nothing'],
    ])('%s is an error', async (expression, message) => {
        await expect(evaluate(expression, version)).rejects.toThrow(message);
    });
});

describe('Arithmetic with dates, times and durations', () => {
    describe.each(['2.0', '3.0'])('XSLT %s', (version) => {
        it.each([
            ["xs:date('2024-05-06') + xs:dayTimeDuration('P1D')", '2024-05-07'],
            ["xs:dayTimeDuration('PT36H') + xs:date('2024-05-06Z')", '2024-05-07Z'],
            ["xs:date('2024-03-01') - xs:dayTimeDuration('P1D')", '2024-02-29'],
            ["xs:date('2024-05-06') - xs:dayTimeDuration('PT1S')", '2024-05-05'],
            ["xs:date('2024-01-31') + xs:yearMonthDuration('P1M')", '2024-02-29'],
            ["xs:date('2024-02-29') - xs:yearMonthDuration('P1Y')", '2023-02-28'],
            ["xs:date('2024-01-15') - xs:yearMonthDuration('P1M')", '2023-12-15'],
            ["xs:dateTime('2024-12-31T23:59:59.5+05:30') + xs:dayTimeDuration('PT0.6S')", '2025-01-01T00:00:00.1+05:30'],
            ["xs:dateTime('2024-01-31T10:00:00') + xs:yearMonthDuration('P13M')", '2025-02-28T10:00:00'],
            ["xs:time('23:30:00Z') + xs:dayTimeDuration('PT1H')", '00:30:00Z'],
            ["xs:time('00:30:00') - xs:dayTimeDuration('P1DT1H')", '23:30:00'],
            ["xs:date('2024-05-06') - xs:date('2024-05-01')", 'P5D'],
            ["xs:date('2024-12-01') - xs:date('2024-01-01')", 'P335D'],
            ["xs:date('2024-05-01') - xs:date('2024-05-06')", '-P5D'],
            ["xs:date('2024-05-06Z') - xs:date('2024-05-06+05:00')", 'PT5H'],
            ["xs:dateTime('2024-05-06T10:00:00.3') - xs:dateTime('2024-05-05T09:59:00.1')", 'P1DT1M0.2S'],
            ["xs:time('10:00:00') - xs:time('11:30:00')", '-PT1H30M'],
            ["xs:dayTimeDuration('PT45M') + xs:dayTimeDuration('PT30M')", 'PT1H15M'],
            ["xs:yearMonthDuration('P1Y') - xs:yearMonthDuration('P18M')", '-P6M'],
            ["xs:dayTimeDuration('PT1H') * 1.5", 'PT1H30M'],
            ["2 * xs:yearMonthDuration('P7M')", 'P1Y2M'],
            ["xs:yearMonthDuration('P3M') div 2", 'P2M'],
            ["xs:dayTimeDuration('P1D') div xs:dayTimeDuration('PT6H')", '4'],
            ["xs:date('2024-05-06') + 2 * xs:dayTimeDuration('P1D')", '2024-05-08'],
            ["xs:date('2024-05-06') + xs:dayTimeDuration('P1D') eq xs:date('2024-05-07')", 'true'],
            ["(xs:date('2024-05-06') - xs:date('2024-05-01')) instance of xs:dayTimeDuration", 'true'],
            ["(xs:date('2024-05-06') - xs:date('2024-05-01')) div xs:dayTimeDuration('P1D')", '5'],
            ["xs:date('2024-05-06') + xs:dayTimeDuration(//missing)", ''],
            ["xs:dayTimeDuration('PT1H') * //i[1]", 'PT2H'],
        ])('%s is "%s"', async (expression, expected) => {
            expect(await evaluate(expression, version)).toBe(`[${expected}]`);
        });

        it.each([
            ["xs:date('2024-05-06') + 1", 'xs:date and number'],
            ["xs:date('2024-05-06') + xs:date('2024-05-06')", 'xs:date and xs:date'],
            ["xs:date('2024-05-06') - xs:dateTime('2024-05-06T10:00:00')", 'xs:date and xs:dateTime'],
            ["xs:dayTimeDuration('P1D') - xs:date('2024-05-06')", 'xs:dayTimeDuration and xs:date'],
            ["xs:time('10:00:00') + xs:yearMonthDuration('P1M')", 'xs:time and xs:yearMonthDuration'],
            ["xs:date('2024-05-06') + xs:duration('P1D')", 'xs:date and xs:duration'],
            ["xs:dayTimeDuration('P1D') + xs:yearMonthDuration('P1M')", 'xs:dayTimeDuration and xs:yearMonthDuration'],
            ["xs:dayTimeDuration('P1D') idiv 2", 'xs:dayTimeDuration and number'],
            ["xs:gYear('2024') + 1", 'xs:gYear and number'],
            ["xs:dayTimeDuration('P1D') div 0", 'FODT0002'],
            ["xs:dayTimeDuration('P1D') * number('x')", 'FOCA0005'],
            ["xs:dayTimeDuration('P1D') div xs:dayTimeDuration('PT0S')", 'Division by zero'],
            ["-xs:dayTimeDuration('P1D')", 'expected a number'],
        ])('%s is an error', async (expression, message) => {
            await expect(evaluate(expression, version)).rejects.toThrow(message);
        });
    });
});

describe('Aggregate functions', () => {
    describe.each(['2.0', '3.0'])('XSLT %s', (version) => {
        it.each([
            ["max((xs:date('2024-05-01'), xs:date('2024-05-03')))", '2024-05-03'],
            ["min((xs:dateTime('2024-05-01T10:00:00Z'), xs:dateTime('2024-05-01T11:00:00+05:00')))", '2024-05-01T11:00:00+05:00'],
            ["max((xs:time('10:00:00'), xs:time('09:00:00')))", '10:00:00'],
            ["sum((xs:dayTimeDuration('PT20H'), xs:dayTimeDuration('PT5H')))", 'P1DT1H'],
            ["avg((xs:yearMonthDuration('P1Y'), xs:yearMonthDuration('P2Y')))", 'P1Y6M'],
            ["sum((), xs:dayTimeDuration('PT0S'))", 'PT0S'],
            ["max((xs:date('2024-05-01'), xs:date('2024-05-03'))) - xs:date('2024-05-01')", 'P2D'],
            ["distinct-values((xs:date('2024-05-01'), xs:date('2024-05-02'), xs:date('2024-05-01')))", '2024-05-01 2024-05-02'],
            ["count(distinct-values((xs:date('2024-05-01'), '2024-05-01')))", '2'],
            ['max(//i)', '10'],
            ['min(//i)', '1'],
            ['sum(//i)', '13'],
            ['avg((1, 2, 6))', '3'],
            ['sum(5)', '5'],
            ['sum(())', '0'],
            ['count(sum((), ()))', '0'],
            ["max(('b', 'c', 'a'))", 'c'],
            ["min(('b', 'c', 'a'))", 'a'],
            ['max((true(), false()))', 'true'],
            ['distinct-values((1, 2, 1))', '1 2'],
        ])('%s is "%s"', async (expression, expected) => {
            expect(await evaluate(expression, version)).toBe(`[${expected}]`);
        });

        it.each([
            ["sum((xs:date('2024-05-01'), xs:date('2024-05-03')))", 'sum() of xs:date'],
            ["max((xs:date('2024-05-01'), 1))", 'max() of xs:date and number'],
            ["min(xs:duration('P1D'))", 'min() of xs:duration'],
            ['avg(//n)', 'FORG0001: avg()'],
            ["sum((1, 'a'))", 'FORG0006: sum(): "a" is not a number'],
            ["sum((xs:dayTimeDuration('PT1H'), 1))", 'sum() of xs:dayTimeDuration and number'],
        ])('%s is an error', async (expression, message) => {
            await expect(evaluate(expression, version)).rejects.toThrow(message);
        });
    });
});

describe('Dates and times in a variable', () => {
    it.each(['2.0', '3.0'])('keeps its type in XSLT %s', async (version) => {
        const xmlParser = new XmlParser();
        const stylesheet =
            `<xsl:stylesheet version="${version}" xmlns:xsl="http://www.w3.org/1999/XSL/Transform" ` +
            'xmlns:xs="http://www.w3.org/2001/XMLSchema" exclude-result-prefixes="xs"><xsl:template match="r">' +
            '<xsl:variable name="d" select="xs:date(@d)"/>[<xsl:value-of select="$d"/>]' +
            "[<xsl:value-of select=\"$d lt xs:date('2024-05-07')\"/>][<xsl:value-of select=\"$d = @d\"/>]" +
            '</xsl:template></xsl:stylesheet>';
        const result = await new Xslt().xsltProcess(
            xmlParser.xmlParse('<r d="2024-05-06"/>'),
            xmlParser.xmlParse(stylesheet)
        );
        expect(result).toBe('[2024-05-06][true][true]');
    });

    it('works for xs:duration and xs:gYear as well', async () => {
        const xmlParser = new XmlParser();
        const stylesheet =
            '<xsl:stylesheet version="2.0" xmlns:xsl="http://www.w3.org/1999/XSL/Transform" ' +
            'xmlns:xs="http://www.w3.org/2001/XMLSchema" exclude-result-prefixes="xs"><xsl:template match="r">' +
            '<xsl:variable name="d" select="xs:duration(@d)"/><xsl:variable name="y" select="xs:gYear(@y)"/>' +
            "[<xsl:value-of select=\"$d\"/>][<xsl:value-of select=\"$y eq xs:gYear('2024')\"/>]" +
            '</xsl:template></xsl:stylesheet>';
        const result = await new Xslt().xsltProcess(
            xmlParser.xmlParse('<r d="PT90M" y="2024"/>'),
            xmlParser.xmlParse(stylesheet)
        );
        expect(result).toBe('[PT1H30M][true]');
    });

    it('works for xs:time as well', async () => {
        const xmlParser = new XmlParser();
        const stylesheet =
            '<xsl:stylesheet version="2.0" xmlns:xsl="http://www.w3.org/1999/XSL/Transform" ' +
            'xmlns:xs="http://www.w3.org/2001/XMLSchema" exclude-result-prefixes="xs"><xsl:template match="r">' +
            '<xsl:variable name="t" select="xs:time(@t)"/>[<xsl:value-of select="$t"/>]' +
            "[<xsl:value-of select=\"$t lt xs:time('10:00:01')\"/>]</xsl:template></xsl:stylesheet>";
        const result = await new Xslt().xsltProcess(
            xmlParser.xmlParse('<r t="10:00:00"/>'),
            xmlParser.xmlParse(stylesheet)
        );
        expect(result).toBe('[10:00:00][true]');
    });
});

describe('Unary operators with the XPath 3.0 operators', () => {
    it.each([
        ['-5 => abs()', '5'],
        ['//i[2] => xs:integer()', '10'],
        // (-2) ! 3 would be 3.
        ['-2 ! 3', '-3'],
        ["'a,b' => tokenize(',') ! 'x'", 'x x'],
    ])('%s is "%s"', async (expression, expected) => {
        expect(await evaluate(expression.replace('>', '&gt;'), '3.0')).toBe(`[${expected}]`);
    });
});

describe('Simple map operator in XSLT 3.0', () => {
    it.each([
        ['(1, 2) ! (. * 2)', '2 4'],
        ["('a', 'b') ! upper-case(.)", 'A B'],
        ["('1', '2') ! concat(., count(current()))", '11 21'],
        ["(1, 2) ! format-number(., '0.0')", '1.0 2.0'],
        ['(1, 2) ! //i[2]', '10 10'],
        ['//i ! (. + 1)', '3 11 2'],
        ["//i[1] ! ('x' ! .)", 'x'],
    ])('%s is "%s"', async (expression, expected) => {
        expect(await evaluate(expression, '3.0')).toBe(`[${expected}]`);
    });

    it('passes the item to key() and to stylesheet functions', async () => {
        const xmlParser = new XmlParser();
        const stylesheet =
            '<xsl:stylesheet version="3.0" xmlns:xsl="http://www.w3.org/1999/XSL/Transform" xmlns:f="urn:f" ' +
            'exclude-result-prefixes="f"><xsl:key name="k" match="i" use="@k"/>' +
            '<xsl:function name="f:double"><xsl:param name="n"/><xsl:sequence select="$n * 2"/></xsl:function>' +
            '<xsl:template match="/">[<xsl:value-of select="(1, 2) ! f:double(.)"/>]' +
            "[<xsl:value-of select=\"('a', 'b') ! key('k', .)\"/>]</xsl:template></xsl:stylesheet>";
        const result = await new Xslt().xsltProcess(xmlParser.xmlParse(xml), xmlParser.xmlParse(stylesheet));
        expect(result).toBe('[2 4][10 2]');
    });
});

describe('XPath 2.0 operators in XSLT 1.0', () => {
    it('a leading minus applies to the whole union', async () => {
        expect(await evaluate('-//i[1] | //missing', '1.0')).toBe('[-2]');
    });

    it.each(['7 idiv 2', '//i[1] is //i[1]', '//i except //n', '1 cast as xs:string'])('%s is an error', async (expression) => {
        await expect(evaluate(expression, '1.0')).rejects.toThrow('Unexpected token');
    });

    it('their names are element names', async () => {
        expect(await evaluate('//except + //is', '1.0')).toBe('[11]');
    });
});

describe.each(['2.0', '3.0'])('XPath 2.0 variables, steps and names in XSLT %s', (version) => {
    it.each([
        // Nodes in variables
        ['some $x in //i satisfies $x = 10', 'true'],
        ['every $x in //i satisfies $x &lt; 5', 'false'],
        ['for $x in //i return $x/@k', 'b a'],
        ['for $x in //i return count($x)', '1 1 1'],
        ['for $x in //i return string($x)', '2 10 1'],
        ['for $x in //i return position()', '1 1 1'],
        // Predicates after an abbreviated step
        ['/r/i/.[. &gt; 1]', '2 10'],
        ["/r/i[1]/..[self::r]/i[@k = 'a']", '10'],
    ])('%s is "%s"', async (expression, expected) => {
        expect(await evaluate(expression, version)).toBe(`[${expected}]`);
    });
});

describe.each(['2.0', '3.0'])('Types of nodes in XSLT %s', (version) => {
    const evaluateNodes = (expression: string) => {
        const xmlParser = new XmlParser();
        const stylesheet =
            `<xsl:stylesheet version="${version}" xmlns:xsl="http://www.w3.org/1999/XSL/Transform" ` +
            'xmlns:xs="http://www.w3.org/2001/XMLSchema" xmlns:q="urn:p" exclude-result-prefixes="xs q">' +
            '<xsl:template match="/"><xsl:variable name="tree"><k/></xsl:variable>' +
            '<xsl:variable name="elements" as="element()*"><k/><k/></xsl:variable>' +
            '<xsl:variable name="mixed" select="(/r/e, 5)"/>' +
            `[<xsl:value-of select="${expression}"/>]</xsl:template></xsl:stylesheet>`;
        return new Xslt().xsltProcess(
            xmlParser.xmlParse('<!--c--><r a="1"><e/><p:e xmlns:p="urn:p">t</p:e><?php x?></r>'),
            xmlParser.xmlParse(stylesheet)
        );
    };

    it.each([
        ['/ instance of document-node(element(r))', 'true'],
        ['/ instance of document-node(element(x))', 'false'],
        ['/r/@a instance of attribute(a)', 'true'],
        ['/r/* instance of element()+', 'true'],
        ['/r/* instance of element()', 'false'],
        ['/r/q:e instance of element(q:e)', 'true'],
        ['/r/q:e instance of element(e)', 'false'],
        ['/r/q:e/text() instance of text()', 'true'],
        ['/comment() instance of comment()', 'true'],
        ['/r/processing-instruction() instance of processing-instruction(php)', 'true'],
        ['/r/x instance of element()?', 'true'],
        ['$tree instance of document-node(element(k))', 'true'],
        ['count($tree/self::document-node())', '1'],
        ['$elements instance of element(k)+', 'true'],
        ['$mixed instance of element()*', 'false'],
        ['$mixed[2] instance of node()', 'false'],
        ['count(/r/*[. instance of element(q:e)])', '1'],
        ['count(/r/* treat as element()+)', '2'],
    ])('%s is "%s"', async (expression, expected) => {
        expect(await evaluateNodes(expression)).toBe(`[${expected}]`);
    });

    it('treat as is an error for other nodes', async () => {
        await expect(evaluateNodes('/r treat as attribute()')).rejects.toThrow(/XPDY0050.*the node "r"/);
    });
});
