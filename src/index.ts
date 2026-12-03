// rpgforge-names: real names by culture, sex and era, weighted by how many people held them,
// or names invented in a culture's sound. Data: Wikidata (CC0).
import { isLoaded, nameData, type RawNameData, setNameData } from './corpus.js';
import { type Era, ERAS, type Script, SCRIPTS, slugOf } from './terms.js';
import { generatorCultures, generatorNames } from './generator.js';

export { ERAS, type Era, type Script, SCRIPTS, slugOf, type RawNameData, setNameData, isLoaded };

export type Culture = { label: string; slug: string; scripts: Script[] };
export type GeneratedName = {
  full: string;
  given: string;
  family: string | null;
  sex: 'f' | 'm';
  culture: string;
};
export type NameOptions = {
  /** A culture's label, slug or a language/country name ("russian", "japan"); left out, any culture by weight. */
  culture?: string | undefined;
  sex?: 'f' | 'm' | 'any' | undefined;
  era?: Era | undefined;
  /** latin, or ru / ja / ko / zh for names written in that script. */
  script?: Script | undefined;
  count?: number | undefined;
  /** Made-up names in the culture's sound, never a real name or an English word. */
  invented?: boolean | undefined;
  /** Same seed, same names. */
  seed?: number | undefined;
  /** Text (a story or chat so far): no given or family name appearing in it as a whole word is drawn. */
  avoid?: string | undefined;
};

/** The cultures on offer, biggest first, each with the scripts it has enough names in. */
export function cultures(): Culture[] {
  return generatorCultures().map((c) => ({ ...c, slug: slugOf(c.label) }));
}

/** Everyday words the corpus's language and country names miss. */
const EXTRA_ALIASES: Record<string, string> = {
  norse: 'Nordic',
  viking: 'Nordic',
  scandinavian: 'Nordic',
  scottish: 'Celtic',
  scots: 'Celtic',
  gaelic: 'Celtic',
  mexican: 'Iberian',
  hispanic: 'Iberian',
  latino: 'Iberian',
  latina: 'Iberian',
  indian: 'South Asian',
  egyptian: 'Arabic',
  arab: 'Arabic',
  arabian: 'Arabic',
  jewish: 'Hebrew',
  israeli: 'Hebrew',
  american: 'English',
  british: 'English',
};

/** The culture `query` means, by label, slug or language/country alias; null when none. */
export function findCulture(query: string): Culture | null {
  const q = query.trim().toLowerCase();
  const all = cultures();
  const direct = all.find((c) => c.label.toLowerCase() === q || c.slug === slugOf(q));
  if (direct) return direct;
  const alias = nameData().aliases[q] ?? EXTRA_ALIASES[q];
  return (alias && all.find((c) => c.label === alias)) || null;
}

function seeded(seed: number): () => number {
  // Mixed first, so small seeds (1, 2, 3) don't start on a low draw.
  let a = Math.imul((seed >>> 0) ^ 0x9e3779b9, 0x85ebca6b) >>> 0;
  a = Math.imul(a ^ (a >>> 13), 0xc2b2ae35) >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** `count` names (12 by default); a full name never repeats within one call. */
export function names(opts: NameOptions = {}): GeneratedName[] {
  const script = opts.script ?? 'latin';
  if (!SCRIPTS.includes(script))
    throw new Error(`Unknown script "${script}": one of ${SCRIPTS.join(', ')}`);
  const era = opts.era ?? 'modern';
  if (!ERAS.includes(era)) throw new Error(`Unknown era "${era}": one of ${ERAS.join(', ')}`);
  let culture: string | null = null;
  if (opts.culture) {
    const found = findCulture(opts.culture);
    if (!found)
      throw new Error(
        `Unknown culture "${opts.culture}". Try: ${cultures()
          .map((c) => c.slug)
          .join(', ')}. For fantasy peoples, pick the culture they sound like and set invented.`,
      );
    if (!found.scripts.includes(script))
      throw new Error(`No ${script} names for ${found.label}: it has ${found.scripts.join(', ')}`);
    culture = found.label;
  }
  return generatorNames({
    culture,
    sex: opts.sex ?? 'any',
    era,
    script,
    count: Math.max(1, Math.min(1000, Math.floor(opts.count ?? 12))),
    invented: opts.invented ?? false,
    rand: opts.seed === undefined ? undefined : seeded(opts.seed),
    seen: opts.avoid,
  });
}

/** One full name. */
export const name = (opts: Omit<NameOptions, 'count'> = {}): string =>
  names({ ...opts, count: 1 })[0]!.full;

let loading: Promise<void> | null = null;
/**
 * Loads the corpus before the first name: in a browser from `url` (data/names.json.gz, gzipped
 * JSON, about 1.9 MB); in Node from the bundled file, so `url` is not needed there.
 */
export function loadNames(url?: string | URL): Promise<void> {
  if (isLoaded()) return Promise.resolve();
  return (loading ??= (async () => {
    if (!url) {
      nameData();
      return;
    }
    const res = await fetch(url);
    if (!res.ok) throw new Error(`Could not load names from ${url}: ${res.status}`);
    const text = await new Response(res.body!.pipeThrough(new DecompressionStream('gzip'))).text();
    setNameData(JSON.parse(text));
  })());
}
