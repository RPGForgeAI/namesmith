// Invented names: a syllable Markov chain trained on a pool's real names, so a made-up name keeps
// that pool's sound. A hyphen is its own token between name parts, never inside a syllable. In
// kana, Hangul and Chinese characters each character is a syllable.

/** Consonant spellings that count as one consonant, so a lone one starts the next syllable (Ta-ke-shi). */
const DIGRAPHS = ['sch', 'sh', 'ch', 'th', 'ph', 'kh', 'gh', 'zh', 'ck', 'qu'];
const HYPHEN = '-';
const START = '^';
const END = '$';
const MAX_SYLLABLES = 12;
/**
 * The share of a pool's names an invention may be as long as. Nearly all, not most: a pool of
 * short names (German family names) can make few new ones that short, so its longer compounds
 * (Langemann) are its room to invent.
 */
const LENGTH_SHARE = 0.97;
/** Draws before giving up: most come out as some real name, and each is cheap. */
const TRIES = 2000;

const isVowel = (ch: string) => {
  const base = ch.normalize('NFD')[0]!.toLowerCase();
  return 'aeiouyаеёиоуыэюяєії'.includes(base) || 'æøœ'.includes(ch);
};

/** Kana, Hangul and Chinese characters: scripts written a syllable to a character. */
export const SYLLABIC = /[\u3040-\u30ff\u31f0-\u31ff\u3400-\u4dbf\u4e00-\u9fff\uac00-\ud7af]/;
/** What joins the parts of a double name, in Latin or East Asian writing. */
const JOINER = /[-・· ]/;

/**
 * One name part split on its vowel nuclei. Between two nuclei, one consonant starts the next
 * syllable; a cluster gives its first letter to the coda and the rest to the next onset (Ed-ward).
 */
export function syllables(part: string): string[] {
  const w = part.toLowerCase();
  const units: string[] = [];
  for (let i = 0; i < w.length;) {
    const digraph = DIGRAPHS.find((d) => w.startsWith(d, i));
    units.push(digraph ?? w[i]!);
    i += digraph?.length ?? 1;
  }
  const vowel = units.map((u) => u.length === 1 && isVowel(u));
  const nuclei: [number, number][] = [];
  for (let i = 0; i < units.length; i++) {
    if (!vowel[i]) continue;
    const start = i;
    while (i + 1 < units.length && vowel[i + 1]) i++;
    nuclei.push([start, i + 1]);
  }
  if (!nuclei.length) return [w];
  const cuts = nuclei.slice(1).map(([start], k) => {
    const end = nuclei[k]![1];
    return start - end <= 1 ? end : end + 1;
  });
  const parts: string[] = [];
  let prev = 0;
  for (const cut of [...cuts, units.length]) {
    parts.push(units.slice(prev, cut).join(''));
    prev = cut;
  }
  return parts;
}

/** A whole name as tokens: each part's syllables, hyphen tokens between parts. */
const tokens = (name: string) =>
  SYLLABIC.test(name)
    ? [...name]
    : name
        .split(HYPHEN)
        .filter(Boolean)
        .flatMap((part, i) => [...(i ? [HYPHEN] : []), ...syllables(part)]);

export type Chain = {
  order: number;
  next: Map<string, Map<string, number>>;
  /** Real names and words, lower case: an invention that comes out as one is drawn again. */
  known: ReadonlySet<string>;
  /** Kana, Hangul or Chinese: names run 2-4 characters. */
  syllabic: boolean;
  /** The pool writes a capital after a hyphen (Jean-Luc), not lower case (Tae-ha). */
  capitalAfterHyphen: boolean;
  /** Syllables the pool's names keep within (LENGTH_SHARE of them): no invention is longer. */
  maxSyllables: number;
  /** Letters the pool's names keep within (LENGTH_SHARE of them), at least 8: no invention is longer. */
  maxLetters: number;
  /** The names it learned from, lower case: a new name is none of them run together or with a start added. */
  own: ReadonlySet<string>;
  /** Letters beyond a-z the pool's own names use (in 1% or more, by weight): no others appear. */
  letters: ReadonlySet<string>;
};

/** Letters beyond a-z found in at least `share` of the names, by root weight. */
function ownLetters(names: readonly [string, number][], share: number): Set<string> {
  const held = new Map<string, number>();
  let total = 0;
  for (const [name, w] of names) {
    total += Math.sqrt(w);
    for (const ch of new Set(name.toLowerCase()))
      if (/[^a-z' -]/.test(ch)) held.set(ch, (held.get(ch) ?? 0) + Math.sqrt(w));
  }
  return new Set([...held].filter(([, n]) => n >= share * total).map(([ch]) => ch));
}

/** How many syllables cover `share` of the names by weight. */
function covering(
  names: readonly [string, number][],
  share: number,
  size: (name: string) => number,
): number {
  const byCount = new Map<number, number>();
  let total = 0;
  for (const [name, w] of names) {
    const n = size(name);
    byCount.set(n, (byCount.get(n) ?? 0) + Math.sqrt(w));
    total += Math.sqrt(w);
  }
  let covered = 0;
  for (const n of [...byCount.keys()].sort((a, b) => a - b)) {
    covered += byCount.get(n)!;
    if (covered >= share * total) return n;
  }
  return MAX_SYLLABLES;
}

const key = (ctx: string[]) => ctx.join('\u0001');

/**
 * A chain over weighted `rows`, each name's steps counted by the root of its weight, so common
 * names set the sound more than rare ones without a few repeating whole: order 2 when there are enough names to hold it, else order 1. Where
 * double names are the minority (Jean-Luc) they are left out, or the chain only pairs their
 * halves again; where they are the rule (Tae-ha) they stay.
 */
export function trainChain(
  rows: readonly [string, number][],
  order?: number,
  known: ReadonlySet<string> = new Set(rows.map(([n]) => n.toLowerCase())),
): Chain {
  const single = rows.filter(([n]) => !JOINER.test(n));
  const names = single.length * 2 >= rows.length ? single : rows;
  order ??= names.length >= 300 ? 2 : 1;
  const next = new Map<string, Map<string, number>>();
  let capitals = 0;
  let hyphened = 0;
  for (const [name, w] of names) {
    const weight = Math.sqrt(w);
    const after = name.split(HYPHEN)[1];
    if (after) {
      hyphened++;
      if (after[0] === after[0]!.toUpperCase()) capitals++;
    }
    const toks = [...Array<string>(order).fill(START), ...tokens(name), END];
    for (let i = order; i < toks.length; i++) {
      const ctx = key(toks.slice(i - order, i));
      const counts = next.get(ctx) ?? new Map<string, number>();
      counts.set(toks[i]!, (counts.get(toks[i]!) ?? 0) + weight);
      next.set(ctx, counts);
    }
  }
  return {
    order,
    next,
    known,
    syllabic: names.some(([n]) => SYLLABIC.test(n)),
    capitalAfterHyphen: capitals * 2 >= hyphened,
    maxSyllables: covering(
      names,
      LENGTH_SHARE,
      (n) => tokens(n).filter((t) => t !== HYPHEN).length,
    ),
    // Never under 8, so a pool of short names still has room for new ones.
    maxLetters: Math.max(
      8,
      covering(names, LENGTH_SHARE, (n) => [...n.replace(HYPHEN, '')].length),
    ),
    letters: ownLetters(names, 0.01),
    own: new Set(names.map(([n]) => n.toLowerCase())),
  };
}

/** Every known name, sorted, to find the names a word begins (one array per known set). */
const sortedKnown = new WeakMap<ReadonlySet<string>, string[]>();

/** Whether a known name begins with `part` and goes on: Christodou is Christodoulou cut off. */
function cutOff(part: string, known: ReadonlySet<string>): boolean {
  let sorted = sortedKnown.get(known);
  if (!sorted) sortedKnown.set(known, (sorted = [...known].sort()));
  let lo = 0;
  let hi = sorted.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (sorted[mid]! < part) lo = mid + 1;
    else hi = mid;
  }
  const next = sorted[lo] === part ? sorted[lo + 1] : sorted[lo];
  return next?.startsWith(part) ?? false;
}

/**
 * Whether a part reads as real names spliced: a whole name of five letters or more with a start
 * added (Jakevin, A-samuel), or two names of three letters or more run together (George-ron).
 * An ending added to a name stays: that is how names grow (Kristin, Kristinna).
 */
function spliced(part: string, own: ReadonlySet<string>): boolean {
  for (let at = 1; at <= part.length - 5; at++) if (own.has(part.slice(at))) return true;
  for (let at = 3; at <= part.length - 3; at++)
    if (own.has(part.slice(0, at)) && own.has(part.slice(at))) return true;
  return false;
}

function pick(counts: Map<string, number>, rand: () => number): string {
  let total = 0;
  for (const n of counts.values()) total += n;
  let at = rand() * total;
  for (const [tok, n] of counts) if ((at -= n) < 0) return tok;
  return [...counts.keys()].pop()!;
}

/** A capital first letter, and after a one-letter prefix with an apostrophe (O'Neill, D'Arcy). */
const capital = (s: string): string =>
  s[1] === "'"
    ? s[0]!.toUpperCase() + "'" + capital(s.slice(2))
    : s.charAt(0).toUpperCase() + s.slice(1);

/** Letters an invented name must not hold: a made-up name that reads as a slur or an obscenity. */
const RUDE =
  /arse|shit|fuck|cunt|piss|twat|wank|nigg|slut|whore|rape|cock|dick|penis|anus|bitch|nazi|homo|fag/;

/**
 * One invented name, 4-8 letters in at most 3 syllables (2-4 syllabic characters), neither a real
 * name nor a word, using only letters its culture's own names use (a Greek pool's Šaković is a
 * citizen's, not a Greek sound), with no syllable said twice in a row and at most one hyphen: short enough to
 * remember. Null when the chain cannot make one.
 */
export function invent(
  chain: Chain,
  rand: () => number,
  avoid?: { has(name: string): boolean; near?(name: string): boolean },
): string | null {
  for (let tries = 0; tries < TRIES; tries++) {
    const out = Array<string>(chain.order).fill(START);
    for (let n = 0; n < MAX_SYLLABLES; n++) {
      const counts = chain.next.get(key(out.slice(-chain.order)));
      const tok = counts ? pick(counts, rand) : END;
      if (tok === END) break;
      out.push(tok);
    }
    const parts = out.slice(chain.order);
    if (parts.some((p, i) => i > 0 && p === parts[i - 1])) continue;
    const name = parts.join('');
    const pieces = name.split(HYPHEN);
    if (pieces.length > 2 || pieces.some((p) => p.length < 2)) continue;
    const letters = [...name.replace(HYPHEN, '')].length;
    // Three letters (Tha, Mer) read as a cut-off name, not a short one.
    if (chain.syllabic ? letters < 2 || letters > 4 : letters < 4 || letters > chain.maxLetters)
      continue;
    if (
      !chain.syllabic &&
      [...name.toLowerCase()].some((ch) => /[^a-z' -]/.test(ch) && !chain.letters.has(ch))
    )
      continue;
    const said = parts.filter((p) => p !== HYPHEN).length;
    if (said > chain.maxSyllables || (!chain.syllabic && said > 3)) continue;
    // NFC: a capital made from a lower-case letter can come apart (Turkish i̇ gives I and a dot).
    const shown = pieces
      .map((p, i) => (i === 0 || chain.capitalAfterHyphen ? capital(p) : p))
      .join(HYPHEN)
      .normalize('NFC');
    const lower = shown.toLowerCase();
    if (chain.known.has(lower) || avoid?.has(lower) || RUDE.test(lower)) continue;
    if (
      !chain.syllabic &&
      lower.split(HYPHEN).some((p) => cutOff(p, chain.known) || spliced(p, chain.own))
    )
      continue;
    // Not one letter off a name already drawn: two of them read as a typo. Kana and Hangul names
    // are too short for that to mean anything.
    if (!chain.syllabic && avoid?.near?.(lower)) continue;
    return shown;
  }
  return null;
}
