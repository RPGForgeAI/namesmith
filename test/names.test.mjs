import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cultures, findCulture, name, names } from '../src/index.ts';

test('cultures are offered with slugs and scripts', () => {
  const all = cultures();
  assert.ok(all.length > 20);
  assert.ok(all.every((c) => c.slug && c.scripts.includes('latin')));
});

test('aliases resolve', () => {
  assert.equal(findCulture('russian')?.label, 'East Slavic');
  assert.equal(findCulture('norse')?.label, 'Nordic');
  assert.equal(findCulture('east-slavic')?.label, 'East Slavic');
  assert.equal(findCulture('klingon'), null);
});

test('irish draws Irish names, not the Celtic languages pool', () => {
  assert.equal(findCulture('irish')?.label, 'Irish');
  assert.equal(findCulture('ireland')?.label, 'Irish');
  assert.equal(findCulture('breton')?.label, 'Celtic');
  const family = new Set(names({ culture: 'irish', count: 200, seed: 1 }).map((n) => n.family));
  for (const breton of ['Quillévéré', 'Ravalec', 'Plouhinec'])
    assert.ok(!family.has(breton), breton);
});

test('count, sex and culture are honoured, no repeats', () => {
  const out = names({ culture: 'french', sex: 'm', count: 20 });
  assert.equal(out.length, 20);
  assert.ok(out.every((n) => n.sex === 'm' && n.culture === 'French'));
  assert.equal(new Set(out.map((n) => n.full)).size, 20);
});

test('same seed, same names', () => {
  assert.deepEqual(
    names({ culture: 'german', seed: 42, count: 5 }),
    names({ culture: 'german', seed: 42, count: 5 }),
  );
});

test('native scripts', () => {
  assert.match(name({ culture: 'russian', script: 'ru' }), /[Ѐ-ӿ]/);
  assert.match(name({ culture: 'korean', script: 'ko' }), /[가-힯]/);
});

test('bad input says what is allowed', () => {
  assert.throws(() => names({ culture: 'klingon' }), /Try: english/);
  assert.throws(() => names({ era: 'future' }), /one of medieval/);
});

test("a woman takes the Ukrainian woman's form", async () => {
  const { surnameFor } = await import('../src/grammar.ts');
  assert.equal(surnameFor('Levytskyi', 'f', ['East Slavic']), 'Levytska');
  assert.equal(surnameFor('Levytska', 'm', ['East Slavic']), 'Levytskyi');
  assert.equal(surnameFor('Petrovski', 'f', ['Balkan']), 'Petrovska');
});

test('one stray birth date does not make a name medieval', async () => {
  const { givenOf } = await import('../src/draw.ts');
  const medieval = givenOf('English', 'f', 'latin', 'medieval').map(([n]) => n);
  assert.ok(medieval.includes('Eleanor'));
  assert.ok(!medieval.includes('Geena') && !medieval.includes('Lisa'));
});

test("invented names: 4+ letters, only their culture's letters", () => {
  for (const culture of ['greek', 'arabic', 'english', 'germanic']) {
    for (const n of names({ culture, invented: true, count: 60, seed: 5 })) {
      for (const part of [n.given, n.family].filter(Boolean))
        assert.ok([...part].length >= 4, `${culture}: ${part}`);
      if (culture !== 'germanic') assert.ok(!/[šćčşğı]/.test(n.full), `${culture}: ${n.full}`);
    }
  }
});

test('invented names are not real names', async () => {
  const { knownNames } = await import('../src/corpus.ts');
  const known = knownNames();
  for (const culture of ['celtic', 'basque', 'hebrew', 'nordic']) {
    const out = names({ culture, invented: true, count: 12, seed: 3 });
    const real = out.filter((n) => known.has(n.given.toLowerCase()));
    assert.ok(real.length <= 1, `${culture}: ${real.map((n) => n.given).join(', ')}`);
  }
});

test('the peoples pools hold names their people bore', () => {
  for (const label of ['Classical', 'Old Germanic'])
    assert.ok(
      cultures().some((c) => c.label === label),
      label,
    );
  const old = names({ culture: 'old germanic', count: 60, seed: 2 });
  assert.ok(old.every((n) => n.family === null && !['Kimberly', 'Jeffrey'].includes(n.given)));
  const roman = names({ culture: 'classical', sex: 'f', count: 40, seed: 2 });
  assert.ok(!roman.some((n) => n.given === 'Natalie'));
  assert.ok(
    roman.every((n) => !n.family?.endsWith('us')),
    roman.map((n) => n.full).join(', '),
  );
});

test('a culture with too few names to draw from is no culture', () => {
  const labels = cultures().map((c) => c.label);
  for (const thin of ['Americas Indigenous', 'Austronesian', 'Mongolic'])
    assert.ok(!labels.includes(thin), thin);
});

test('made-up names in one draw are not one letter apart, nor one family name twice', async () => {
  const { knownNames } = await import('../src/corpus.ts');
  const known = knownNames();
  const apart = (a, b) => {
    if (Math.abs(a.length - b.length) > 1) return true;
    let i = 0;
    while (i < a.length && a[i] === b[i]) i++;
    if (a.length === b.length) return a.slice(i + 1) !== b.slice(i + 1);
    return a.length > b.length ? a.slice(i + 1) !== b.slice(i) : a.slice(i) !== b.slice(i + 1);
  };
  for (const culture of ['celtic', 'greek', 'nordic', 'italian', 'english'])
    for (let seed = 1; seed <= 10; seed++) {
      const parts = names({ culture, invented: true, count: 12, seed })
        .flatMap((n) => [n.given, n.family])
        .filter((p) => p && !known.has(p.toLowerCase()))
        .map((p) => p.toLowerCase());
      for (let i = 0; i < parts.length; i++)
        for (let j = i + 1; j < parts.length; j++)
          assert.ok(apart(parts[i], parts[j]), `${culture} ${seed}: ${parts[i]} / ${parts[j]}`);
    }
});

test('a Japanese name in one kana shows where the family name ends; Korean runs together', () => {
  const hira = /^[぀-ゟ]+$/;
  const ja = names({ culture: 'japanese', script: 'ja', count: 400, seed: 8 });
  const sameKana = ja.filter((n) => hira.test(n.given) && n.family && hira.test(n.family));
  assert.ok(sameKana.length > 0);
  assert.ok(sameKana.every((n) => n.full === `${n.family} ${n.given}`));
  assert.ok(ja.filter((n) => !hira.test(n.family ?? '')).every((n) => !n.full.includes(' ')));
  assert.ok(
    names({ culture: 'korean', script: 'ko', count: 50, seed: 8 }).every(
      (n) => !n.full.includes(' '),
    ),
  );
});
