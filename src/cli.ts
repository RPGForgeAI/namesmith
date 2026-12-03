#!/usr/bin/env node
// rpgforge-names [culture] [--sex f|m] [--era medieval|early modern|1800s|modern] [--script latin|ru|ja|ko|zh]
//                [--count n] [--invented] [--seed n] [--json] [--cultures]
import { cultures, ERAS, names, type NameOptions } from './index.js';

const args = process.argv.slice(2);
const flag = (n: string) => args.includes(`--${n}`);
const opt = (n: string) => {
  const i = args.indexOf(`--${n}`);
  return i >= 0 ? args[i + 1] : undefined;
};
const valued = new Set(['sex', 'era', 'script', 'count', 'seed']);
const positional = args.filter(
  (a, i) => !a.startsWith('--') && !(i > 0 && valued.has(args[i - 1]!.slice(2))),
);

if (flag('help') || flag('h')) {
  console.log(`usage: rpgforge-names [culture] [--sex f|m] [--era ${ERAS.join('|')}] [--script latin|ru|ja|ko|zh]
                      [--count n] [--invented] [--seed n] [--json] [--cultures]`);
  process.exit(0);
}
if (flag('cultures')) {
  for (const c of cultures())
    console.log(
      `${c.slug.padEnd(28)} ${c.label}${c.scripts.length > 1 ? `  (${c.scripts.join(', ')})` : ''}`,
    );
  process.exit(0);
}
try {
  const out = names({
    culture: positional.join(' ') || undefined,
    sex: opt('sex') as NameOptions['sex'],
    era: opt('era') as NameOptions['era'],
    script: opt('script') as NameOptions['script'],
    count: opt('count') ? Number(opt('count')) : 10,
    invented: flag('invented'),
    seed: opt('seed') ? Number(opt('seed')) : undefined,
  });
  if (flag('json')) console.log(JSON.stringify(out, null, 2));
  else for (const n of out) console.log(`${n.full}  (${n.sex}, ${n.culture})`);
} catch (e) {
  console.error((e as Error).message);
  process.exit(1);
}
