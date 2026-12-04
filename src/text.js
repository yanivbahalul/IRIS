const INVISIBLE = /[­​-‍⁠-⁤﻿\u{E0000}-\u{E007F}\u{E0100}-\u{E01EF}]/gu;
const BIDI = /[‪-‮⁦-⁩]/g;
const MARKS = /[‎‏]/g;
const SPLIT = /[A-Za-z֐-׿](?:[­​-‍⁠-⁤﻿\u{E0000}-\u{E007F}\u{E0100}-\u{E01EF}])+[A-Za-z֐-׿]/gu;
const FOREIGN_LOOKALIKE = /[Ͱ-ϿЀ-ԯɡᎠ-᏿]/; // Greek, Cyrillic, Cherokee
const WORD = /[\p{L}\p{N}_]+/gu;

// shortcut: common look-alike letters only; load the full Unicode confusables list if needed
const CONFUSABLES = {
  'а': 'a', 'е': 'e', 'о': 'o', 'р': 'p', 'с': 'c', 'у': 'y', 'х': 'x', 'і': 'i', 'ј': 'j', 'ѕ': 's',
  'ԁ': 'd', 'ӏ': 'l', 'һ': 'h', 'ԛ': 'q', 'ԝ': 'w', 'ɡ': 'g',
  'α': 'a', 'ο': 'o', 'ν': 'v', 'ρ': 'p', 'τ': 't', 'ι': 'i', 'κ': 'k', 'υ': 'u', 'ε': 'e',
  'А': 'A', 'В': 'B', 'Е': 'E', 'К': 'K', 'М': 'M', 'Н': 'H', 'О': 'O', 'Р': 'P', 'С': 'C', 'Т': 'T', 'Х': 'X',
  'Α': 'A', 'Β': 'B', 'Ε': 'E', 'Ζ': 'Z', 'Η': 'H', 'Ι': 'I', 'Κ': 'K', 'Μ': 'M', 'Ν': 'N', 'Ο': 'O', 'Ρ': 'P', 'Τ': 'T', 'Χ': 'X',
  'Ꭺ': 'A', 'Ᏼ': 'B', 'Ꮯ': 'C', 'Ꭰ': 'D', 'Ꭼ': 'E', 'Ꮐ': 'G', 'Ꮋ': 'H', 'Ꭻ': 'J', 'Ꮶ': 'K', 'Ꮮ': 'L', 'Ꮇ': 'M', 'Ꮲ': 'P', 'Ꮢ': 'R', 'Ꮪ': 'S', 'Ꭲ': 'T', 'Ꮩ': 'V', 'Ꮃ': 'W', 'Ꮓ': 'Z',
};

/** What a person sees: invisible characters removed, fancy forms (ｐａｙｐａｌ, ℙ) folded to normal. */
function clean(text) {
  return String(text || '').replace(INVISIBLE, '').replace(BIDI, '').replace(MARKS, '').normalize('NFKC');
}

/** Compare-form: clean + look-alike letters mapped to Latin + lower case. "РаyPаl" -> "paypal". */
function skeleton(text) {
  return Array.from(clean(text), (c) => CONFUSABLES[c] || c).join('').toLowerCase();
}

/** How many times an invisible character sits inside a word. */
function hiddenSplits(text) {
  return (String(text || '').match(SPLIT) || []).length;
}

/** Words that mix Latin letters with look-alike Greek/Russian letters, e.g. 'Pаypal'. */
function mixedWords(text) {
  const words = clean(text).match(WORD) || [];
  // a spoof swaps single letters for twins (pаypal); a Latin word glued to a real Russian word (pageДля) has foreign letters with no twin
  const foreign = (w) => [...w].filter((c) => FOREIGN_LOOKALIKE.test(c));
  return [...new Set(words.filter((w) => /[A-Za-z]/.test(w) && foreign(w).length && foreign(w).every((c) => CONFUSABLES[c])))];
}

/** xn--pypal-4ve.com -> pаypal.com (the letters the browser shows). */
function unicodeHost(host) {
  try {
    return host.split('.').map((p) => (p.startsWith('xn--') ? punycodeDecode(p.slice(4)) : p)).join('.');
  } catch (e) {
    return host;
  }
}

function punycodeDecode(input) {
  const base = 36, tMin = 1, tMax = 26, skew = 38, damp = 700;
  const adapt = (delta, num, first) => {
    delta = first ? Math.floor(delta / damp) : delta >> 1;
    delta += Math.floor(delta / num);
    let k = 0;
    for (; delta > ((base - tMin) * tMax) >> 1; k += base) delta = Math.floor(delta / (base - tMin));
    return k + Math.floor(((base - tMin + 1) * delta) / (delta + skew));
  };
  const digit = (c) => (c - 48 < 10 ? c - 22 : c - 65 < 26 ? c - 65 : c - 97 < 26 ? c - 97 : base);
  const out = [];
  let n = 128, i = 0, bias = 72;
  let b = input.lastIndexOf('-');
  if (b < 0) b = 0;
  for (let j = 0; j < b; j++) out.push(input.charCodeAt(j));
  for (let idx = b > 0 ? b + 1 : 0; idx < input.length;) {
    const oldi = i;
    for (let w = 1, k = base; ; k += base) {
      if (idx >= input.length) throw new Error('bad punycode');
      const d = digit(input.charCodeAt(idx++));
      if (d >= base) throw new Error('bad punycode');
      i += d * w;
      const t = k <= bias ? tMin : k >= bias + tMax ? tMax : k - bias;
      if (d < t) break;
      w *= base - t;
    }
    bias = adapt(i - oldi, out.length + 1, oldi === 0);
    n += Math.floor(i / (out.length + 1));
    i %= out.length + 1;
    out.splice(i++, 0, n);
  }
  return String.fromCodePoint(...out);
}
