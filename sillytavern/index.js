// src/terms.ts
var ERAS = ["medieval", "early modern", "1800s", "modern"];
var SCRIPTS = ["latin", "ru", "ja", "ko", "zh"];
var slugOf = (label) => label.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");

// src/corpus.ts
var data = null;
function setNameData(raw) {
  data = { ...raw, pools: new Map(Object.entries(raw.pools)) };
}
function readBundled() {
  const get = globalThis.process?.getBuiltinModule;
  if (!get) return null;
  const { readFileSync } = get("node:fs");
  const { gunzipSync } = get("node:zlib");
  return JSON.parse(
    gunzipSync(readFileSync(new URL("../data/names.json.gz", import.meta.url))).toString("utf8")
  );
}
function nameData() {
  if (!data) {
    const raw = readBundled();
    if (!raw) throw new Error("Name data not loaded: call loadNames() first");
    setNameData(raw);
  }
  return data;
}
var isLoaded = () => data !== null;
var heldThen = (then, next, all) => then >= 2 || then === 1 && (next > 0 || all <= 3);
function inEra(rows, kind, era, through = era, culture) {
  if (era === "modern") return rows;
  const [from, to] = [ERAS.indexOf(era), ERAS.indexOf(through)];
  const held = nameData().eras[kind];
  const own = culture ? namePools().get(culture)?.eras?.[kind] : void 0;
  return rows.flatMap(([n, w]) => {
    const c = own?.[n] ?? held[n];
    if (!c) return [];
    const then = c.slice(from, to + 1).reduce((a, b) => a + b, 0);
    const all = c[0] + c[1] + c[2] + c[3];
    return heldThen(then, c[to + 1] ?? 0, all) ? [[n, w * then / all]] : [];
  });
}
var POOL_MIN = 40;
var usable = null;
function namePools() {
  const all = nameData().pools;
  if (usable?.from !== all)
    usable = {
      from: all,
      pools: new Map(
        [...all].filter(([, p]) => Math.min(p.f.length, p.m.length) + p.u.length >= POOL_MIN)
      )
    };
  return usable.pools;
}
function cultureLabels() {
  return [...namePools()].sort(([, a], [, b]) => b.weight - a.weight).map(([label]) => label);
}
var known = null;
function knownNames() {
  const { pools: all, spelled, words } = nameData();
  known ??= /* @__PURE__ */ new Set([
    ...[...all.values()].flatMap((p) => [...p.f, ...p.m, ...p.u].map(([n]) => n.toLowerCase())),
    ...[...all.values()].flatMap((p) => p.family.map(([n]) => n.toLowerCase())),
    ...[...all.values()].flatMap(
      (p) => Object.values(p.familySpelled ?? {}).flatMap(
        (m) => Object.values(m).map((n) => n.toLowerCase())
      )
    ),
    ...Object.values(spelled).flatMap((m) => Object.values(m).map((n) => n.toLowerCase())),
    ...words
  ]);
  return known;
}

// src/chain.ts
var DIGRAPHS = ["sch", "sh", "ch", "th", "ph", "kh", "gh", "zh", "ck", "qu"];
var HYPHEN = "-";
var START = "^";
var END = "$";
var MAX_SYLLABLES = 12;
var LENGTH_SHARE = 0.97;
var TRIES = 2e3;
var isVowel = (ch) => {
  const base = ch.normalize("NFD")[0].toLowerCase();
  return "aeiouy\u0430\u0435\u0451\u0438\u043E\u0443\u044B\u044D\u044E\u044F\u0454\u0456\u0457".includes(base) || "\xE6\xF8\u0153".includes(ch);
};
var SYLLABIC = /[\u3040-\u30ff\u31f0-\u31ff\u3400-\u4dbf\u4e00-\u9fff\uac00-\ud7af]/;
var JOINER = /[-・· ]/;
function syllables(part) {
  const w = part.toLowerCase();
  const units = [];
  for (let i = 0; i < w.length; ) {
    const digraph = DIGRAPHS.find((d) => w.startsWith(d, i));
    units.push(digraph ?? w[i]);
    i += digraph?.length ?? 1;
  }
  const vowel = units.map((u) => u.length === 1 && isVowel(u));
  const nuclei = [];
  for (let i = 0; i < units.length; i++) {
    if (!vowel[i]) continue;
    const start = i;
    while (i + 1 < units.length && vowel[i + 1]) i++;
    nuclei.push([start, i + 1]);
  }
  if (!nuclei.length) return [w];
  const cuts = nuclei.slice(1).map(([start], k) => {
    const end = nuclei[k][1];
    return start - end <= 1 ? end : end + 1;
  });
  const parts = [];
  let prev = 0;
  for (const cut of [...cuts, units.length]) {
    parts.push(units.slice(prev, cut).join(""));
    prev = cut;
  }
  return parts;
}
var tokens = (name) => SYLLABIC.test(name) ? [...name] : name.split(HYPHEN).filter(Boolean).flatMap((part, i) => [...i ? [HYPHEN] : [], ...syllables(part)]);
function ownLetters(names2, share) {
  const held = /* @__PURE__ */ new Map();
  let total = 0;
  for (const [name, w] of names2) {
    total += Math.sqrt(w);
    for (const ch of new Set(name.toLowerCase()))
      if (/[^a-z' -]/.test(ch)) held.set(ch, (held.get(ch) ?? 0) + Math.sqrt(w));
  }
  return new Set([...held].filter(([, n]) => n >= share * total).map(([ch]) => ch));
}
function covering(names2, share, size) {
  const byCount = /* @__PURE__ */ new Map();
  let total = 0;
  for (const [name, w] of names2) {
    const n = size(name);
    byCount.set(n, (byCount.get(n) ?? 0) + Math.sqrt(w));
    total += Math.sqrt(w);
  }
  let covered = 0;
  for (const n of [...byCount.keys()].sort((a, b) => a - b)) {
    covered += byCount.get(n);
    if (covered >= share * total) return n;
  }
  return MAX_SYLLABLES;
}
var key = (ctx2) => ctx2.join("");
function trainChain(rows, order, known2 = new Set(rows.map(([n]) => n.toLowerCase()))) {
  const single = rows.filter(([n]) => !JOINER.test(n));
  const names2 = single.length * 2 >= rows.length ? single : rows;
  order ??= names2.length >= 300 ? 2 : 1;
  const next = /* @__PURE__ */ new Map();
  let capitals = 0;
  let hyphened = 0;
  for (const [name, w] of names2) {
    const weight = Math.sqrt(w);
    const after = name.split(HYPHEN)[1];
    if (after) {
      hyphened++;
      if (after[0] === after[0].toUpperCase()) capitals++;
    }
    const toks = [...Array(order).fill(START), ...tokens(name), END];
    for (let i = order; i < toks.length; i++) {
      const ctx2 = key(toks.slice(i - order, i));
      const counts = next.get(ctx2) ?? /* @__PURE__ */ new Map();
      counts.set(toks[i], (counts.get(toks[i]) ?? 0) + weight);
      next.set(ctx2, counts);
    }
  }
  return {
    order,
    next,
    known: known2,
    syllabic: names2.some(([n]) => SYLLABIC.test(n)),
    capitalAfterHyphen: capitals * 2 >= hyphened,
    maxSyllables: covering(
      names2,
      LENGTH_SHARE,
      (n) => tokens(n).filter((t) => t !== HYPHEN).length
    ),
    // Never under 8, so a pool of short names still has room for new ones.
    maxLetters: Math.max(
      8,
      covering(names2, LENGTH_SHARE, (n) => [...n.replace(HYPHEN, "")].length)
    ),
    letters: ownLetters(names2, 0.01),
    own: new Set(names2.map(([n]) => n.toLowerCase()))
  };
}
var sortedKnown = /* @__PURE__ */ new WeakMap();
function cutOff(part, known2) {
  let sorted = sortedKnown.get(known2);
  if (!sorted) sortedKnown.set(known2, sorted = [...known2].sort());
  let lo = 0;
  let hi = sorted.length;
  while (lo < hi) {
    const mid = lo + hi >> 1;
    if (sorted[mid] < part) lo = mid + 1;
    else hi = mid;
  }
  const next = sorted[lo] === part ? sorted[lo + 1] : sorted[lo];
  return next?.startsWith(part) ?? false;
}
function spliced(part, own) {
  for (let at = 1; at <= part.length - 5; at++) if (own.has(part.slice(at))) return true;
  for (let at = 3; at <= part.length - 3; at++)
    if (own.has(part.slice(0, at)) && own.has(part.slice(at))) return true;
  return false;
}
function pick(counts, rand) {
  let total = 0;
  for (const n of counts.values()) total += n;
  let at = rand() * total;
  for (const [tok, n] of counts) if ((at -= n) < 0) return tok;
  return [...counts.keys()].pop();
}
var capital = (s) => s[1] === "'" ? s[0].toUpperCase() + "'" + capital(s.slice(2)) : s.charAt(0).toUpperCase() + s.slice(1);
var RUDE = /arse|shit|fuck|cunt|piss|twat|wank|nigg|slut|whore|rape|cock|dick|penis|anus|bitch|nazi|homo|fag/;
function invent(chain, rand, avoid) {
  for (let tries = 0; tries < TRIES; tries++) {
    const out = Array(chain.order).fill(START);
    for (let n = 0; n < MAX_SYLLABLES; n++) {
      const counts = chain.next.get(key(out.slice(-chain.order)));
      const tok = counts ? pick(counts, rand) : END;
      if (tok === END) break;
      out.push(tok);
    }
    const parts = out.slice(chain.order);
    if (parts.some((p, i) => i > 0 && p === parts[i - 1])) continue;
    const name = parts.join("");
    const pieces = name.split(HYPHEN);
    if (pieces.length > 2 || pieces.some((p) => p.length < 2)) continue;
    const letters = [...name.replace(HYPHEN, "")].length;
    if (chain.syllabic ? letters < 2 || letters > 4 : letters < 4 || letters > chain.maxLetters)
      continue;
    if (!chain.syllabic && [...name.toLowerCase()].some((ch) => /[^a-z' -]/.test(ch) && !chain.letters.has(ch)))
      continue;
    const said = parts.filter((p) => p !== HYPHEN).length;
    if (said > chain.maxSyllables || !chain.syllabic && said > 3) continue;
    const shown = pieces.map((p, i) => i === 0 || chain.capitalAfterHyphen ? capital(p) : p).join(HYPHEN).normalize("NFC");
    const lower = shown.toLowerCase();
    if (chain.known.has(lower) || avoid?.has(lower) || RUDE.test(lower)) continue;
    if (!chain.syllabic && lower.split(HYPHEN).some((p) => cutOff(p, chain.known) || spliced(p, chain.own)))
      continue;
    if (!chain.syllabic && avoid?.near?.(lower)) continue;
    return shown;
  }
  return null;
}

// src/grammar.ts
var GENDERED_SURNAMES = /* @__PURE__ */ new Set([
  "East Slavic",
  "Polish",
  "Czech and Slovak",
  "Balkan",
  "Turkic",
  "Caucasus",
  "Greek"
]);
var RUSSIFIED_ONLY = /* @__PURE__ */ new Set(["Turkic", "Caucasus"]);
var WEST_SLAVIC = /* @__PURE__ */ new Set(["Polish", "Czech and Slovak"]);
var WEST_SLAVIC_ENDING = /(ski|cki|zki|ский|цкий)$/;
var SURNAME_FORMS = [
  ["\u0441\u043A\u0438\u0439", "\u0441\u043A\u0430\u044F"],
  ["\u0446\u043A\u0438\u0439", "\u0446\u043A\u0430\u044F"],
  ["\u043E\u0432", "\u043E\u0432\u0430"],
  ["\u0435\u0432", "\u0435\u0432\u0430"],
  ["\u0451\u0432", "\u0451\u0432\u0430"],
  ["\u0438\u043D", "\u0438\u043D\u0430"],
  ["\u044B\u043D", "\u044B\u043D\u0430"],
  ["sky", "skaya"],
  ["skiy", "skaya"],
  ["skoy", "skaya"],
  ["skoi", "skaya"],
  ["\u0441\u043A\u043E\u0439", "\u0441\u043A\u0430\u044F"],
  ["\u043E\u0439", "\u0430\u044F"],
  ["oy", "aya"],
  ["ski", "ska"],
  ["cki", "cka"],
  ["zki", "zka"],
  ["ov", "ova"],
  ["ev", "eva"],
  ["in", "ina"],
  ["yn", "yna"]
];
var UKRAINIAN_FORMS = [
  ["\u0441\u044C\u043A\u0438\u0439", "\u0441\u044C\u043A\u0430"],
  ["\u0446\u044C\u043A\u0438\u0439", "\u0446\u044C\u043A\u0430"],
  ["skyi", "ska"],
  ["skyy", "ska"],
  ["tskyi", "tska"],
  ["zkyi", "zka"]
];
var GREEK_FORMS = [
  ["opoulos", "opoulou", "both"],
  ["idis", "idou", "both"],
  ["ides", "idou", "to woman"],
  ["ades", "adou", "to woman"],
  ["akis", "aki", "both"],
  ["os", "ou", "to woman"],
  ["is", "i", "to woman"],
  ["as", "a", "to woman"]
];
function greekSurname(family, sex) {
  for (const [man, woman, way] of GREEK_FORMS) {
    if (family.endsWith(man)) return sex === "m" ? family : family.slice(0, -man.length) + woman;
    if (family.endsWith(woman) && way === "both")
      return sex === "f" ? family : family.slice(0, -woman.length) + man;
  }
  return family;
}
function surnameFor(family, sex, cultures2, womanForm) {
  if (sex !== "f" && sex !== "m") return family;
  const own = womanForm?.[family];
  if (own) return sex === "f" ? own : family;
  if (!cultures2.every((c) => GENDERED_SURNAMES.has(c) || c === "Classical")) return family;
  if (cultures2.every((c) => c === "Greek")) return greekSurname(family, sex);
  if (cultures2.every((c) => c === "Classical"))
    return sex === "f" && family.endsWith("us") ? `${family.slice(0, -2)}a` : family;
  if (sex === "f" && cultures2.every((c) => c === "Polish") && /[^aeiouy]y$/.test(family))
    return `${family.slice(0, -1)}a`;
  const forms = cultures2.every((c) => RUSSIFIED_ONLY.has(c)) ? SURNAME_FORMS.filter(([man]) => /(ов|ев|ёв|ov|ev)$/.test(man)) : cultures2.every((c) => WEST_SLAVIC.has(c)) ? SURNAME_FORMS.filter(([man]) => WEST_SLAVIC_ENDING.test(man)) : cultures2.every((c) => c === "East Slavic") ? [...UKRAINIAN_FORMS, ...SURNAME_FORMS] : SURNAME_FORMS;
  for (const [man, woman] of forms) {
    if (family.endsWith(woman)) return sex === "f" ? family : family.slice(0, -woman.length) + man;
    if (family.endsWith(man)) return sex === "m" ? family : family.slice(0, -man.length) + woman;
  }
  return family;
}
var LETTERS = {
  \u00F8: "o",
  \u00D8: "O",
  \u00E6: "ae",
  \u00C6: "Ae",
  \u0153: "oe",
  \u0152: "Oe",
  \u00DF: "ss",
  \u0142: "l",
  \u0141: "L",
  \u0111: "d",
  \u0110: "D",
  \u00FE: "th",
  \u00DE: "Th",
  \u00F0: "d",
  \u00D0: "D",
  \u0131: "i"
};
var toPlainLetters = (name) => name.normalize("NFD").replace(/\p{M}/gu, "").replace(/[øØæÆœŒßłŁđĐþÞðÐı]/g, (ch) => LETTERS[ch]).replace(/[ʻʼ’]/g, "'");

// src/draw.ts
var chains = /* @__PURE__ */ new Map();
function chainOf(cacheKey, names2, order) {
  const id = `${cacheKey}:${order ?? "auto"}`;
  let chain = chains.get(id);
  if (!chain) chains.set(id, chain = trainChain(oneWriting(core(names2())), order, knownNames()));
  return chain;
}
var CORE_SHARE = 0.8;
var CORE_MIN = 500;
function core(rows) {
  const total = rows.reduce((sum, [, w]) => sum + w, 0);
  const sorted = [...rows].sort((a, b) => b[1] - a[1]);
  let covered = 0;
  return sorted.filter(([, w], i) => (covered += w) - w < CORE_SHARE * total || i < CORE_MIN);
}
function inventFrom(cacheKey, names2, rand, taken) {
  for (const order of [1, void 0]) {
    const made = invent(chainOf(cacheKey, names2, order), rand, taken);
    if (made) return made;
  }
  return null;
}
var writingOf = (name) => /^[\u3400-\u9fff\u3005]+$/.test(name) ? "han" : /^[\u3040-\u309f]+$/.test(name) ? "hira" : /^[\u30a0-\u30ff]+$/.test(name) ? "kata" : "other";
function oneWriting(names2) {
  const groups = /* @__PURE__ */ new Map();
  for (const row of names2)
    groups.set(writingOf(row[0]), [...groups.get(writingOf(row[0])) ?? [], row]);
  return [...groups.values()].sort((a, b) => b.length - a.length)[0] ?? [];
}
function fitsJapanese(culture, spelling) {
  if (culture === "Japanese") return true;
  return writingOf(spelling) === (culture === "Chinese" ? "han" : "kata");
}
function spell(name, culture, script) {
  if (script === "latin") return nativelyWritten(name, culture) ? name : void 0;
  const spelling = nameData().spelled[script][name];
  return spelling && (script !== "ja" || fitsJapanese(culture, spelling)) ? spelling : void 0;
}
function nativelyWritten(name, culture) {
  const own = { Japanese: "ja", Korean: "ko", Chinese: "zh" }[culture];
  if (!own) return true;
  const spelling = nameData().spelled[own][name];
  if (!spelling) return false;
  if (own === "ko") return /^[\uac00-\ud7af]+$/.test(spelling);
  return own === "zh" ? writingOf(spelling) === "han" : writingOf(spelling) !== "other" && writingOf(spelling) !== "kata";
}
var skips = /* @__PURE__ */ new Map();
function skipped(culture, script) {
  const key2 = `${culture}:${script}`;
  let set = skips.get(key2);
  if (!set) {
    const list = script === "latin" ? [] : namePools().get(culture).skip?.[script] ?? [];
    skips.set(key2, set = new Set(list));
  }
  return set;
}
function heldIn(rows, kind, era, culture) {
  const enough = Math.min(ERA_FLOOR, rows.length / 2);
  for (const through of ERAS.slice(ERAS.indexOf(era))) {
    const held = inEra(rows, kind, era, through, culture);
    if (held.length >= enough) return held;
  }
  return rows;
}
var ERA_FLOOR = 15;
function givenOf(culture, sex, script, era) {
  const pool = namePools().get(culture);
  const all = sex === "any" ? [...pool.f, ...pool.m, ...pool.u] : [...pool[sex], ...pool.u];
  const rows = heldIn(all, "given", era, culture);
  const skip = skipped(culture, script);
  return rows.flatMap(([n, w]) => {
    if (skip.has(n)) return [];
    const spelled = spell(n, culture, script);
    return spelled ? [[spelled, w]] : [];
  });
}
function familyOf(culture, script, era) {
  const pool = namePools().get(culture);
  const rows = heldIn(pool.family, "family", era, culture);
  if (script === "latin") return rows;
  const skip = skipped(culture, script);
  return rows.flatMap(([n, w]) => {
    if (skip.has(`family:${n}`)) return [];
    const spelled = pool.familySpelled?.[script]?.[n];
    return spelled && (script !== "ja" || fitsJapanese(culture, spelled)) ? [[spelled, w]] : [];
  });
}
var THIN = 10;
var isLetter = (ch) => !!ch && /\p{L}/u.test(ch);
function takenNames(names2 = [], seen = "") {
  const key2 = (name) => toPlainLetters(name).toLowerCase();
  const set = new Set([...names2].map(key2));
  const added = [];
  const text = key2(seen);
  const inText = (name) => {
    for (let at = text.indexOf(name); at !== -1; at = text.indexOf(name, at + 1))
      if (!isLetter(text[at - 1]) && !isLetter(text[at + name.length])) return true;
    return false;
  };
  return {
    has: (name) => set.has(key2(name)) || inText(key2(name)),
    add: (name) => {
      set.add(key2(name));
      added.push(key2(name));
    },
    near: (name) => added.some((other) => oneEditApart(key2(name), other))
  };
}
function oneEditApart(a, b) {
  if (Math.abs(a.length - b.length) > 1) return false;
  let i = 0;
  while (i < a.length && a[i] === b[i]) i++;
  if (a.length === b.length) return a.slice(i + 1) === b.slice(i + 1);
  return a.length > b.length ? a.slice(i + 1) === b.slice(i) : a.slice(i) === b.slice(i + 1);
}
var NOTHING_TAKEN = { has: () => false, add: () => {
}, near: () => false };
function weightedPick(rows, rand, avoid) {
  const draw2 = (from) => {
    let total = 0;
    for (const [, w] of from) total += w;
    let at = rand() * total;
    for (const [name, w] of from) if ((at -= w) < 0) return name;
    return from.at(-1)?.[0] ?? null;
  };
  for (let tries = 0; tries < 20; tries++) {
    const name = draw2(rows);
    if (name === null || !avoid.has(name)) return name;
  }
  return draw2(rows.filter(([n]) => !avoid.has(n)));
}
function randomPool(rand, script, sex, era) {
  const rows = [...namePools()].filter(([label]) => givenOf(label, sex, script, era).length >= THIN).map(([label, p]) => [label, p.weight]);
  return weightedPick(rows, rand, NOTHING_TAKEN);
}
var EAST_ASIAN = /* @__PURE__ */ new Set(["Japanese", "Korean", "Chinese"]);
var FAMILY_FIRST = /* @__PURE__ */ new Set(["Korean", "Chinese"]);
var OWN_CULTURE = {
  ja: "Japanese",
  ko: "Korean",
  zh: "Chinese"
};
var JOIN = { latin: " ", ru: " ", ja: "\u30FB", ko: " ", zh: "\xB7" };
function fullName(given, family, cultures2, script) {
  if (!family) return given;
  const join = JOIN[script];
  if (script === "latin" || script === "ru")
    return cultures2.every((c) => FAMILY_FIRST.has(c)) ? `${family}${join}${given}` : `${given}${join}${family}`;
  if (!cultures2.every((c) => EAST_ASIAN.has(c))) return `${given}${join}${family}`;
  const bothHan = writingOf(given) === "han" && writingOf(family) === "han";
  if (bothHan) return `${family}${given}`;
  if (!cultures2.every((c) => c === OWN_CULTURE[script])) return `${family}${join}${given}`;
  const kana = writingOf(given);
  return (kana === "hira" || kana === "kata") && kana === writingOf(family) ? `${family} ${given}` : `${family}${given}`;
}
function drawPerson(spec, script, rand, taken) {
  const { sex, era } = spec;
  const wanted = spec.cultures.filter((c) => givenOf(c, sex, script, era).length >= THIN);
  const cultures2 = wanted.length ? wanted : [randomPool(rand, script, sex, era)];
  const blend = cultures2.length > 1;
  const id = `${script}:${era}:${cultures2.join("+")}`;
  const real = () => weightedPick(givenOf(cultures2[0], sex, script, era), rand, taken);
  let given = !blend && !spec.invented && !spec.spiced ? real() : null;
  given ??= inventFrom(
    `${id}:${sex}`,
    () => cultures2.flatMap((c) => givenOf(c, sex, script, era)),
    rand,
    taken
  );
  given ??= real() ?? weightedPick(givenOf(cultures2[0], sex, script, era), rand, NOTHING_TAKEN) ?? "?";
  taken.add(given);
  const families = cultures2.flatMap((c) => familyOf(c, script, era));
  let family = null;
  if (families.length) {
    family = blend || spec.invented ? inventFrom(`${id}:family`, () => families, rand, taken) : null;
    family ??= weightedPick(families, rand, taken) ?? weightedPick(families, rand, NOTHING_TAKEN);
    const womanForm = blend ? void 0 : namePools().get(cultures2[0]).womanForm;
    taken.add(family);
    family = surnameFor(family, sex, cultures2, womanForm);
    taken.add(family);
  }
  return { given, family, full: fullName(given, family, cultures2, script), sex, cultures: cultures2 };
}

// src/generator.ts
var offered = null;
var eras = /* @__PURE__ */ new Map();
function eraFor(culture, script, era) {
  const id = `${culture}:${script}:${era}`;
  let found = eras.get(id);
  if (!found) {
    found = ERAS.slice(ERAS.indexOf(era)).find(
      (e) => givenOf(culture, "f", script, e).length >= THIN && givenOf(culture, "m", script, e).length >= THIN && familyOf(culture, script, e).length >= THIN
    ) ?? "modern";
    eras.set(id, found);
  }
  return found;
}
function generatorCultures() {
  const scripts = ["latin", "ru", "ja", "ko", "zh"];
  return offered ??= cultureLabels().map((label) => ({
    label,
    scripts: scripts.filter(
      (script) => script === "latin" || givenOf(label, "f", script, "modern").length >= THIN && givenOf(label, "m", script, "modern").length >= THIN && familyOf(label, script, "modern").length >= THIN
    )
  }));
}
function generatorNames(opts) {
  const rand = opts.rand ?? Math.random;
  const taken = takenNames([], opts.seen ?? "");
  const pool = generatorCultures().filter((c) => c.scripts.includes(opts.script)).map((c) => [c.label, namePools().get(c.label).weight]);
  const total = pool.reduce((sum, [, w]) => sum + w, 0);
  const anyCulture = () => {
    let at = rand() * total;
    for (const [label, w] of pool) if ((at -= w) < 0) return label;
    return pool.at(-1)[0];
  };
  const seen = /* @__PURE__ */ new Set();
  return Array.from({ length: opts.count }, (_, i) => {
    const sex = opts.sex === "f" || opts.sex === "m" ? opts.sex : i % 2 ? "m" : "f";
    let person;
    for (let tries = 0; tries < 5; tries++) {
      const culture = opts.culture ?? anyCulture();
      person = drawPerson(
        {
          sex,
          cultures: [culture],
          era: eraFor(culture, opts.script, opts.era),
          invented: opts.invented
        },
        opts.script,
        rand,
        taken
      );
      if (!seen.has(person.full)) break;
    }
    const { given, family, full, cultures: cultures2 } = person;
    seen.add(full);
    return { full, given, family, sex, culture: cultures2[0] };
  });
}

// src/index.ts
function cultures() {
  return generatorCultures().map((c) => ({ ...c, slug: slugOf(c.label) }));
}
var EXTRA_ALIASES = {
  norse: "Nordic",
  viking: "Nordic",
  scandinavian: "Nordic",
  scottish: "Celtic",
  scots: "Celtic",
  gaelic: "Celtic",
  mexican: "Iberian",
  hispanic: "Iberian",
  latino: "Iberian",
  latina: "Iberian",
  indian: "South Asian",
  egyptian: "Arabic",
  arab: "Arabic",
  arabian: "Arabic",
  jewish: "Hebrew",
  israeli: "Hebrew",
  american: "English",
  british: "English"
};
function findCulture(query) {
  const q = query.trim().toLowerCase();
  const all = cultures();
  const direct = all.find((c) => c.label.toLowerCase() === q || c.slug === slugOf(q));
  if (direct) return direct;
  const alias = nameData().aliases[q] ?? EXTRA_ALIASES[q];
  return alias && all.find((c) => c.label === alias) || null;
}
function seeded(seed) {
  let a = Math.imul(seed >>> 0 ^ 2654435769, 2246822507) >>> 0;
  a = Math.imul(a ^ a >>> 13, 3266489909) >>> 0;
  return () => {
    a = a + 1831565813 >>> 0;
    let t = a;
    t = Math.imul(t ^ t >>> 15, t | 1);
    t ^= t + Math.imul(t ^ t >>> 7, t | 61);
    return ((t ^ t >>> 14) >>> 0) / 4294967296;
  };
}
function names(opts = {}) {
  const script = opts.script ?? "latin";
  if (!SCRIPTS.includes(script))
    throw new Error(`Unknown script "${script}": one of ${SCRIPTS.join(", ")}`);
  const era = opts.era ?? "modern";
  if (!ERAS.includes(era)) throw new Error(`Unknown era "${era}": one of ${ERAS.join(", ")}`);
  let culture = null;
  if (opts.culture) {
    const found = findCulture(opts.culture);
    if (!found)
      throw new Error(
        `Unknown culture "${opts.culture}". Try: ${cultures().map((c) => c.slug).join(", ")}. For fantasy peoples, pick the culture they sound like and set invented.`
      );
    if (!found.scripts.includes(script))
      throw new Error(`No ${script} names for ${found.label}: it has ${found.scripts.join(", ")}`);
    culture = found.label;
  }
  return generatorNames({
    culture,
    sex: opts.sex ?? "any",
    era,
    script,
    count: Math.max(1, Math.min(1e3, Math.floor(opts.count ?? 12))),
    invented: opts.invented ?? false,
    rand: opts.seed === void 0 ? void 0 : seeded(opts.seed),
    seen: opts.avoid
  });
}
var loading = null;
function loadNames(url) {
  if (isLoaded()) return Promise.resolve();
  return loading ??= (async () => {
    if (!url) {
      nameData();
      return;
    }
    const res = await fetch(url);
    if (!res.ok) throw new Error(`Could not load names from ${url}: ${res.status}`);
    const text = await new Response(res.body.pipeThrough(new DecompressionStream("gzip"))).text();
    setNameData(JSON.parse(text));
  })();
}

// src/stContext.ts
var toast = () => toastr;
var jq = (selector) => $(selector);
var KEY = "namesmith";
var KEPT = "namesmith_names";
var DEFAULTS = {
  culture: "",
  sex: "any",
  era: "modern",
  invented: false,
  pool: true,
  poolSize: 6
};
var IN_CHAT = 1;
var SYSTEM = 0;
var ctx = () => SillyTavern.getContext();
var log = (...a) => console.warn("[Namesmith]", ...a);
function settings() {
  const all = ctx().extensionSettings;
  const merged = { ...DEFAULTS, ...all[KEY] ?? {} };
  all[KEY] = merged;
  return merged;
}
function chatOverride() {
  return ctx().chatMetadata?.[KEY] ?? {};
}
var effective = () => ({ ...settings(), ...chatOverride() });
var pick2 = (n, part) => part === "given" ? n.given : part === "family" ? n.family ?? n.given : n.full;
function draw(over = {}, part = "full") {
  if (!isLoaded()) return "";
  const s = effective();
  try {
    return pick2(
      names({
        culture: s.culture || void 0,
        sex: s.sex,
        era: s.era,
        invented: s.invented,
        ...over,
        count: 1
      })[0],
      part
    );
  } catch (e) {
    log(e.message);
    return "";
  }
}
function keptNames() {
  const c = ctx();
  if (!c.chatMetadata || !c.getCurrentChatId?.()) return {};
  return c.chatMetadata[KEPT] ?? {};
}
function forgetKeptNames() {
  const meta = ctx().chatMetadata;
  if (meta) delete meta[KEPT];
}
function keptName(id, over, part) {
  const c = ctx();
  if (!c.chatMetadata || !c.getCurrentChatId?.()) return draw(over, part);
  const kept = c.chatMetadata[KEPT] ??= {};
  if (kept[id]) return kept[id];
  const name = draw({ ...over, avoid: Object.values(kept).join("\n") }, part);
  if (!name) return name;
  kept[id] = name;
  try {
    if (c.saveMetadataDebounced) c.saveMetadataDebounced();
    else void c.saveMetadata().catch((e) => log("could not save the chat", e));
  } catch (e) {
    log("could not save the chat", e);
  }
  return name;
}
function nameButtons(list, target) {
  for (const n of list)
    jq('<span class="menu_button" style="padding:2px 8px;white-space:nowrap">').text(n).on("click", () => {
      void navigator.clipboard?.writeText(n);
      toast().success(`Copied ${n}`);
    }).appendTo(target);
}

// src/stCommands.ts
var str = (v) => v === void 0 || v === null ? "" : String(v).trim();
var on = (v) => ["on", "true", "1", "yes"].includes(str(v).toLowerCase());
function splitArgs(named, unnamed) {
  const args = { ...named };
  const rest = str(unnamed).split(/\s+/).filter((w) => {
    const m = /^(\w+)=(.*)$/.exec(w);
    if (m) args[m[1]] = m[2];
    return !m && w;
  });
  return [args, rest.join(" ")];
}
var typed = "";
function showIfTypedAlone(list) {
  const c = ctx();
  const fromChatBox = document.querySelector("#form_sheld")?.classList.contains("isExecutingCommandsFromChatInput");
  if (!fromChatBox || typed.includes("|") || !list.length) return;
  if (!c.callGenericPopup || !c.POPUP_TYPE) {
    toast().info(list.join(", "));
    return;
  }
  const box = document.createElement("div");
  box.innerHTML = '<h3>Names</h3><div class="rpgn-list" style="display:flex;flex-wrap:wrap;gap:4px;justify-content:center"></div><small>Click a name to copy it.</small>';
  nameButtons(list, jq(box.querySelector(".rpgn-list")));
  void c.callGenericPopup(box, c.POPUP_TYPE.TEXT);
}
function describe(s) {
  const culture = s.culture ? findCulture(s.culture)?.label ?? s.culture : "any culture";
  return `${culture}, ${s.era}${s.invented ? ", invented" : ""}`;
}
function registerSlashCommands() {
  const c = ctx();
  const {
    SlashCommandParser,
    SlashCommand,
    SlashCommandNamedArgument,
    SlashCommandArgument,
    ARGUMENT_TYPE
  } = c;
  const box = document.querySelector("#send_textarea");
  box?.addEventListener("input", () => {
    if (box.value.trim()) typed = box.value;
  });
  if (!SlashCommandParser?.addCommandObject) {
    log("this SillyTavern is too old for /randomname; the macros and name pool still work");
    return;
  }
  const named = (name, description, enumList) => SlashCommandNamedArgument.fromProps({
    name,
    description,
    typeList: ARGUMENT_TYPE.STRING,
    ...enumList ? { enumList } : {}
  });
  SlashCommandParser.addCommandObject(
    SlashCommand.fromProps({
      // Not /name: SillyTavern already uses that as an alias for /persona.
      name: "randomname",
      aliases: ["names"],
      returns: "names, separated by commas",
      callback: (namedArgs, unnamed) => {
        const [args, rest] = splitArgs(namedArgs, unnamed);
        const s = effective();
        try {
          const list = names({
            culture: str(args.culture) || rest || s.culture || void 0,
            sex: str(args.sex) || s.sex,
            era: str(args.era) || s.era,
            script: str(args.script) || "latin",
            count: Number(str(args.count) || 1),
            invented: args.invented === void 0 ? s.invented : on(args.invented)
          }).map((n) => pick2(n, str(args.part) || "full"));
          showIfTypedAlone(list);
          return list.join(", ");
        } catch (e) {
          toast().error(e.message);
          return "";
        }
      },
      namedArgumentList: [
        named(
          "culture",
          "culture or language, e.g. japanese, norse, east-slavic (default: settings)"
        ),
        named("sex", "f, m or any", ["f", "m", "any"]),
        named("era", "when the names are from", [...ERAS]),
        named("script", "writing system", ["latin", "ru", "ja", "ko", "zh"]),
        named("count", "how many names (default 1)"),
        named("invented", "made-up names in the culture's sound", ["on", "off"]),
        named("part", "full, given or family", ["full", "given", "family"])
      ],
      unnamedArgumentList: [
        SlashCommandArgument.fromProps({ description: "culture", typeList: ARGUMENT_TYPE.STRING })
      ],
      helpString: `<div>Real names by culture, sex and era, weighted by how many people held them.</div>
        <div>Examples: <code>/randomname japanese era=medieval</code>, <code>/randomname norse sex=f count=5</code>, <code>/randomname celtic invented=on</code>.</div>
        <div>Pipe it on: <code>/randomname french | /echo</code></div>`
    })
  );
  SlashCommandParser.addCommandObject(
    SlashCommand.fromProps({
      name: "namepool",
      returns: "the name pool settings for this chat",
      callback: async (namedArgs, unnamed) => {
        const [args, rest] = splitArgs(namedArgs, unnamed);
        const meta = ctx().chatMetadata;
        if (!meta) return "";
        const word = rest.toLowerCase();
        if (word === "reroll") {
          forgetKeptNames();
          await ctx().saveMetadata();
          toast().info("The name macros will draw new names in this chat");
          return "";
        }
        const next = word === "reset" ? {} : { ...chatOverride() };
        if (word === "off") next.pool = false;
        else if (word === "on") next.pool = true;
        else if (word && word !== "reset") next.culture = word;
        if (args.culture !== void 0) next.culture = str(args.culture);
        if (args.era !== void 0) next.era = str(args.era);
        if (args.invented !== void 0) next.invented = on(args.invented);
        if (next.culture && !findCulture(next.culture)) {
          toast().error(
            `Unknown culture "${next.culture}". Try: ${cultures().map((x) => x.slug).join(", ")}`
          );
          return "";
        }
        if (next.era && !ERAS.includes(next.era)) {
          toast().error(`Era is one of: ${ERAS.join(", ")}`);
          return "";
        }
        const changed = word || Object.keys(args).length;
        if (changed) {
          meta[KEY] = next;
          await ctx().saveMetadata();
        }
        const s = effective();
        const msg = s.pool ? `Name pool for this chat: ${describe(s)}` : "Name pool is off for this chat";
        if (changed) toast().info(msg);
        return msg;
      },
      namedArgumentList: [
        named("culture", "culture for this chat"),
        named("era", "era for this chat", [...ERAS]),
        named("invented", "invented names for this chat", ["on", "off"])
      ],
      unnamedArgumentList: [
        SlashCommandArgument.fromProps({
          description: "a culture, or on / off / reset / reroll",
          typeList: ARGUMENT_TYPE.STRING
        })
      ],
      helpString: `<div>Sets the name pool for this chat only (saved with the chat).</div>
        <div><code>/namepool japanese era=medieval</code>, <code>/namepool celtic invented=on</code>, <code>/namepool off</code>, <code>/namepool reset</code> (back to the extension settings), <code>/namepool reroll</code> (new names for this chat's <code>{{randomname}}</code> macros). With nothing, says what this chat uses.</div>`
    })
  );
}

// src/sillytavern.ts
function poolText(chat) {
  const s = effective();
  if (!isLoaded() || !s.pool) return "";
  const c = ctx();
  const seen = [
    c.name1,
    c.name2,
    ...Object.values(keptNames()),
    ...chat.slice(-80).map((m) => m?.mes ?? "")
  ].join("\n");
  const size = Math.max(2, Math.min(20, Math.round(s.poolSize)));
  const base = { culture: s.culture || void 0, era: s.era, invented: s.invented, avoid: seen };
  try {
    const women = names({ ...base, sex: "f", count: Math.ceil(size / 2) }).map((n) => n.full);
    const men = names({ ...base, sex: "m", count: Math.floor(size / 2) }).map((n) => n.full);
    return `[Names for new characters: when you introduce someone who has no name yet, name them from this list, picking one that fits them. Women: ${women.join(", ")}. Men: ${men.join(", ")}. Characters who already have names keep them.]`;
  } catch (e) {
    log(e.message);
    return "";
  }
}
globalThis.namesmithInterceptor = (chat) => {
  try {
    ctx().setExtensionPrompt(
      KEY,
      poolText(Array.isArray(chat) ? chat : []),
      IN_CHAT,
      1,
      false,
      SYSTEM
    );
  } catch (e) {
    log("could not set the name pool", e);
  }
};
function registerMacros() {
  const c = ctx();
  const plain = [
    ["randomname", void 0, "full", "a random full name (Namesmith)"],
    ["randomname_f", "f", "full", "a random woman's full name"],
    ["randomname_m", "m", "full", "a random man's full name"],
    ["randomgiven", void 0, "given", "a random given name"],
    ["randomfamily", void 0, "family", "a random family name"]
  ];
  const engine = c.powerUserSettings?.experimental_macro_engine ? c.macros : void 0;
  for (const [key2, sex, part, description] of plain) {
    const fixed = sex ? { sex } : {};
    try {
      if (engine)
        engine.register(key2, {
          description,
          unnamedArgs: [
            {
              name: "culture",
              description: "culture or language (e.g. japanese), or a label for a second person",
              optional: true,
              type: "string"
            },
            {
              name: "label",
              description: "a label, so two calls name two different people (e.g. rival)",
              optional: true,
              type: "string"
            }
          ],
          exampleUsage: [`{{${key2}}}`, `{{${key2}::japanese}}`, `{{${key2}::japanese::rival}}`],
          handler: ({ unnamedArgs }) => {
            const args = (unnamedArgs ?? []).map((a) => a.trim()).filter(Boolean);
            const culture = args.find((a) => findCulture(a));
            const label = args.filter((a) => a !== culture).join(" ");
            return keptName(
              `${key2}|${culture ?? ""}|${label}`,
              { ...culture ? { culture } : {}, ...fixed },
              part
            );
          }
        });
      else c.registerMacro(key2, () => keptName(`${key2}||`, fixed, part), description);
    } catch (e) {
      log(`could not register {{${key2}}}`, e);
    }
  }
}
function settingsPanel() {
  const s = settings();
  const options = (values, selected) => values.map(
    ([v, label]) => `<option value="${v}"${v === selected ? " selected" : ""}>${label}</option>`
  ).join("");
  const html = `
<div class="namesmith-settings">
  <div class="inline-drawer">
    <div class="inline-drawer-toggle inline-drawer-header">
      <b>Namesmith</b>
      <div class="inline-drawer-icon fa-solid fa-circle-chevron-down down"></div>
    </div>
    <div class="inline-drawer-content">
      <label class="checkbox_label"><input id="rpgn_pool" type="checkbox"${s.pool ? " checked" : ""}> Name new characters from a fresh name list each reply</label>
      <small>Adds one short line (about 40 tokens) with ${s.poolSize} names the chat doesn't use yet. Change it per chat with <code>/namepool</code>.</small>
      <label for="rpgn_culture">Culture</label>
      <select id="rpgn_culture" class="text_pole">${options([["", "Any (mixed)"], ...cultures().map((c) => [c.slug, c.label])], s.culture)}</select>
      <label for="rpgn_era">Era</label>
      <select id="rpgn_era" class="text_pole">${options(
    ERAS.map((e) => [e, e[0].toUpperCase() + e.slice(1)]),
    s.era
  )}</select>
      <label class="checkbox_label"><input id="rpgn_invented" type="checkbox"${s.invented ? " checked" : ""}> Invent names in the culture's sound (elves, aliens, made-up lands)</label>
      <label for="rpgn_sex">Sex for <code>{{randomname}}</code> and <code>/randomname</code></label>
      <select id="rpgn_sex" class="text_pole">${options(
    [
      ["any", "Any"],
      ["f", "Female"],
      ["m", "Male"]
    ],
    s.sex
  )}</select>
      <div class="flex-container">
        <div id="rpgn_roll" class="menu_button">Generate 10</div>
      </div>
      <div id="rpgn_out" style="display:flex;flex-wrap:wrap;gap:4px"></div>
      <small>Click a name to copy it. In a chat, <code>/randomname</code> shows names the same way. Real names from Wikidata, weighted by how many people held them. <a href="https://rpgforge.ai/generators/names" target="_blank" rel="noopener">Web version</a></small>
    </div>
  </div>
</div>`;
  jq("#extensions_settings2").append(html);
  const save = () => ctx().saveSettingsDebounced();
  jq("#rpgn_pool").on("change", function() {
    settings().pool = this.checked;
    save();
  });
  jq("#rpgn_culture").on("change", function() {
    settings().culture = this.value;
    save();
  });
  jq("#rpgn_sex").on("change", function() {
    settings().sex = this.value;
    save();
  });
  jq("#rpgn_era").on("change", function() {
    settings().era = this.value;
    save();
  });
  jq("#rpgn_invented").on("change", function() {
    settings().invented = this.checked;
    save();
  });
  jq("#rpgn_roll").on("click", () => {
    const st = effective();
    let list = [];
    try {
      list = names({
        culture: st.culture || void 0,
        sex: st.sex,
        era: st.era,
        invented: st.invented,
        count: 10
      }).map((n) => n.full);
    } catch (e) {
      toast().error(e.message);
    }
    nameButtons(list, jq("#rpgn_out").empty());
  });
}
(async () => {
  try {
    await loadNames(new URL("../data/names.json.gz", import.meta.url));
  } catch (e) {
    console.error("[Namesmith] could not load the name data", e);
    toast().error("Namesmith could not load its name data. See the browser console.");
    return;
  }
  if (settings().culture && !findCulture(settings().culture)) settings().culture = "";
  for (const step of [registerSlashCommands, registerMacros, settingsPanel])
    try {
      step();
    } catch (e) {
      log(`${step.name} failed`, e);
    }
})();
