// Drawing people: real names by how many people held them, or names invented in a culture's sound.
import { invent, trainChain, type Chain } from './chain.js';
import { surnameFor, toPlainLetters } from './grammar.js';
import {
  ERAS,
  inEra,
  type Era,
  knownNames,
  nameData,
  namePools,
  type Native,
  type Script,
  type Sex,
} from './corpus.js';

const chains = new Map<string, Chain>();
function chainOf(cacheKey: string, names: () => [string, number][], order?: number): Chain {
  const id = `${cacheKey}:${order ?? 'auto'}`;
  let chain = chains.get(id);
  if (!chain) chains.set(id, (chain = trainChain(oneWriting(core(names())), order, knownNames())));
  return chain;
}

/**
 * The names a chain learns a pool's sound from: the most-held ones covering 80% of its holders,
 * and never fewer than 500. A big pool's long tail is mostly names a few citizens brought from
 * elsewhere (a Nordic Ulrique), which make its invented names sound foreign; a small pool keeps
 * every name, or its chain can make little that is not already a real name.
 */
const CORE_SHARE = 0.8;
const CORE_MIN = 500;
function core(rows: [string, number][]): [string, number][] {
  const total = rows.reduce((sum, [, w]) => sum + w, 0);
  const sorted = [...rows].sort((a, b) => b[1] - a[1]);
  let covered = 0;
  return sorted.filter(([, w], i) => (covered += w) - w < CORE_SHARE * total || i < CORE_MIN);
}

/**
 * An invented name from `names`: order 1 first, since a short name from a big pool's order-2
 * chain is nearly always a real one; order 2 when order 1 makes none.
 */
function inventFrom(
  cacheKey: string,
  names: () => [string, number][],
  rand: () => number,
  taken: Taken,
): string | null {
  for (const order of [1, undefined]) {
    const made = invent(chainOf(cacheKey, names, order), rand, taken);
    if (made) return made;
  }
  return null;
}

/** Kanji, hiragana, katakana, Hangul or other: a chain learns one writing, not a mix of them. */
const writingOf = (name: string) =>
  /^[\u3400-\u9fff\u3005]+$/.test(name)
    ? 'han'
    : /^[\u3040-\u309f]+$/.test(name)
      ? 'hira'
      : /^[\u30a0-\u30ff]+$/.test(name)
        ? 'kata'
        : 'other';

/** The names in the writing most of them use. */
function oneWriting(names: [string, number][]): [string, number][] {
  const groups = new Map<string, [string, number][]>();
  for (const row of names)
    groups.set(writingOf(row[0]), [...(groups.get(writingOf(row[0])) ?? []), row]);
  return [...groups.values()].sort((a, b) => b.length - a.length)[0] ?? [];
}

/**
 * Japanese writes Japanese names in kanji or kana, Chinese names in kanji, everyone else's in
 * katakana; a spelling in another writing (a Latin name that is also a Japanese surname) is out.
 */
function fitsJapanese(culture: string, spelling: string): boolean {
  if (culture === 'Japanese') return true;
  return writingOf(spelling) === (culture === 'Chinese' ? 'han' : 'kata');
}

/** A spelling of `name` in `script` fit for `culture`, if there is one. */
function spell(name: string, culture: string, script: Script): string | undefined {
  if (script === 'latin') return nativelyWritten(name, culture) ? name : undefined;
  const spelling = nameData().spelled[script][name];
  return spelling && (script !== 'ja' || fitsJapanese(culture, spelling)) ? spelling : undefined;
}

/**
 * Whether an East Asian culture's romanised name is one its people write in their own script; a
 * name in such a pool without one is a foreign name its citizens hold (Macey). Other names pass.
 */
function nativelyWritten(name: string, culture: string): boolean {
  const own = { Japanese: 'ja', Korean: 'ko', Chinese: 'zh' }[culture] as Native | undefined;
  if (!own) return true;
  const spelling = nameData().spelled[own][name];
  if (!spelling) return false;
  if (own === 'ko') return /^[\uac00-\ud7af]+$/.test(spelling);
  return own === 'zh'
    ? writingOf(spelling) === 'han'
    : writingOf(spelling) !== 'other' && writingOf(spelling) !== 'kata';
}

const skips = new Map<string, Set<string>>();
/** The names `culture` does not draw in `script` (family names keyed "family:<name>"). */
function skipped(culture: string, script: Script): Set<string> {
  const key = `${culture}:${script}`;
  let set = skips.get(key);
  if (!set) {
    const list = script === 'latin' ? [] : (namePools().get(culture)!.skip?.[script] ?? []);
    skips.set(key, (set = new Set(list)));
  }
  return set;
}

/**
 * Names held in `era`; where too few were (a culture its records barely reach), the eras after
 * it are taken in one by one until enough are.
 */
function heldIn(rows: [string, number][], kind: 'given' | 'family', era: Era, culture: string) {
  const enough = Math.min(ERA_FLOOR, rows.length / 2);
  for (const through of ERAS.slice(ERAS.indexOf(era))) {
    const held = inEra(rows, kind, era, through, culture);
    if (held.length >= enough) return held;
  }
  return rows;
}
const ERA_FLOOR = 15;

/**
 * A culture's given names for a sex held in `era`, spelled in `script`; names with no spelling
 * there drop out.
 */
export function givenOf(
  culture: string,
  sex: Sex | 'any',
  script: Script,
  era: Era,
): [string, number][] {
  const pool = namePools().get(culture)!;
  const all = sex === 'any' ? [...pool.f, ...pool.m, ...pool.u] : [...pool[sex], ...pool.u];
  const rows = heldIn(all, 'given', era, culture);
  const skip = skipped(culture, script);
  return rows.flatMap(([n, w]) => {
    if (skip.has(n)) return [];
    const spelled = spell(n, culture, script);
    return spelled ? [[spelled, w] as [string, number]] : [];
  });
}

/** A culture's family names held in `era`, spelled in `script`, weighted. */
export function familyOf(culture: string, script: Script, era: Era): [string, number][] {
  const pool = namePools().get(culture)!;
  const rows = heldIn(pool.family, 'family', era, culture);
  if (script === 'latin') return rows;
  const skip = skipped(culture, script);
  return rows.flatMap(([n, w]) => {
    if (skip.has(`family:${n}`)) return [];
    const spelled = pool.familySpelled?.[script]?.[n];
    return spelled && (script !== 'ja' || fitsJapanese(culture, spelled))
      ? [[spelled, w] as [string, number]]
      : [];
  });
}

/** Fewer given names than this in a script, and the culture is too thin to draw from there. */
export const THIN = 10;

/** Names a new one must not be: some held by name, some by the text they already appear in. */
export type Taken = {
  has(name: string): boolean;
  add(name: string): void;
  /** Within one letter of a name added: changed, added or dropped (Peredydd, Peredudd). */
  near(name: string): boolean;
};

const isLetter = (ch: string | undefined) => !!ch && /\p{L}/u.test(ch);

/**
 * Taken names: those added, and any that appear as a whole word in `seen` (the conversation the
 * reply answers, so a run never draws a name its world already holds).
 */
export function takenNames(names: Iterable<string> = [], seen = ''): Taken {
  // Compared in plain letters: an English list prints Itō as Ito.
  const key = (name: string) => toPlainLetters(name).toLowerCase();
  const set = new Set([...names].map(key));
  const added: string[] = [];
  const text = key(seen);
  const inText = (name: string) => {
    for (let at = text.indexOf(name); at !== -1; at = text.indexOf(name, at + 1))
      if (!isLetter(text[at - 1]) && !isLetter(text[at + name.length])) return true;
    return false;
  };
  return {
    has: (name) => set.has(key(name)) || inText(key(name)),
    add: (name) => {
      set.add(key(name));
      added.push(key(name));
    },
    near: (name) => added.some((other) => oneEditApart(key(name), other)),
  };
}

/** Whether two words differ by at most one letter changed, added or dropped. */
function oneEditApart(a: string, b: string): boolean {
  if (Math.abs(a.length - b.length) > 1) return false;
  let i = 0;
  while (i < a.length && a[i] === b[i]) i++;
  if (a.length === b.length) return a.slice(i + 1) === b.slice(i + 1);
  return a.length > b.length ? a.slice(i + 1) === b.slice(i) : a.slice(i) === b.slice(i + 1);
}

const NOTHING_TAKEN: Taken = { has: () => false, add: () => {}, near: () => false };

/** A pick by weight; one taken is drawn again, a few times, before the open ones are counted out. */
function weightedPick(rows: readonly [string, number][], rand: () => number, avoid: Taken) {
  const draw = (from: readonly [string, number][]) => {
    let total = 0;
    for (const [, w] of from) total += w;
    let at = rand() * total;
    for (const [name, w] of from) if ((at -= w) < 0) return name;
    return from.at(-1)?.[0] ?? null;
  };
  for (let tries = 0; tries < 20; tries++) {
    const name = draw(rows);
    if (name === null || !avoid.has(name)) return name;
  }
  return draw(rows.filter(([n]) => !avoid.has(n)));
}

/** A culture by weight among those with enough names spelled in `script`. */
function randomPool(rand: () => number, script: Script, sex: Sex | 'any', era: Era): string {
  const rows = [...namePools()]
    .filter(([label]) => givenOf(label, sex, script, era).length >= THIN)
    .map(([label, p]) => [label, p.weight] as [string, number]);
  return weightedPick(rows, rand, NOTHING_TAKEN)!;
}

/** `spiced`: a real person whose given name is still made up in their culture's sound. */
type Spec = {
  sex: Sex | 'any';
  cultures: string[];
  era: Era;
  invented: boolean;
  spiced?: boolean;
};

type Person = {
  given: string;
  family: string | null;
  full: string;
  sex: Sex | 'any';
  cultures: string[];
};

const EAST_ASIAN = new Set(['Japanese', 'Korean', 'Chinese']);
/** Cultures whose names go family first in Latin and Cyrillic writing too (Wang Fang, Ким Минсу). */
const FAMILY_FIRST = new Set(['Korean', 'Chinese']);
/** Where each East Asian script writes its own people's names family first, unspaced. */
const OWN_CULTURE: Partial<Record<Script, string>> = {
  ja: 'Japanese',
  ko: 'Korean',
  zh: 'Chinese',
};
/** What stands between given and family name of a person from elsewhere. */
const JOIN: Record<Script, string> = { latin: ' ', ru: ' ', ja: '・', ko: ' ', zh: '·' };

/**
 * The full name in the script's order: East Asian names family first in East Asian scripts, run
 * together in Chinese characters, or for the script's own people where the writing changes between
 * the two; Chinese and Korean names family first everywhere; every other name given first.
 */
function fullName(given: string, family: string | null, cultures: string[], script: Script) {
  if (!family) return given;
  const join = JOIN[script];
  if (script === 'latin' || script === 'ru')
    return cultures.every((c) => FAMILY_FIRST.has(c))
      ? `${family}${join}${given}`
      : `${given}${join}${family}`;
  if (!cultures.every((c) => EAST_ASIAN.has(c))) return `${given}${join}${family}`;
  const bothHan = writingOf(given) === 'han' && writingOf(family) === 'han';
  if (bothHan) return `${family}${given}`;
  if (!cultures.every((c) => c === OWN_CULTURE[script])) return `${family}${join}${given}`;
  // The script's own people run together where the writing changes between the two (佐藤ひでお);
  // two names in the same kana take a space, or nothing shows where one ends (ふかさわ かつまさ).
  const kana = writingOf(given);
  return (kana === 'hira' || kana === 'kata') && kana === writingOf(family)
    ? `${family} ${given}`
    : `${family}${given}`;
}

export function drawPerson(spec: Spec, script: Script, rand: () => number, taken: Taken): Person {
  const { sex, era } = spec;
  const wanted = spec.cultures.filter((c) => givenOf(c, sex, script, era).length >= THIN);
  const cultures = wanted.length ? wanted : [randomPool(rand, script, sex, era)];
  const blend = cultures.length > 1;
  const id = `${script}:${era}:${cultures.join('+')}`;
  const real = () => weightedPick(givenOf(cultures[0]!, sex, script, era), rand, taken);
  let given: string | null = !blend && !spec.invented && !spec.spiced ? real() : null;
  given ??= inventFrom(
    `${id}:${sex}`,
    () => cultures.flatMap((c) => givenOf(c, sex, script, era)),
    rand,
    taken,
  );
  // With every name of the pool taken, one repeats rather than none being drawn.
  given ??=
    real() ?? weightedPick(givenOf(cultures[0]!, sex, script, era), rand, NOTHING_TAKEN) ?? '?';
  taken.add(given);
  const families = cultures.flatMap((c) => familyOf(c, script, era));
  let family: string | null = null;
  if (families.length) {
    family =
      blend || spec.invented ? inventFrom(`${id}:family`, () => families, rand, taken) : null;
    family ??= weightedPick(families, rand, taken) ?? weightedPick(families, rand, NOTHING_TAKEN)!;
    const womanForm = blend ? undefined : namePools().get(cultures[0]!)!.womanForm;
    // Both forms are taken: a Sopoulos drawn again would come out as the same Sopoulou.
    taken.add(family);
    family = surnameFor(family, sex, cultures, womanForm);
    taken.add(family);
  }
  return { given, family, full: fullName(given, family, cultures, script), sex, cultures };
}
