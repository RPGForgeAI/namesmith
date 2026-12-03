// The free name generator's draws: the same corpus and people as a game's name list, asked for
// by culture, sex, era and script.
import { cultureLabels, ERAS, type Era, namePools, type Script, type Sex } from './corpus.js';
import { drawPerson, familyOf, givenOf, takenNames, THIN } from './draw.js';

let offered: { label: string; scripts: Script[] }[] | null = null;

const eras = new Map<string, Era>();
/**
 * The era a culture's names are drawn from in `script`: the one asked for, or where it has too
 * few given or family names written there, the next later one that has enough. Never another
 * culture.
 */
function eraFor(culture: string, script: Script, era: Era): Era {
  const id = `${culture}:${script}:${era}`;
  let found = eras.get(id);
  if (!found) {
    found =
      ERAS.slice(ERAS.indexOf(era)).find(
        (e) =>
          givenOf(culture, 'f', script, e).length >= THIN &&
          givenOf(culture, 'm', script, e).length >= THIN &&
          familyOf(culture, script, e).length >= THIN,
      ) ?? 'modern';
    eras.set(id, found);
  }
  return found;
}

/** The cultures the name generator offers, each with the scripts it has enough given and family names in. */
export function generatorCultures(): { label: string; scripts: Script[] }[] {
  const scripts: Script[] = ['latin', 'ru', 'ja', 'ko', 'zh'];
  return (offered ??= cultureLabels().map((label) => ({
    label,
    scripts: scripts.filter(
      (script) =>
        script === 'latin' ||
        (givenOf(label, 'f', script, 'modern').length >= THIN &&
          givenOf(label, 'm', script, 'modern').length >= THIN &&
          familyOf(label, script, 'modern').length >= THIN),
    ),
  })));
}

/**
 * Names for the name generator: real ones by how many people held them, or with `invented` made
 * up in the culture's sound. No culture draws each from one picked by weight. Sexes alternate for
 * 'any', so a family name always takes the form its holder's sex gives it.
 */
export function generatorNames(opts: {
  culture: string | null;
  sex: Sex | 'any';
  era: Era;
  script: Script;
  count: number;
  invented: boolean;
  rand?: (() => number) | undefined;
  /** Text whose names are not drawn (a chat so far), word by word. */
  seen?: string | undefined;
}): { full: string; given: string; family: string | null; sex: 'f' | 'm'; culture: string }[] {
  const rand = opts.rand ?? Math.random;
  const taken = takenNames([], opts.seen ?? '');
  // Without a culture, each name's comes from the offered ones written in this script, by weight.
  const pool = generatorCultures()
    .filter((c) => c.scripts.includes(opts.script))
    .map((c) => [c.label, namePools().get(c.label)!.weight] as const);
  const total = pool.reduce((sum, [, w]) => sum + w, 0);
  const anyCulture = () => {
    let at = rand() * total;
    for (const [label, w] of pool) if ((at -= w) < 0) return label;
    return pool.at(-1)![0];
  };
  const seen = new Set<string>();
  return Array.from({ length: opts.count }, (_, i) => {
    const sex: 'f' | 'm' = opts.sex === 'f' || opts.sex === 'm' ? opts.sex : i % 2 ? 'm' : 'f';
    let person;
    // A full name already in the list is drawn again, a few times, before one repeats.
    for (let tries = 0; tries < 5; tries++) {
      const culture = opts.culture ?? anyCulture();
      person = drawPerson(
        {
          sex,
          cultures: [culture],
          era: eraFor(culture, opts.script, opts.era),
          invented: opts.invented,
        },
        opts.script,
        rand,
        taken,
      );
      if (!seen.has(person.full)) break;
    }
    const { given, family, full, cultures } = person!;
    seen.add(full);
    return { full, given, family, sex, culture: cultures[0]! };
  });
}
