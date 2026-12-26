import assert from 'assert';

import { Xslt } from '../../src/xslt';
import { XmlParser } from '../../src/dom';

describe('xsl:sort', () => {
    const transform = (xml: string, body: string) => {
        const xmlParser = new XmlParser();
        return new Xslt().xsltProcess(
            xmlParser.xmlParse(xml),
            xmlParser.xmlParse(
                `<xsl:stylesheet version="1.0" xmlns:xsl="http://www.w3.org/1999/XSL/Transform">
                    <xsl:output method="text"/>
                    <xsl:template match="/">${body}</xsl:template>
                </xsl:stylesheet>`
            )
        );
    };

    const sorted = (values: string[], attributes: string) =>
        transform(
            `<r>${values.map((value) => `<i>${value}</i>`).join('')}</r>`,
            `<xsl:for-each select="r/i"><xsl:sort ${attributes}/><xsl:value-of select="concat(., ' ')"/></xsl:for-each>`
        );

    it('compares by code units without lang and case-order', async () => {
        assert.equal(await sorted(['b', 'B', 'a', 'A'], ''), 'A B a b ');
    });

    it('case-order', async () => {
        assert.equal(await sorted(['b', 'B', 'a', 'A'], 'case-order="upper-first"'), 'A a B b ');
        assert.equal(await sorted(['B', 'b', 'A', 'a'], 'case-order="lower-first"'), 'a A b B ');
    });

    it('lang', async () => {
        assert.equal(await sorted(['z', 'ä', 'a'], 'lang="sv"'), 'a z ä ');
        assert.equal(await sorted(['z', 'ä', 'a'], 'lang="de"'), 'a ä z ');
    });

    it('accepts an invalid lang', async () => {
        assert.equal(await sorted(['z', 'ä', 'a'], 'lang="not a language"'), 'a ä z ');
    });

    it('puts values that are not numbers first', async () => {
        assert.equal(await sorted(['2', 'x', '10', '3', 'y'], 'data-type="number"'), 'x y 2 3 10 ');
        assert.equal(await sorted(['2', 'x', '10', '3', 'y'], 'data-type="number" order="descending"'), '10 3 2 x y ');
    });

    it('evaluates attribute value templates with the context node of the parent instruction', async () => {
        const xml = '<r type="number" dir="descending"><i dir="ascending">2</i><i>10</i><i>3</i></r>';
        const sort = '<xsl:sort data-type="{@type}" order="{@dir}"/>';

        assert.equal(
            await transform(
                xml,
                `<xsl:for-each select="r"><xsl:for-each select="i">${sort}<xsl:value-of select="concat(., ' ')"/></xsl:for-each></xsl:for-each>`
            ),
            '10 3 2 '
        );
        assert.equal(
            await transform(
                xml,
                `<xsl:for-each select="r"><xsl:apply-templates select="i">${sort}</xsl:apply-templates></xsl:for-each>`
            ),
            '1032'
        );
    });

    it('evaluates attribute value templates in case-order and lang', async () => {
        assert.equal(await sorted(['b', 'B', 'a', 'A'], `case-order="{concat('upper', '-first')}"`), 'A a B b ');
        assert.equal(await sorted(['z', 'ä', 'a'], `lang="{'sv'}"`), 'a z ä ');
    });
});

describe('sorting atomic values', () => {
    const transform = async (body: string, version = '2.0', topLevel = '', parameters: any[] = []) => {
        const xmlParser = new XmlParser();
        return new Xslt({ parameters }).xsltProcess(
            xmlParser.xmlParse('<r><i k="a">1</i><i k="b">2</i><i k="a">3</i></r>'),
            xmlParser.xmlParse(
                `<xsl:stylesheet version="${version}" xmlns:xsl="http://www.w3.org/1999/XSL/Transform"
                    xmlns:xs="http://www.w3.org/2001/XMLSchema" xmlns:f="urn:f" exclude-result-prefixes="xs f">
                ${topLevel}<xsl:template match="/"><o>${body}</o></xsl:template></xsl:stylesheet>`
            )
        );
    };

    it('compares numbers as numbers without data-type', async () => {
        assert.equal(
            await transform('<xsl:for-each select="(10, 9, 1)"><xsl:sort select="."/><v><xsl:value-of select="."/></v></xsl:for-each>'),
            '<o><v>1</v><v>9</v><v>10</v></o>'
        );
        assert.equal(
            await transform('<xsl:for-each select="(10, 9, 1)"><xsl:sort select="." data-type="text"/><v><xsl:value-of select="."/></v></xsl:for-each>'),
            '<o><v>1</v><v>10</v><v>9</v></o>'
        );
        assert.equal(
            await transform('<xsl:for-each select="/r/i"><xsl:sort select="12 - number(.)"/><xsl:value-of select="."/></xsl:for-each>', '1.0'),
            '<o>213</o>'
        );
    });

    it('sorts them in xsl:perform-sort', async () => {
        assert.equal(
            await transform('<xsl:perform-sort select="(3, 1, 2)"><xsl:sort select="."/></xsl:perform-sort>'),
            '<o>1 2 3</o>'
        );
        assert.equal(
            await transform('<xsl:perform-sort><xsl:sort select="."/><xsl:sequence select="(3, 1, 2)"/></xsl:perform-sort>'),
            '<o>1 2 3</o>'
        );
    });

    it('gives the position in the unsorted list to the sort key', async () => {
        const sort = '<xsl:sort select="position()" data-type="number" order="descending"/>';
        assert.equal(
            await transform(`<xsl:for-each select="/r/i">${sort}<xsl:value-of select="."/></xsl:for-each>`, '1.0'),
            '<o>321</o>'
        );
    });
});
