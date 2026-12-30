import { toWords } from '../xpath/lib/src/functions/string-functions-30';

/**
 * Numbering sequences of `xsl:number` (XSLT 1.0 section 7.7.1).
 */

export interface NumberFormatOptions {
    /** `traditional` selects the additive system of the script, if it has one. */
    letterValue?: string | null;
    /** The language of the numbers. Tells Japanese and Chinese numbers apart. */
    lang?: string | null;
    groupingSeparator?: string | null;
    groupingSize?: string | null;
    /** Whether to write 1st or first, instead of 1 or one. Only in English. */
    isOrdinal?: boolean;
}

/**
 * A system in which each letter has a value, and the values are added.
 */
interface AdditiveSystem {
    /** Letters for 1 to 9, 10 to 90, 100 to 900, and so on. */
    ranks: string[];
    max: number;
    /** Writes the digit of the thousands, for systems that reuse the letters of the units. */
    thousands?: (letter: string) => string;
    /** Applied to the letters of the last two digits. */
    adjustTens?: (letters: string) => string;
}

const LATIN = 'abcdefghijklmnopqrstuvwxyz';
const HIRAGANA = 'あいうえおかきくけこさしすせそたちつてとなにぬねのはひふへほまみむめもやゆよらりるれろわゐゑをん';
const HIRAGANA_IROHA = 'いろはにほへとちりぬるをわかよたれそつねならむうゐのおくやまけふこえてあさきゆめみしゑひもせす';
// U+0561 to U+0586, the lowercase letters of the Armenian alphabet, in order.
const ARMENIAN = 'աբգդեզէըթժիլխծկհձղճմյնշոչպջռսվտրցւփքօֆ';

/**
 * Alphabetic sequences, by the first letter in lowercase. After the last letter,
 * they go on with two letters, as in "z", "aa".
 */
const ALPHABETS: { [first: string]: string } = {
    a: LATIN,
    α: 'αβγδεζηθικλμνξοπρστυφχψω',
    а: 'абвгдежзиклмнопрстуфхцчшщэюя',
    ա: ARMENIAN,
    ა: 'აბგდევზთიკლმნოპჟრსტუფქღყშჩცძწჭხჯჰ',
    א: 'אבגדהוזחטיכלמנסעפצקרשת',
    ا: 'ابتثجحخدذرزسشصضطظعغفقكلمنهوي',
    あ: HIRAGANA,
    い: HIRAGANA_IROHA,
    ア: toKatakana(HIRAGANA),
    イ: toKatakana(HIRAGANA_IROHA)
};

/**
 * Systems used with `letter-value="traditional"`, by the first letter in lowercase.
 */
const TRADITIONAL_SYSTEMS: { [first: string]: AdditiveSystem } = {
    α: {
        ranks: ['αβγδεϛζηθ', 'ικλμνξοπϟ', 'ρστυφχψωϡ'],
        max: 9999,
        thousands: (letter) => '\u0375' + letter
    },
    а: {
        ranks: ['авгдеѕзиѳ', 'іклмнѯопч', 'рстуфхѱѡц'],
        max: 9999,
        thousands: (letter) => '\u0482' + letter,
        // From 11 to 19, the unit is written before the ten.
        adjustTens: (letters) => (/^і./.test(letters) ? letters.charAt(1) + letters.charAt(0) : letters)
    },
    ա: {
        ranks: [ARMENIAN.slice(0, 9), ARMENIAN.slice(9, 18), ARMENIAN.slice(18, 27), ARMENIAN.slice(27, 36)],
        max: 9999
    },
    ა: {
        ranks: ['აბგდევზჱთ', 'იკლმნჲოპჟ', 'რსტჳფქღყშ', 'ჩცძწჭხჴჯჰ', 'ჵ'],
        max: 19999
    },
    א: {
        ranks: ['אבגדהוזחט', 'יכלמנסעפצ', 'קרשת'],
        max: 9999,
        thousands: (letter) => letter + '\u05F3',
        // 15 and 16 are written as 9 + 6 and 9 + 7.
        adjustTens: (letters) => (letters === 'יה' ? 'טו' : letters === 'יו' ? 'טז' : letters)
    },
    ا: {
        ranks: ['ابجدهوزحط', 'يكلمنسعفص', 'قرشتثخذضظ', 'غ'],
        max: 1999
    }
};

const IDEOGRAPHIC_ONE = '一';

const decimalDigit = new RegExp('^\\p{Nd}$', 'u');
const letterOrNumber = new RegExp('^[\\p{L}\\p{N}]$', 'u');

function toKatakana(hiragana: string): string {
    return hiragana
        .split('')
        .map((letter) => String.fromCharCode(letter.charCodeAt(0) + 0x60))
        .join('');
}

/**
 * Splits a format string into characters, each with whether it belongs to a format token.
 *
 * Digits and letters with case always do. A letter without case only does if it starts
 * a numbering sequence and stands alone, so that text such as "第1章" can surround a token.
 * @param format The format string.
 * @returns The characters of the format string.
 */
export function classifyFormatCharacters(format: string): { character: string; isToken: boolean }[] {
    const characters = Array.from(format);
    const isAlphanumeric = (character?: string) => character !== undefined && letterOrNumber.test(character);

    return characters.map((character, i) => ({
        character,
        isToken:
            decimalDigit.test(character) ||
            character.toLowerCase() !== character.toUpperCase() ||
            ((character === IDEOGRAPHIC_ONE || ALPHABETS.hasOwnProperty(character)) &&
                !isAlphanumeric(characters[i - 1]) &&
                !isAlphanumeric(characters[i + 1]))
    }));
}

/**
 * Formats a number according to a format token.
 * @param value The number.
 * @param token The format token, such as "1", "01", "a" or "I".
 * @param options The other attributes of `xsl:number`.
 * @returns The formatted number. A number that the sequence can't represent is written in decimal.
 */
export function formatNumberWithToken(value: number, token: string, options: NumberFormatOptions = {}): string {
    const first = Array.from(token)[0];
    const lowercaseFirst = first.toLowerCase();
    let result: string | null = null;

    const isEnglish = /^(en\b|$)/i.test(options.lang || '');
    if (/^(w|W|Ww)$/.test(token) && isEnglish && value >= 0 && value <= MAX_NUMBER_IN_WORDS) {
        return toCasedWords(value, token, options.isOrdinal);
    }

    if (value >= 1 && isFinite(value)) {
        const system = options.letterValue === 'traditional' ? lookUp(TRADITIONAL_SYSTEMS, lowercaseFirst) : null;
        const alphabet = lookUp(ALPHABETS, lowercaseFirst);

        if (first === IDEOGRAPHIC_ONE) {
            result = toIdeographic(value, /^ja\b/i.test(options.lang || ''));
        } else if (lowercaseFirst === 'i') {
            result = toRoman(value);
        } else if (system) {
            result = toAdditive(value, system);
        } else if (alphabet) {
            result = toAlphabetic(value, alphabet);
        }
    }

    if (result === null) {
        return toDecimal(value, token, options) + (options.isOrdinal && isEnglish && isFinite(value) ? getOrdinalSuffix(value) : '');
    }

    return first === lowercaseFirst ? result : result.toUpperCase();
}

const MAX_NUMBER_IN_WORDS = 999999999999999;

const IRREGULAR_ORDINALS: { [cardinal: string]: string } = {
    one: 'first',
    two: 'second',
    three: 'third',
    five: 'fifth',
    eight: 'eighth',
    nine: 'ninth',
    twelve: 'twelfth'
};

/** Writes a number in English: `w` gives "twenty-one", `W` gives "TWENTY-ONE", and `Ww` gives "Twenty-One". */
function toCasedWords(value: number, token: string, isOrdinal?: boolean): string {
    let words = toWords(value).replace(/ty (?=one|two|three|four|five|six|seven|eight|nine)/g, 'ty-');
    if (isOrdinal) {
        words = words.replace(/[a-z]+$/, (word) => IRREGULAR_ORDINALS[word] ?? `${word.replace(/y$/, 'ie')}th`);
    }
    if (token === 'Ww') {
        return words.replace(/\b\w/g, (letter) => letter.toUpperCase());
    }
    return token === 'W' ? words.toUpperCase() : words;
}

function getOrdinalSuffix(value: number): string {
    const lastDigits = Math.abs(value) % 100;
    const isTeen = lastDigits > 10 && lastDigits < 20;
    return (!isTeen && ['', 'st', 'nd', 'rd'][lastDigits % 10]) || 'th';
}

function lookUp<T>(table: { [first: string]: T }, first: string): T | null {
    return Object.prototype.hasOwnProperty.call(table, first) ? table[first] : null;
}

function toDecimal(value: number, token: string, options: NumberFormatOptions): string {
    const characters = Array.from(token);
    let zero = '0'.charCodeAt(0);
    let width = 1;

    // A token such as "001": any number of zeros, and a one, in the digits of any script.
    if (characters.every((character) => decimalDigit.test(character))) {
        const values = characters.map(digitValue);
        if (values.pop() === 1 && values.every((digit) => digit === 0)) {
            zero = characters[characters.length - 1].codePointAt(0) - 1;
            width = characters.length;
        }
    }

    let result = value.toString().padStart(width, '0');
    const size = parseInt(options.groupingSize || '', 10);
    if (options.groupingSeparator && size > 0) {
        result = applyGrouping(result, options.groupingSeparator, size, zero);
    } else {
        result = translateDigits(result, zero);
    }
    return result;
}

/**
 * The value of a decimal digit of any script. Unicode has the digits of
 * each script in order, in blocks that may follow one another.
 */
function digitValue(digit: string): number {
    const codePoint = digit.codePointAt(0);
    let start = codePoint;
    while (decimalDigit.test(String.fromCodePoint(start - 1))) {
        start--;
    }
    return (codePoint - start) % 10;
}

function translateDigits(text: string, zero: number): string {
    return text.replace(/[0-9]/g, (digit) => String.fromCodePoint(zero + Number(digit)));
}

function applyGrouping(text: string, separator: string, size: number, zero: number): string {
    const digits = text.replace(/^-/, '');
    const groups: string[] = [];
    for (let end = digits.length; end > 0; end -= size) {
        groups.unshift(translateDigits(digits.slice(Math.max(0, end - size), end), zero));
    }
    return (text.charAt(0) === '-' ? '-' : '') + groups.join(separator);
}

function toAlphabetic(value: number, alphabet: string): string {
    let result = '';
    let remaining = value;
    while (remaining > 0) {
        remaining--;
        result = alphabet.charAt(remaining % alphabet.length) + result;
        remaining = Math.floor(remaining / alphabet.length);
    }
    return result;
}

function toRoman(value: number): string | null {
    if (value > 3999) return null;

    const numerals: [number, string][] = [
        [1000, 'm'], [900, 'cm'], [500, 'd'], [400, 'cd'],
        [100, 'c'], [90, 'xc'], [50, 'l'], [40, 'xl'],
        [10, 'x'], [9, 'ix'], [5, 'v'], [4, 'iv'], [1, 'i']
    ];

    let result = '';
    let remaining = value;
    for (const [numeralValue, numeral] of numerals) {
        while (remaining >= numeralValue) {
            result += numeral;
            remaining -= numeralValue;
        }
    }
    return result;
}

function toAdditive(value: number, system: AdditiveSystem): string | null {
    if (value > system.max) return null;

    const lettersOf = (rank: number): string => {
        const digit = Math.floor(value / Math.pow(10, rank)) % 10;
        if (digit === 0) return '';
        if (rank === 3 && system.thousands) return system.thousands(system.ranks[0].charAt(digit - 1));

        const letters = system.ranks[rank] || '';
        if (digit <= letters.length) return letters.charAt(digit - 1);

        // Hebrew has no letters for 500 to 900: they are sums, such as 400 + 100.
        let result = '';
        for (let left = digit; left > 0; left -= letters.length) {
            result += letters.charAt(Math.min(left, letters.length) - 1);
        }
        return result;
    };

    const tens = lettersOf(1) + lettersOf(0);
    return lettersOf(4) + lettersOf(3) + lettersOf(2) + (system.adjustTens ? system.adjustTens(tens) : tens);
}

/**
 * Writes a number in Japanese or Chinese: 111 is "百十一" in Japanese, and "一百一十一" in Chinese.
 */
function toIdeographic(value: number, japanese: boolean): string | null {
    if (value > 9999) return null;

    const digits = '零一二三四五六七八九';
    const units = ['', '十', '百', '千'];
    let result = '';
    let skippedZero = false;

    for (let rank = 3; rank >= 0; rank--) {
        const digit = Math.floor(value / Math.pow(10, rank)) % 10;
        if (digit === 0) {
            skippedZero = result !== '';
            continue;
        }
        if (skippedZero && !japanese) {
            result += digits.charAt(0);
        }
        skippedZero = false;

        // "十" alone is ten in both languages. In Chinese, only at the start of the number.
        const omitOne = digit === 1 && rank > 0 && (japanese || (rank === 1 && result === ''));
        result += (omitOne ? '' : digits.charAt(digit)) + units[rank];
    }
    return result;
}
