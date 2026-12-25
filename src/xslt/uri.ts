// Two letters at least: `C:\styles\a.xsl` is a path.
const SCHEME = /^[a-z][a-z0-9+.-]+:/i;

/**
 * Resolves a URI reference against the URI of the document that contains it (RFC 3986).
 * The base may also be relative, such as `styles/main.xsl`, when the location of the main
 * stylesheet is not known. `b.xsl` is then resolved to `styles/b.xsl`.
 * @param reference The URI reference, such as the value of an `href` attribute.
 * @param base The URI of the containing document, if known.
 * @returns The resolved URI, or the reference as it is if there is nothing to resolve it against.
 */
export function resolveUri(reference: string, base?: string): string {
    if (!base || SCHEME.test(reference)) {
        return reference;
    }

    if (SCHEME.test(base)) {
        try {
            return new URL(reference, base).href;
        } catch {
            // The base is not hierarchical, such as `urn:styles:main`.
            return reference;
        }
    }

    if (reference.startsWith('/')) {
        return reference;
    }

    const directory = base.replace(/[?#].*$/, '').replace(/[^/\\]*$/, '');
    const [, path, suffix] = /^([^?#]*)(.*)$/.exec(reference)!;
    const segments: string[] = [];
    for (const segment of (directory + path).split('/')) {
        const previous = segments[segments.length - 1];
        if (segment === '..' && previous && previous !== '..') {
            segments.pop();
        } else if (segment !== '.' && !(segment === '..' && previous === '')) {
            segments.push(segment);
        }
    }
    return segments.join('/') + suffix;
}
