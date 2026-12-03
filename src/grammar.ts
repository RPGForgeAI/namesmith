// A drawn family name fitted to the person: the woman's or man's form where the culture has both.

/** Cultures whose family names take a woman's form (Ivanov / Ivanova, Kowalski / Kowalska). */
export const GENDERED_SURNAMES = new Set([
  'East Slavic',
  'Polish',
  'Czech and Slovak',
  'Balkan',
  'Turkic',
  'Caucasus',
  'Greek',
]);
/** Of those, the ones whose own family names do not gender, only their Russified -ov/-ev ones. */
const RUSSIFIED_ONLY = new Set(['Turkic', 'Caucasus']);
/** Polish and Czech cultures, whose family names gender only by these endings or a womanForm entry. */
const WEST_SLAVIC = new Set(['Polish', 'Czech and Slovak']);
const WEST_SLAVIC_ENDING = /(ski|cki|zki|ский|цкий)$/;

/** Family-name endings, a man's form then a woman's, longest first, Cyrillic and Latin. */
const SURNAME_FORMS: readonly [string, string][] = [
  ['ский', 'ская'],
  ['цкий', 'цкая'],
  ['ов', 'ова'],
  ['ев', 'ева'],
  ['ёв', 'ёва'],
  ['ин', 'ина'],
  ['ын', 'ына'],
  ['sky', 'skaya'],
  ['skiy', 'skaya'],
  ['skoy', 'skaya'],
  ['skoi', 'skaya'],
  ['ской', 'ская'],
  ['ой', 'ая'],
  ['oy', 'aya'],
  ['ski', 'ska'],
  ['cki', 'cka'],
  ['zki', 'zka'],
  ['ov', 'ova'],
  ['ev', 'eva'],
  ['in', 'ina'],
  ['yn', 'yna'],
];

/** Ukrainian adjective names (Levytskyi, Levytska), for East Slavic only: Macedonian -ski is a man's -ska. */
const UKRAINIAN_FORMS: readonly [string, string][] = [
  ['ський', 'ська'],
  ['цький', 'цька'],
  ['skyi', 'ska'],
  ['skyy', 'ska'],
  ['tskyi', 'tska'],
  ['zkyi', 'zka'],
];

/**
 * Greek family names, a man's ending then a woman's, longest first. A woman's form turns back
 * only where no man's name ends the same: many men's names end in -ou or -a themselves (Andreou).
 */
const GREEK_FORMS: readonly [string, string, 'both' | 'to woman'][] = [
  ['opoulos', 'opoulou', 'both'],
  ['idis', 'idou', 'both'],
  ['ides', 'idou', 'to woman'],
  ['ades', 'adou', 'to woman'],
  ['akis', 'aki', 'both'],
  ['os', 'ou', 'to woman'],
  ['is', 'i', 'to woman'],
  ['as', 'a', 'to woman'],
];

function greekSurname(family: string, sex: 'f' | 'm'): string {
  for (const [man, woman, way] of GREEK_FORMS) {
    if (family.endsWith(man)) return sex === 'm' ? family : family.slice(0, -man.length) + woman;
    if (family.endsWith(woman) && way === 'both')
      return sex === 'f' ? family : family.slice(0, -woman.length) + man;
  }
  return family;
}

/**
 * A family name in the form for the person's sex, where its culture genders family names. The
 * lists hold both forms, so either is turned to the other; a name with no gendered ending, or a
 * person of either sex, keeps the name as drawn. `womanForm` maps a man's form to a woman's where
 * no ending tells it (Czech Novák, Nováková).
 */
export function surnameFor(
  family: string,
  sex: 'f' | 'm' | 'u' | 'any',
  cultures: string[],
  womanForm?: Readonly<Record<string, string>>,
): string {
  if (sex !== 'f' && sex !== 'm') return family;
  const own = womanForm?.[family];
  if (own) return sex === 'f' ? own : family;
  if (!cultures.every((c) => GENDERED_SURNAMES.has(c) || c === 'Classical')) return family;
  if (cultures.every((c) => c === 'Greek')) return greekSurname(family, sex);
  // A Roman woman bears her family's nomen in its feminine form (Cornelius, Cornelia).
  if (cultures.every((c) => c === 'Classical'))
    return sex === 'f' && family.endsWith('us') ? `${family.slice(0, -2)}a` : family;
  // A Polish adjective name takes -a for a woman (Górny, Górna); Kuna ends in -a and is a man's too.
  if (sex === 'f' && cultures.every((c) => c === 'Polish') && /[^aeiouy]y$/.test(family))
    return `${family.slice(0, -1)}a`;
  // Turkic and Caucasian names gender only in their Russian -ov/-ev forms (Aydın stays Aydın).
  const forms = cultures.every((c) => RUSSIFIED_ONLY.has(c))
    ? SURNAME_FORMS.filter(([man]) => /(ов|ев|ёв|ov|ev)$/.test(man))
    : cultures.every((c) => WEST_SLAVIC.has(c))
      ? SURNAME_FORMS.filter(([man]) => WEST_SLAVIC_ENDING.test(man))
      : cultures.every((c) => c === 'East Slavic')
        ? [...UKRAINIAN_FORMS, ...SURNAME_FORMS]
        : SURNAME_FORMS;
  for (const [man, woman] of forms) {
    if (family.endsWith(woman)) return sex === 'f' ? family : family.slice(0, -woman.length) + man;
    if (family.endsWith(man)) return sex === 'm' ? family : family.slice(0, -man.length) + woman;
  }
  return family;
}

const LETTERS: Record<string, string> = {
  ø: 'o',
  Ø: 'O',
  æ: 'ae',
  Æ: 'Ae',
  œ: 'oe',
  Œ: 'Oe',
  ß: 'ss',
  ł: 'l',
  Ł: 'L',
  đ: 'd',
  Đ: 'D',
  þ: 'th',
  Þ: 'Th',
  ð: 'd',
  Ð: 'D',
  ı: 'i',
};

/** A name in plain English letters: accents dropped, ø, æ, ß, ł and the like spelled out. */
export const toPlainLetters = (name: string) =>
  name
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .replace(/[øØæÆœŒßłŁđĐþÞðÐı]/g, (ch) => LETTERS[ch]!)
    .replace(/[ʻʼ’]/g, "'");
