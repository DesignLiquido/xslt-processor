/**
 * The characters that output encodings have, so that the others can be written as references.
 */

/** Encodings with two bytes for most characters. The first byte is 0x81 or higher. */
const DOUBLE_BYTE_ENCODINGS = ['big5', 'euc-jp', 'euc-kr', 'gbk', 'shift_jis'];

const repertoires = new Map<string, Set<string> | null>();

/**
 * Finds the characters above U+007F of an encoding.
 * @param encoding The name of the encoding.
 * @returns The characters, or `null` if the encoding has all of them, or is not known.
 */
export function getEncodingRepertoire(encoding: string): Set<string> | null {
    const name = encoding.trim().toLowerCase();
    if (!repertoires.has(name)) {
        repertoires.set(name, createRepertoire(name));
    }
    return repertoires.get(name)!;
}

function createRepertoire(name: string): Set<string> | null {
    if (['us-ascii', 'ascii', 'ansi_x3.4-1968'].includes(name)) {
        return new Set();
    }

    const characters = new Set<string>();
    if (['iso-8859-1', 'iso_8859-1', 'iso8859-1', 'latin1', 'l1'].includes(name)) {
        for (let code = 0x80; code <= 0xff; code++) {
            characters.add(String.fromCharCode(code));
        }
        return characters;
    }

    let decoder: TextDecoder;
    try {
        decoder = new TextDecoder(name);
    } catch {
        // The encoding is not known, or the environment has no `TextDecoder`.
        return null;
    }
    if (/^utf-|^gb18030$|^x-user-defined$|^replacement$|^iso-2022-jp$/.test(decoder.encoding)) {
        return null;
    }

    const add = (...bytes: number[]) => {
        for (const character of Array.from(decoder.decode(new Uint8Array(bytes)))) {
            if (character > '\u007F' && character !== '\uFFFD') {
                characters.add(character);
            }
        }
    };

    // `TextDecoder` reads some ISO 8859 encodings as the Windows encodings based on them,
    // which have other characters from 0x80 to 0x9F.
    const isIso8859 = /^iso[-_]?8859/.test(name);
    for (let byte = isIso8859 ? 0xa0 : 0x80; byte <= 0xff; byte++) {
        add(byte);
    }

    if (DOUBLE_BYTE_ENCODINGS.includes(decoder.encoding)) {
        for (let first = 0x81; first <= 0xfe; first++) {
            for (let second = 0x40; second <= 0xfe; second++) {
                add(first, second);
            }
        }
        if (decoder.encoding === 'euc-jp') {
            for (let second = 0xa1; second <= 0xfe; second++) {
                for (let third = 0xa1; third <= 0xfe; third++) {
                    add(0x8f, second, third);
                }
            }
        }
    }

    return characters;
}
