// Use cases offered by `index.html` and `xslt.html`.
// `outputMethod` is passed to the `Xslt` constructor. When empty, `<xsl:output>` decides.
const XSLT_EXAMPLES = [
    {
        id: 'html-report',
        title: 'XML to HTML report',
        version: '1.0',
        description: 'Render a product catalogue as a sorted table, flagging items that are low in stock.',
        outputMethod: '',
        xml: `<catalog>
    <product sku="KB-01"><name>Keyboard</name><price>49.9</price><stock>120</stock></product>
    <product sku="MS-07"><name>Mouse</name><price>19.5</price><stock>4</stock></product>
    <product sku="MN-27"><name>Monitor</name><price>1289</price><stock>16</stock></product>
</catalog>`,
        xslt: `<xsl:stylesheet version="1.0" xmlns:xsl="http://www.w3.org/1999/XSL/Transform">
    <xsl:output method="html" indent="yes"/>
    <xsl:template match="/catalog">
        <table border="1" cellpadding="8" style="border-collapse: collapse">
            <tr><th>SKU</th><th>Product</th><th>Price</th><th>Stock</th></tr>
            <xsl:for-each select="product">
                <xsl:sort select="price" data-type="number" order="descending"/>
                <tr>
                    <td><xsl:value-of select="@sku"/></td>
                    <td><xsl:value-of select="name"/></td>
                    <td><xsl:value-of select="format-number(number(price), '#,##0.00')"/></td>
                    <td>
                        <xsl:if test="stock &lt; 10">
                            <xsl:attribute name="style">color: crimson; font-weight: bold</xsl:attribute>
                        </xsl:if>
                        <xsl:value-of select="stock"/>
                    </td>
                </tr>
            </xsl:for-each>
        </table>
    </xsl:template>
</xsl:stylesheet>`
    },
    {
        id: 'json',
        title: 'XML to JSON',
        version: '1.0',
        description: 'Feed a JavaScript API from an XML source, using the json output method.',
        outputMethod: 'json',
        xml: `<response>
    <customer><fullName>Ada Lovelace</fullName><mail>ada@example.com</mail><internal>x1</internal></customer>
    <customer><fullName>Alan Turing</fullName><mail>alan@example.com</mail><internal>x2</internal></customer>
</response>`,
        xslt: `<xsl:stylesheet version="1.0" xmlns:xsl="http://www.w3.org/1999/XSL/Transform">
    <xsl:strip-space elements="*"/>
    <xsl:template match="/response">
        <customers>
            <xsl:for-each select="customer">
                <customer>
                    <name><xsl:value-of select="fullName"/></name>
                    <email><xsl:value-of select="mail"/></email>
                </customer>
            </xsl:for-each>
        </customers>
    </xsl:template>
</xsl:stylesheet>`
    },
    {
        id: 'csv',
        title: 'XML to CSV',
        version: '1.0',
        description: 'Export records as plain text. The text output method writes & and < unescaped.',
        outputMethod: '',
        xml: `<orders>
    <order id="1001"><client>Smith &amp; Sons</client><total>250.00</total></order>
    <order id="1002"><client>Acme</client><total>99.90</total></order>
</orders>`,
        xslt: `<xsl:stylesheet version="1.0" xmlns:xsl="http://www.w3.org/1999/XSL/Transform">
    <xsl:output method="text"/>
    <xsl:template match="/orders">
        <xsl:text>id,client,total&#10;</xsl:text>
        <xsl:for-each select="order">
            <xsl:value-of select="concat(@id, ',', client, ',', total)"/>
            <xsl:text>&#10;</xsl:text>
        </xsl:for-each>
    </xsl:template>
</xsl:stylesheet>`
    },
    {
        id: 'migration',
        title: 'Document migration',
        version: '1.0',
        description: 'Copy a document unchanged, except for one renamed element and one removed element.',
        outputMethod: '',
        xml: `<config>
    <server port="8080"><hostname>localhost</hostname></server>
    <deprecated>remove me</deprecated>
    <logging level="info"/>
</config>`,
        xslt: `<xsl:stylesheet version="1.0" xmlns:xsl="http://www.w3.org/1999/XSL/Transform">
    <xsl:output method="xml" indent="yes"/>
    <xsl:strip-space elements="*"/>

    <!-- Copy everything by default -->
    <xsl:template match="@*|node()">
        <xsl:copy>
            <xsl:apply-templates select="@*|node()"/>
        </xsl:copy>
    </xsl:template>

    <!-- Rename one element -->
    <xsl:template match="hostname">
        <host><xsl:apply-templates select="@*|node()"/></host>
    </xsl:template>

    <!-- Drop another -->
    <xsl:template match="deprecated"/>
</xsl:stylesheet>`
    },
    {
        id: 'lookup',
        title: 'Joining data with keys',
        version: '1.0',
        description: 'Resolve references between two parts of a document with xsl:key.',
        outputMethod: '',
        xml: `<library>
    <authors>
        <author id="a1">Machado de Assis</author>
        <author id="a2">Clarice Lispector</author>
    </authors>
    <books>
        <book author="a2">The Hour of the Star</book>
        <book author="a1">Dom Casmurro</book>
    </books>
</library>`,
        xslt: `<xsl:stylesheet version="1.0" xmlns:xsl="http://www.w3.org/1999/XSL/Transform">
    <xsl:output method="html" indent="yes"/>
    <xsl:key name="author-by-id" match="author" use="@id"/>
    <xsl:template match="/">
        <ul>
            <xsl:for-each select="/library/books/book">
                <li>
                    <strong><xsl:value-of select="."/></strong>
                    <xsl:text> by </xsl:text>
                    <xsl:value-of select="key('author-by-id', @author)"/>
                </li>
            </xsl:for-each>
        </ul>
    </xsl:template>
</xsl:stylesheet>`
    },
    {
        id: 'grouping',
        title: 'Grouping and totals',
        version: '2.0',
        description: 'Summarise sales by region with xsl:for-each-group.',
        outputMethod: '',
        xml: `<sales>
    <sale region="North" amount="120"/>
    <sale region="South" amount="80"/>
    <sale region="North" amount="45"/>
    <sale region="South" amount="200"/>
    <sale region="West" amount="60"/>
</sales>`,
        xslt: `<xsl:stylesheet version="2.0" xmlns:xsl="http://www.w3.org/1999/XSL/Transform">
    <xsl:output method="html" indent="yes"/>
    <xsl:template match="/sales">
        <dl>
            <xsl:for-each-group select="sale" group-by="@region">
                <dt><xsl:value-of select="current-grouping-key()"/></dt>
                <dd>
                    <xsl:value-of select="count(current-group())"/>
                    <xsl:text> sale(s), total </xsl:text>
                    <xsl:value-of select="sum(current-group()/@amount)"/>
                </dd>
            </xsl:for-each-group>
        </dl>
    </xsl:template>
</xsl:stylesheet>`
    },
    {
        id: 'text-templates',
        title: 'Text value templates',
        version: '3.0',
        description: 'Write XPath in braces directly in text, as in “Hello, {name}!”.',
        outputMethod: '',
        xml: `<order number="1001">
    <name>Ada</name>
    <item price="10">Notebook</item>
    <item price="4">Pencil</item>
</order>`,
        xslt: `<xsl:stylesheet version="3.0" expand-text="yes" xmlns:xsl="http://www.w3.org/1999/XSL/Transform">
    <xsl:output method="html" indent="yes"/>
    <xsl:template match="/order">
        <div>
            <h2>Hello, {name}!</h2>
            <p>Order {@number} has {count(item)} items and costs {sum(item/@price)}.</p>
            <p>Literal braces: {{not evaluated}}</p>
        </div>
    </xsl:template>
</xsl:stylesheet>`
    },
    {
        id: 'running-total',
        title: 'Running balance',
        version: '3.0',
        description: 'Carry state from one item to the next with xsl:iterate.',
        outputMethod: '',
        xml: `<statement>
    <entry date="2026-01-02" amount="500"/>
    <entry date="2026-01-05" amount="-120"/>
    <entry date="2026-01-09" amount="75"/>
</statement>`,
        xslt: `<xsl:stylesheet version="3.0" xmlns:xsl="http://www.w3.org/1999/XSL/Transform">
    <xsl:output method="html" indent="yes"/>
    <xsl:template match="/statement">
        <ol>
            <xsl:iterate select="entry">
                <xsl:param name="balance" select="0"/>
                <xsl:variable name="next" select="$balance + @amount"/>
                <li>
                    <xsl:value-of select="concat(@date, ': ', @amount, ', balance ', $next)"/>
                </li>
                <xsl:next-iteration>
                    <xsl:with-param name="balance" select="$next"/>
                </xsl:next-iteration>
            </xsl:iterate>
        </ol>
    </xsl:template>
</xsl:stylesheet>`
    }
];
