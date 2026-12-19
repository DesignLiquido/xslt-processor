import assert from 'assert';
import { XmlParser, xmlText } from "../../src/dom";
import { Xslt } from "../../src/xslt";

describe('HTML', () => {
    it('Trivial', () => {
        const htmlString = '<!DOCTYPE html>' +
        `<html lang="en">
            <head>
                <!-- <meta charset="utf-8"><meta http-equiv="X-UA-Compatible" content="IE=edge"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="description" content=""><meta name="author" content=""> -->
                <title>About - Simple Blog Template</title>
                <!-- Bootstrap Core CSS -->
                <link href="css/bootstrap.min.css" rel="stylesheet">
                <!-- Custom CSS -->
                <link href="css/simple-blog-template.css" rel="stylesheet">
                <!-- HTML5 Shim and Respond.js IE8 support of HTML5 elements and media queries -->
                <!-- WARNING: Respond.js doesn't work if you view the page via file:// -->
                <!--[if lt IE 9]>
                <script src="https://oss.maxcdn.com/libs/html5shiv/3.7.0/html5shiv.js"></script>
                <script src="https://oss.maxcdn.com/libs/respond.js/1.4.2/respond.min.js"></script>
                <![endif]-->
            </head>
            <body>

                <!-- Navigation -->
                <nav class="navbar navbar-inverse navbar-fixed-top" role="navigation">
                    <div class="container">
                        <!-- Brand and toggle get grouped for better mobile display -->
                        <div class="navbar-header">
                        <button type="button" class="navbar-toggle" data-toggle="collapse" data-target="#bs-example-navbar-collapse-1">
                            <span class="sr-only">Toggle navigation</span>
                            <span class="icon-bar"></span>
                            <span class="icon-bar"></span>
                            <span class="icon-bar"></span>
                        </button>
                        <a class="navbar-brand" href="index.html">Simple Blog</a>
                        </div>
                        <!-- Collect the nav links, forms, and other content for toggling -->
                        <div class="collapse navbar-collapse" id="bs-example-navbar-collapse-1">
                        <ul class="nav navbar-nav navbar-right">
                            <li>
                            <a href="about.html">About</a>
                            </li>
                            <li>
                            <a href="login.html">Login</a>
                            </li>
                            <li>
                            <a href="signup.html">Sign up</a>
                            </li>
                        </ul>
                        </div>
                        <!-- /.navbar-collapse -->
                    </div>
                <!-- /.container -->
                </nav>


                <!-- Page Content -->
                <div class="container">

                <div class="row">

                    <div class="col-lg-12">

                    <!-- Title -->
                    <h1>About</h1>

                    <hr>

                    <!-- Post Content -->
                    <p>Lorem ipsum dolor sit amet, consectetur adipisicing elit. Ducimus, vero, obcaecati, aut, error quam sapiente nemo saepe quibusdam sit excepturi nam quia corporis eligendi eos magni recusandae laborum minus inventore?</p>
                    <p>Lorem ipsum dolor sit amet, consectetur adipisicing elit. Ut, tenetur natus doloremque laborum quos iste ipsum rerum obcaecati impedit odit illo dolorum ab tempora nihil dicta earum fugiat. Temporibus, voluptatibus.</p>
                    <p>Lorem ipsum dolor sit amet, consectetur adipisicing elit. Eos, doloribus, dolorem iusto blanditiis unde eius illum consequuntur neque dicta incidunt ullam ea hic porro optio ratione repellat perspiciatis. Enim, iure!</p>
                    <p>Lorem ipsum dolor sit amet, consectetur adipisicing elit. Error, nostrum, aliquid, animi, ut quas placeat totam sunt tempora commodi nihil ullam alias modi dicta saepe minima ab quo voluptatem obcaecati?</p>
                    <p>Lorem ipsum dolor sit amet, consectetur adipisicing elit. Harum, dolor quis. Sunt, ut, explicabo, aliquam tenetur ratione tempore quidem voluptates cupiditate voluptas illo saepe quaerat numquam recusandae? Qui, necessitatibus, est!</p>

                    <hr>

                    </div>
                </div>
                <!-- /.row -->

                </div>
                <!-- /.container -->

                <!-- Footer -->
                <footer>
                <div class="container">
                    <div class="row">
                    <div class="col-lg-12">
                        <p>Copyright &copy; Your Website 2014</p>
                    </div>
                    <!-- /.col-lg-12 -->
                    </div>
                    <!-- /.row -->
                </div>
                </footer>

                <!-- jQuery -->
                <!-- <script src="js/jquery.js"></script> -->

                <!-- Bootstrap Core JavaScript -->
                <!-- <script src="js/bootstrap.min.js"></script> -->

            </body>
        </html>
        `;

        const xmlParser = new XmlParser();
        const parsedHtml = xmlParser.xmlParse(htmlString);
        const outHtmlString = xmlText(parsedHtml, {
            cData: true,
            selfClosingTags: false,
            escape: true,
            outputMethod: 'html'
        });

        // Uncomment to see the result.
        // console.log(outHtmlString);
        assert.ok(outHtmlString);
    });

    it('keeps the content after a DOCTYPE with a public identifier', () => {
        const htmlString =
            '<!DOCTYPE html PUBLIC "-//W3C//DTD XHTML 1.0 Strict//EN" "http://www.w3.org/TR/xhtml1/DTD/xhtml1-strict.dtd">' +
            '<html><head><title>Title</title></head><body><p>Text</p></body></html>';

        const xmlParser = new XmlParser();
        const outHtmlString = xmlText(xmlParser.xmlParse(htmlString), {
            cData: true,
            selfClosingTags: false,
            escape: true,
            outputMethod: 'html'
        });

        assert.equal(outHtmlString, '<html><head><title>Title</title></head><body><p>Text</p></body></html>');
    });

    it('decodes character references in text', () => {
        const htmlString = '<!DOCTYPE html><html><body><p>Fish &amp; chips &lt;3 &copy;</p></body></html>';

        const xmlParser = new XmlParser();
        const outHtmlString = xmlText(xmlParser.xmlParse(htmlString), {
            cData: true,
            selfClosingTags: false,
            escape: true,
            outputMethod: 'html'
        });

        assert.equal(outHtmlString, '<html><body><p>Fish &amp; chips &lt;3 \u{A9}</p></body></html>');
    });

    it('gives the decoded text as the string value in XSLT', async () => {
        const htmlString = '<!DOCTYPE html><html><body><p>Fish &amp; chips &lt;3 &copy;</p></body></html>';
        const xsltString =
            '<xsl:stylesheet version="1.0" xmlns:xsl="http://www.w3.org/1999/XSL/Transform">' +
            '<xsl:output method="text"/>' +
            '<xsl:template match="/"><xsl:value-of select="//p"/></xsl:template>' +
            '</xsl:stylesheet>';

        const xmlParser = new XmlParser();
        const xsltClass = new Xslt({ outputMethod: 'text' });
        const output = await xsltClass.xsltProcess(xmlParser.xmlParse(htmlString), xmlParser.xmlParse(xsltString));

        assert.equal(output, 'Fish & chips <3 \u{A9}');
    });

    it('does not put the content after a void element inside it', async () => {
        const htmlString =
            '<!DOCTYPE html><html><body>' +
            '<p>Line 1<br>Line 2</p>' +
            '<p><img src="a.png" alt="A"> Caption</p>' +
            '<form><input type="text" name="q"><button>Go</button></form>' +
            '<p><img src="b.png"></img>End</p>' +
            '</body></html>';
        const xsltString =
            '<xsl:stylesheet version="1.0" xmlns:xsl="http://www.w3.org/1999/XSL/Transform">' +
            '<xsl:output method="html"/>' +
            '<xsl:template match="/"><xsl:copy-of select="/html/body"/></xsl:template>' +
            '</xsl:stylesheet>';

        const xmlParser = new XmlParser();
        const xsltClass = new Xslt();
        const output = await xsltClass.xsltProcess(xmlParser.xmlParse(htmlString), xmlParser.xmlParse(xsltString));

        assert.equal(
            output,
            '<body>' +
                '<p>Line 1<br>Line 2</p>' +
                '<p><img src="a.png" alt="A"> Caption</p>' +
                '<form><input type="text" name="q"><button>Go</button></form>' +
                '<p><img src="b.png">End</p>' +
                '</body>'
        );
    });

    it('keeps the elements after a void element as its siblings, in any case', async () => {
        const htmlString =
            '<!DOCTYPE html><html><body><p>Line 1<br>Line 2</p><p>Line 3<BR>Line 4</p><p>Line 5</p></body></html>';
        const xsltString =
            '<xsl:stylesheet version="1.0" xmlns:xsl="http://www.w3.org/1999/XSL/Transform">' +
            '<xsl:output method="text"/>' +
            '<xsl:template match="/"><xsl:value-of select="count(/html/body/p)"/></xsl:template>' +
            '</xsl:stylesheet>';

        const xmlParser = new XmlParser();
        const xsltClass = new Xslt();
        const output = await xsltClass.xsltProcess(xmlParser.xmlParse(htmlString), xmlParser.xmlParse(xsltString));

        assert.equal(output, '3');
    });

    it('keeps element names in lower case, whatever case the source uses', async () => {
        const htmlString = '<!DOCTYPE html><HTML><Body><P>One<BR>Two</p><p>Three</P></BODY></html>';
        const xsltString =
            '<xsl:stylesheet version="1.0" xmlns:xsl="http://www.w3.org/1999/XSL/Transform">' +
            '<xsl:output method="html"/>' +
            '<xsl:template match="/"><xsl:copy-of select="/html/body"/></xsl:template>' +
            '</xsl:stylesheet>';

        const xmlParser = new XmlParser();
        const xsltClass = new Xslt();
        const output = await xsltClass.xsltProcess(xmlParser.xmlParse(htmlString), xmlParser.xmlParse(xsltString));

        assert.equal(output, '<body><p>One<br>Two</p><p>Three</p></body>');
    });

    it('closes the element an end tag names, and ignores an end tag that matches no open element', async () => {
        // `</div>` closes the `span` left open inside it; `</em>` and `</section>` match nothing.
        const htmlString =
            '<!DOCTYPE html><html><body>' +
            '<div><span>Open</div>' +
            '<p>After</em> div</section></p>' +
            '</body></html>';
        const xsltString =
            '<xsl:stylesheet version="1.0" xmlns:xsl="http://www.w3.org/1999/XSL/Transform">' +
            '<xsl:output method="html"/>' +
            '<xsl:template match="/"><xsl:copy-of select="/html/body"/></xsl:template>' +
            '</xsl:stylesheet>';

        const xmlParser = new XmlParser();
        const xsltClass = new Xslt();
        const output = await xsltClass.xsltProcess(xmlParser.xmlParse(htmlString), xmlParser.xmlParse(xsltString));

        assert.equal(output, '<body><div><span>Open</span></div><p>After div</p></body>');
    });
});
