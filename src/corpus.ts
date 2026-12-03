// The real-name corpus (data/names.json.gz, from Wikidata), loaded once: pools by
// culture, native spellings, language aliases and the English words an invented name must not be.
import { ERAS, type Era, type Script } from './terms.js';

export { ERAS, type Era, type Script };

export type Sex = 'f' | 'm' | 'u';
export type Native = Exclude<Script, 'latin'>;
export type Pool = {
  weight: number;
  f: [string, number][];
  m: [string, number][];
  u: [string, number][];
  /** Family names, each weighted by the people holding it. */
  family: [string, number][];
  /** Family names' spellings in each script, from this culture's own bearers (Kai: 甲斐 in Japan only). */
  familySpelled?: Partial<Record<Native, Record<string, string>>>;
  /** Names this culture does not draw in a script: there, their spelling is a neighbor's form. */
  skip?: Partial<Record<Native, string[]>>;
  /** A woman's family name by the man's, where no ending tells it (Czech Novák, Nováková). */
  womanForm?: Record<string, string>;
  /** A country pool's holders per birth era, counting only its own citizens. */
  eras?: Partial<Record<'given' | 'family', Record<string, [number, number, number, number]>>>;
};

type NameData = {
  pools: Map<string, Pool>;
  /** Given names' native spelling by Latin name. */
  spelled: Record<Native, Record<string, string>>;
  /** Language and country names by the pool they mean ("russian" -> East Slavic). */
  aliases: Record<string, string>;
  words: string[];
  /** Holders per birth era (before 1500, 1500-1799, 1800s, from 1900), by given and family name. */
  eras: Record<'given' | 'family', Record<string, [number, number, number, number]>>;
};

/** The corpus as stored in names.json.gz. */
export type RawNameData = {
  pools: Record<string, Pool>;
  spelled: NameData['spelled'];
  aliases: Record<string, string>;
  words: string[];
  eras: NameData['eras'];
};

let data: NameData | null = null;
/** Hands the corpus over; a browser does this after fetching it (loadNames). */
export function setNameData(raw: RawNameData): void {
  data = { ...raw, pools: new Map(Object.entries(raw.pools)) };
}

type NodeModules = {
  readFileSync(url: URL): Uint8Array;
  gunzipSync(buf: Uint8Array): { toString(enc: string): string };
};
/** The bundled data/names.json.gz, read where Node is present; null in a browser. */
function readBundled(): RawNameData | null {
  const get = (globalThis as { process?: { getBuiltinModule?: (id: string) => unknown } }).process
    ?.getBuiltinModule;
  if (!get) return null;
  const { readFileSync } = get('node:fs') as NodeModules;
  const { gunzipSync } = get('node:zlib') as NodeModules;
  return JSON.parse(
    gunzipSync(readFileSync(new URL('../data/names.json.gz', import.meta.url))).toString('utf8'),
  );
}

export function nameData(): NameData {
  if (!data) {
    const raw = readBundled();
    if (!raw) throw new Error('Name data not loaded: call loadNames() first');
    setNameData(raw);
  }
  return data!;
}
export const isLoaded = () => data !== null;

/**
 * Whether a name counts as held in an era: two holders born then, or one where the name lived on
 * into the next era or is rare overall. A lone early holder of a name nobody bore for centuries
 * after is a wrong birth date (an English Geena born before 1500).
 */
const heldThen = (then: number, next: number, all: number) =>
  then >= 2 || (then === 1 && (next > 0 || all <= 3));

/**
 * Names weighted for the eras `era` through `through`: each by the share of its holders born
 * then, a name none held then left out. Modern alone is the corpus as weighted. A name with
 * dated holders among the culture's own citizens is judged by them (Hippolytus, born in 1800s
 * Europe, is no 1800s South Asian name); one with none, by all its holders (medieval Domnall
 * lived before any state).
 */
export function inEra(
  rows: [string, number][],
  kind: 'given' | 'family',
  era: Era,
  through: Era = era,
  culture?: string,
): [string, number][] {
  if (era === 'modern') return rows;
  const [from, to] = [ERAS.indexOf(era), ERAS.indexOf(through)];
  const held = nameData().eras[kind];
  const own = culture ? namePools().get(culture)?.eras?.[kind] : undefined;
  return rows.flatMap(([n, w]) => {
    const c = own?.[n] ?? held[n];
    if (!c) return [];
    const then = c.slice(from, to + 1).reduce((a, b) => a + b, 0);
    const all = c[0] + c[1] + c[2] + c[3];
    return heldThen(then, c[to + 1] ?? 0, all) ? [[n, (w * then) / all] as [string, number]] : [];
  });
}

/** The pools by culture label, read once. */
/**
 * Given names for each sex a pool needs to be a culture at all: with fewer, its real names repeat
 * within a few draws and its invented ones come out as real names.
 */
const POOL_MIN = 40;
let usable: { from: Map<string, Pool>; pools: Map<string, Pool> } | null = null;
/** The cultures' pools, without the ones too small to draw from (their names stay known). */
export function namePools(): Map<string, Pool> {
  const all = nameData().pools;
  if (usable?.from !== all)
    usable = {
      from: all,
      pools: new Map(
        [...all].filter(([, p]) => Math.min(p.f.length, p.m.length) + p.u.length >= POOL_MIN),
      ),
    };
  return usable.pools;
}

/** The culture labels a token may name, biggest pools first. */
export function cultureLabels(): string[] {
  return [...namePools()].sort(([, a], [, b]) => b.weight - a.weight).map(([label]) => label);
}

let known: Set<string> | null = null;
/** Every real name in every script, and every English word, lower case: an invented name is none. */
export function knownNames(): Set<string> {
  const { pools: all, spelled, words } = nameData();
  known ??= new Set([
    ...[...all.values()].flatMap((p) => [...p.f, ...p.m, ...p.u].map(([n]) => n.toLowerCase())),
    ...[...all.values()].flatMap((p) => p.family.map(([n]) => n.toLowerCase())),
    ...[...all.values()].flatMap((p) =>
      Object.values(p.familySpelled ?? {}).flatMap((m) =>
        Object.values(m).map((n) => n.toLowerCase()),
      ),
    ),
    ...Object.values(spelled).flatMap((m) => Object.values(m).map((n) => n.toLowerCase())),
    ...words,
  ]);
  return known;
}

let nameCultures: Map<string, string[]> | null = null;
/** The cultures a real given name belongs to, by any of its spellings. */
export function culturesOfName(word: string): string[] {
  if (!nameCultures) {
    nameCultures = new Map();
    const { spelled } = nameData();
    for (const [culture, pool] of namePools())
      for (const [n] of [...pool.f, ...pool.m, ...pool.u])
        for (const spelling of [n, ...Object.values(spelled).map((m) => m[n])]) {
          if (!spelling) continue;
          const key = spelling.toLowerCase();
          const held = nameCultures.get(key) ?? [];
          if (!held.includes(culture)) nameCultures.set(key, [...held, culture]);
        }
  }
  return nameCultures.get(word.toLowerCase()) ?? [];
}

/** How many of the people named in `names` come from each culture, read off their given names. */
export function culturesAmong(names: readonly string[]): Map<string, number> {
  const counts = new Map<string, number>();
  for (const name of names) {
    const cultures = name
      .split(/[\s・·]+/)
      .map(culturesOfName)
      .find((c) => c.length);
    for (const c of cultures ?? []) counts.set(c, (counts.get(c) ?? 0) + 1 / cultures!.length);
  }
  return counts;
}
