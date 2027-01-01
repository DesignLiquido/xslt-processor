import { Xslt, XmlParser } from '../../src/index';

/** The attributes of `xsl:output` (XSLT 1.0 section 16). `indent` has its own file. */
describe('xsl:output', () => {
    const stylesheet = (content: string) =>
        `<xsl:stylesheet version="2.0" xmlns:xsl="http://www.w3.org/1999/XSL/Transform">${content}</xsl:stylesheet>`;

    /** Writes `result`, a literal result, with the given `xsl:output` elements. */
    const transform = async (output: string, result: string, xslt = new Xslt()) => {
        const xmlParser = new XmlParser();
        return xslt.xsltProcess(
            xmlParser.xmlParse('<r/>'),
            xmlParser.xmlParse(stylesheet(`${output}<xsl:template match="/">${result}</xsl:template>`))
        );
    };

    describe('XML declaration', () => {
        it.each([
            ['method="xml"', '<o/>'],
            ['method="xml" encoding="UTF-8"', '<o/>'],
            ['omit-xml-declaration="no"', '<?xml version="1.0" encoding="UTF-8"?>\n<o/>'],
            [
                'method="xhtml" encoding="ISO-8859-1" omit-xml-declaration="no"',
                '<?xml version="1.0" encoding="ISO-8859-1"?>\n<o/>'
            ],
            ['version="1.1" omit-xml-declaration="no"', '<?xml version="1.1" encoding="UTF-8"?>\n<o/>'],
            ['standalone="yes"', '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<o/>'],
            ['omit-xml-declaration="yes"', '<o/>'],
            ['method="html" omit-xml-declaration="no"', '<o></o>'],
            ['method="text" omit-xml-declaration="no"', '']
        ])('%s', async (attributes, expected) => {
            expect(await transform(`<xsl:output ${attributes}/>`, '<o/>')).toBe(expected);
        });
    });

    describe('document type declaration', () => {
        it.each([
            ['doctype-system="o.dtd"', '<!DOCTYPE o SYSTEM "o.dtd">\n<o/>'],
            ['doctype-public="-//O" doctype-system="o.dtd"', '<!DOCTYPE o PUBLIC "-//O" "o.dtd">\n<o/>'],
            // XML requires a system identifier.
            ['doctype-public="-//O"', '<o/>'],
            ['method="html" doctype-public="-//O"', '<!DOCTYPE html PUBLIC "-//O">\n<o></o>'],
            ['method="text" doctype-system="o.dtd"', '']
        ])('%s', async (attributes, expected) => {
            expect(await transform(`<xsl:output ${attributes}/>`, '<o/>')).toBe(expected);
        });

        it('comes right before the document element', async () => {
            const output = '<xsl:output doctype-system="o.dtd" omit-xml-declaration="no"/>';
            expect(await transform(output, '<xsl:comment>c</xsl:comment><o><p/></o>')).toBe(
                '<?xml version="1.0" encoding="UTF-8"?>\n<!--c--><!DOCTYPE o SYSTEM "o.dtd">\n<o><p/></o>'
            );
        });
    });

    describe('cdata-section-elements', () => {
        it('writes the text of the elements in CDATA sections', async () => {
            const output = '<xsl:output cdata-section-elements="a b"/>';
            expect(await transform(output, '<o><a>1 &lt; 2</a><b>x<i>&amp;</i>y</b><c>&amp;</c><a/></o>')).toBe(
                '<o><a><![CDATA[1 < 2]]></a><b><![CDATA[x]]><i>&amp;</i><![CDATA[y]]></b><c>&amp;</c><a/></o>'
            );
        });

        it('joins adjacent text, and splits "]]>"', async () => {
            const output = '<xsl:output cdata-section-elements="a"/>';
            const result = '<a>1<xsl:value-of select="2"/><xsl:text>]]&gt;3</xsl:text></a>';
            expect(await transform(output, result)).toBe('<a><![CDATA[12]]]]><![CDATA[>3]]></a>');
        });

        it('compares names by namespace, not by prefix', async () => {
            const output = '<xsl:output xmlns:p="urn:p" cdata-section-elements="p:a"/>';
            expect(await transform(output, '<o xmlns:q="urn:p"><q:a>1</q:a><a>2</a></o>')).toBe(
                '<o xmlns:q="urn:p"><q:a><![CDATA[1]]></q:a><a>2</a></o>'
            );
        });

        it('has no effect in the html method', async () => {
            const output = '<xsl:output method="html" cdata-section-elements="p"/>';
            expect(await transform(output, '<p>1</p>')).toBe('<p>1</p>');
        });

        it('rejects a prefix that is not declared', async () => {
            await expect(transform('<xsl:output cdata-section-elements="z:a"/>', '<a/>')).rejects.toThrow(
                'the prefix of "z:a", in cdata-section-elements, is not declared'
            );
        });
    });

    describe('encoding', () => {
        const result = '<o a="é€">é€\u{1F600}</o>';

        it.each([
            ['UTF-8', result],
            ['ISO-8859-1', '<o a="é&#8364;">é&#8364;&#128512;</o>'],
            ['US-ASCII', '<o a="&#233;&#8364;">&#233;&#8364;&#128512;</o>'],
            ['windows-1252', '<o a="é€">é€&#128512;</o>'],
            ['ISO-8859-2', '<o a="é&#8364;">é&#8364;&#128512;</o>'],
            ['ISO-8859-9', '<o a="é&#8364;">é&#8364;&#128512;</o>'],
            ['windows-1251', '<o a="&#233;€">&#233;€&#128512;</o>'],
            ['Shift_JIS', '<o a="&#233;&#8364;">&#233;&#8364;&#128512;</o>'],
            ['GB18030', result],
            ['unknown', result]
        ])('writes the characters that %s does not have as references', async (encoding, expected) => {
            expect(await transform(`<xsl:output encoding="${encoding}"/>`, result)).toBe(expected);
        });
    });

    it('keeps the characters of encodings with more than one byte', async () => {
        expect(await transform('<xsl:output encoding="Shift_JIS"/>', '<o>日本한</o>')).toBe('<o>日本&#54620;</o>');
        expect(await transform('<xsl:output encoding="EUC-KR"/>', '<o>한é</o>')).toBe('<o>한&#233;</o>');
    });

    it('writes references outside CDATA sections', async () => {
        const output = '<xsl:output encoding="US-ASCII" cdata-section-elements="o"/>';
        expect(await transform(output, '<o>aéb</o>')).toBe('<o><![CDATA[a]]>&#233;<![CDATA[b]]></o>');
    });

    describe('default method', () => {
        it.each([
            ['<html><br/></html>', '<html><br></html>'],
            ['<HTML><br/></HTML>', '<HTML><br></HTML>'],
            ['<xsl:comment>c</xsl:comment><html><br/></html>', '<!--c--><html><br></html>'],
            ['<div><br/></div>', '<div><br/></div>'],
            ['x<html><br/></html>', 'x<html><br/></html>'],
            [
                '<html xmlns="http://www.w3.org/1999/xhtml"><br/></html>',
                '<html xmlns="http://www.w3.org/1999/xhtml"><br/></html>'
            ]
        ])('%s', async (result, expected) => {
            expect(await transform('', result)).toBe(expected);
        });

        it('is not used when the method is given', async () => {
            const result = '<html><br/></html>';
            expect(await transform('<xsl:output method="xml"/>', result)).toBe(result);
            expect(await transform('', result, new Xslt({ outputMethod: 'xml' }))).toBe(result);
        });

        it('is found for each result document', async () => {
            const xslt = new Xslt();
            await transform('', '<o/><xsl:result-document href="a"><html><br/></html></xsl:result-document>', xslt);
            expect(xslt.getResultDocuments().get('a')).toBe('<html><br></html>');
        });
    });

    describe('html method', () => {
        it.each([
            ['<p/>', '<p></p>'],
            ['<script src="a.js"/>', '<script src="a.js"></script>'],
            ['<DIV><BR/></DIV>', '<DIV><BR></DIV>'],
            ['<div><hr/><frame/><basefont/></div>', '<div><hr><frame><basefont></div>'],
            ['<br><xsl:value-of select="x"/></br>', '<br>'],
            ['<p xmlns="http://www.w3.org/1999/xhtml"><br/><b/></p>', '<p><br><b></b></p>'],
            // Elements in other namespaces are written as XML.
            [
                '<p><svg xmlns="http://www.w3.org/2000/svg"><path/><link/></svg></p>',
                '<p><svg xmlns="http://www.w3.org/2000/svg"><path/><link/></svg></p>'
            ],
            ['<s:g xmlns:s="urn:s"><s:br/></s:g>', '<s:g xmlns:s="urn:s"><s:br/></s:g>']
        ])('writes empty elements as HTML: %s', async (result, expected) => {
            expect(await transform('<xsl:output method="html"/>', result)).toBe(expected);
        });

        it('does not escape the content of script and style', async () => {
            const result = '<div><script>if (a &lt; b &amp;&amp; c) {}</script><style>a &gt; b</style><p>&lt;</p></div>';
            expect(await transform('<xsl:output method="html"/>', result)).toBe(
                '<div><script>if (a < b && c) {}</script><style>a > b</style><p>&lt;</p></div>'
            );
            expect(await transform('<xsl:output method="xml"/>', '<script>a &lt; b</script>')).toBe(
                '<script>a &lt; b</script>'
            );
        });

        it.each([
            ['encoding="UTF-8"', '<meta http-equiv="Content-Type" content="text/html; charset=UTF-8">'],
            [
                'encoding="UTF-8" media-type="application/x-html"',
                '<meta http-equiv="Content-Type" content="application/x-html; charset=UTF-8">'
            ],
            ['encoding="UTF-8" version="5.0"', '<meta charset="UTF-8">'],
            ['encoding="UTF-8" include-content-type="no"', ''],
            // It is only added when the encoding is given.
            ['', '']
        ])('adds the encoding to head: %s', async (attributes, meta) => {
            const output = `<xsl:output method="html" ${attributes}/>`;
            expect(await transform(output, '<html><head><title>t</title></head></html>')).toBe(
                `<html><head>${meta}<title>t</title></head></html>`
            );
        });

        it.each(['<meta charset="x">', '<meta http-equiv="content-type" content="x">'])(
            'keeps the encoding that head already has: %s',
            async (meta) => {
                const output = '<xsl:output method="html" encoding="UTF-8"/>';
                const result = `<head>${meta.replace('>', '/>')}</head>`;
                expect(await transform(output, result)).toBe(`<head>${meta}</head>`);
            }
        );
    });

    it('merges several declarations', async () => {
        const output = '<xsl:output cdata-section-elements="a" doctype-system="1.dtd"/>' +
            '<xsl:output cdata-section-elements="b" doctype-system="2.dtd"/><xsl:output indent="yes"/>';
        expect(await transform(output, '<o><a>1</a><b>2</b></o>')).toBe(
            '<!DOCTYPE o SYSTEM "2.dtd">\n<o>\n  <a><![CDATA[1]]></a>\n  <b><![CDATA[2]]></b>\n</o>'
        );
    });

    it('keeps the outputMethod option when there is no method', async () => {
        const xslt = new Xslt({ outputMethod: 'html' });
        expect(await transform('<xsl:output version="5.0"/>', '<br/>', xslt)).toBe('<br>');
    });

    it('does not affect the next transformation of the same instance', async () => {
        const xslt = new Xslt();
        await transform('<xsl:output method="html" doctype-system="1.dtd" indent="yes"/>', '<o/>', xslt);
        expect(await transform('', '<o><br/></o>', xslt)).toBe('<o><br/></o>');
    });

    it('is the default for xsl:result-document, that can change it', async () => {
        const xslt = new Xslt();
        await transform(
            '<xsl:output doctype-system="1.dtd" omit-xml-declaration="no"/>',
            '<xsl:variable name="s" select="\'2.dtd\'"/>' +
                '<xsl:result-document href="a"><a/></xsl:result-document>' +
                '<xsl:result-document href="b" doctype-system="{$s}" omit-xml-declaration="yes"><b/></xsl:result-document>',
            xslt
        );
        expect(xslt.getResultDocuments().get('a')).toBe(
            '<?xml version="1.0" encoding="UTF-8"?>\n<!DOCTYPE a SYSTEM "1.dtd">\n<a/>'
        );
        expect(xslt.getResultDocuments().get('b')).toBe('<!DOCTYPE b SYSTEM "2.dtd">\n<b/>');
    });

    it('adds up its cdata-section-elements and the ones of xsl:result-document', async () => {
        const xslt = new Xslt();
        await transform(
            '<xsl:output cdata-section-elements="a"/>',
            '<xsl:result-document href="r" cdata-section-elements="b"><o><a>1</a><b>2</b></o></xsl:result-document>',
            xslt
        );
        expect(xslt.getResultDocuments().get('r')).toBe('<o><a><![CDATA[1]]></a><b><![CDATA[2]]></b></o>');
    });
});
