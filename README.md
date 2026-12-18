# Namesmith

![An anime elf says "Hi, I'm Elara!" and gets punched: a name generator so AI characters stop being called Elara](https://raw.githubusercontent.com/RPGForgeAI/namesmith/main/media/elara.webp)

> Built for [RPG Forge](https://rpgforge.ai), where you can create and play AI-run text RPGs, and every NPC, town and tavern gets a name. Try the [web version](https://rpgforge.ai/generators/names).

**Your next character won't be called Elara Vance.**

A name generator for AI roleplay, games and writing: real names by culture, sex and era, weighted by how many people actually held them, or invented ones that sound like they belong. It comes as a [SillyTavern extension](#sillytavern-extension) and as the npm package [`namesmith`](https://www.npmjs.com/package/namesmith).

```
$ npx namesmith japanese --era medieval --count 4
Junshi Fujiwara  (f, Japanese)
Takamoto Isshiki  (m, Japanese)
Nariko Konoe  (f, Japanese)
Kaneyoshi Minamoto  (m, Japanese)

$ npx namesmith norse --invented --count 3
Lottale Reuterberg  (f, Nordic)
Ólavus Bergesen  (m, Nordic)
Helemøy Hamsen  (f, Nordic)
```

- **31 cultures**: English, Iberian, South Asian, Arabic, Chinese, French, Germanic, East Slavic, Japanese, West African, Nordic, Irish, Celtic, Korean, Greek, Hebrew, Basque and more. Language and country names work too (`russian`, `mexican`, `viking`).
- **Weighted by real use.** Every name comes from Wikidata's records of people who held it, so common names come up often and rare ones rarely, the way a real crowd works.
- **Eras**: `medieval` (before 1500), `early modern` (1500–1799), `1800s`, `modern`. A medieval Japanese name is drawn from people born then.
- **Native scripts**: Cyrillic, Japanese, Korean and Chinese spellings, with the family name first where the culture puts it first.
- **Grammar**: family names take the form their holder's sex gives them (Novák / Nováková, Petrov / Petrova).
- **Invented names** in a culture's sound, checked against every real name and English word, for elves, aliens and made-up kingdoms.
- No dependencies. Works in Node and the browser.

## Install

```sh
npm install namesmith
```

```js
import { names, name, cultures } from 'namesmith';

names({ culture: 'french', sex: 'f', era: '1800s', count: 3 });
// [{ full: 'Suzanne Pélissier', given: 'Suzanne', family: 'Pélissier', sex: 'f', culture: 'French' }, ...]

name({ culture: 'korean', script: 'ko' }); // '성남희'
name({ culture: 'celtic', invented: true }); // "Áinerys O'Conboy"
names({ seed: 42, count: 5 }); // same seed, same names
cultures(); // [{ label, slug, scripts }, ...]
```

| Option     | Values                                        | Default                |
| ---------- | --------------------------------------------- | ---------------------- |
| `culture`  | a label, slug, or language/country name       | any culture, by weight |
| `sex`      | `f`, `m`, `any`                               | `any` (alternates)     |
| `era`      | `medieval`, `early modern`, `1800s`, `modern` | `modern`               |
| `script`   | `latin`, `ru`, `ja`, `ko`, `zh`               | `latin`                |
| `count`    | 1–1000                                        | 12                     |
| `invented` | made-up names in the culture's sound          | `false`                |
| `seed`     | any integer, for repeatable output            | random                 |

In the browser, load the data once first (about 1.9 MB, gzipped):

```js
import { loadNames, names } from 'namesmith';
await loadNames('/path/to/namesmith/data/names.json.gz');
```

## SillyTavern extension

Ask a model to introduce a character and you get Elara, Kael, Lyra or Elias Thorne, again. This extension fixes that without you editing a single card.

**Install:** in SillyTavern, open **Extensions → Install extension** and paste:

```
https://github.com/RPGForgeAI/namesmith
```

**What it does:**

- **Names new characters automatically.** Before each reply, it adds one short line (about 40 tokens) to the prompt: six fresh names, three women's and three men's, none of them already in the chat. When the model introduces someone new, it names them from that line. Turn it off in the settings if you don't want it.
- **Set the culture per chat:** `/namepool japanese era=medieval`, `/namepool norse invented=on`, `/namepool off`, `/namepool reset`. It's saved with the chat, so your samurai story and your space opera each keep their own names. Plain `/namepool` tells you what the chat uses.
- **`/randomname` for names on demand:** `/randomname japanese era=medieval count=8` opens a list of names; click one to copy it. Also `/randomname norse sex=f`, `/randomname celtic invented=on`, `/randomname french part=given`. `/names` is short for it. Piped (`/randomname german | /echo`), it passes the names on instead.
- **Macros** for cards, lorebooks and prompts: `{{randomname}}`, `{{randomname_f}}`, `{{randomname_m}}`, `{{randomgiven}}`, `{{randomfamily}}`. Each one keeps its name for the whole chat, so "Her rival is {{randomname_f}}" stays the same woman every turn, and a new chat gets a new one. `/namepool reroll` draws new ones for this chat. With the newer macro engine (on by default in current SillyTavern), they also take a culture and a label: `{{randomname::japanese}}`, and `{{randomname_f::rival}}` vs `{{randomname_f::sister}}` for two different people.
- **Settings panel** (Extensions drawer → Namesmith): default culture, era, invented names, and a "Generate 10" button where you click a name to copy it.

Everything runs locally in your browser. No API calls, no account. Tested on SillyTavern 1.12.14 and 1.19.1.

## Data

Names and counts come from [Wikidata](https://www.wikidata.org) (CC0). The word list used to keep invented names from being English words is SCOWL; see `NOTICE-wordlist.txt`. Code is MIT.

Made for [RPG Forge](https://rpgforge.ai), where the NPCs in every generated game are named this way. There's also a [web version](https://rpgforge.ai/generators/names).

[![RPG Forge: create and play AI text RPGs at rpgforge.ai](https://raw.githubusercontent.com/RPGForgeAI/namesmith/main/media/worlds-og-1200x630.png)](https://rpgforge.ai)
