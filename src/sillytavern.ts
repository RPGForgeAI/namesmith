// SillyTavern extension. Three ways in:
// - the name pool: before every reply, a few fresh names go into the prompt for any new
//   character the model introduces (on by default; the reason most people install this);
// - /name and /namepool slash commands;
// - {{randomname}} and friends, for cards, lorebooks and prompts.
// Built to sillytavern/index.js; the corpus is fetched from ../data next to it.
import { cultures, ERAS, findCulture, isLoaded, loadNames, names } from './index.js';
import { registerSlashCommands } from './stCommands.js';
import {
  ctx,
  draw,
  effective,
  IN_CHAT,
  jq,
  KEY,
  log,
  settings,
  SYSTEM,
  toast,
  type Era,
  type Settings,
} from './stContext.js';

// ---- the name pool -------------------------------------------------------------------------

/** The pool line for this reply: half women's names, half men's, none already in the chat. */
function poolText(chat: { mes?: string }[]): string {
  const s = effective();
  if (!isLoaded() || !s.pool) return '';
  const c = ctx();
  const seen = [c.name1, c.name2, ...chat.slice(-80).map((m) => m?.mes ?? '')].join('\n');
  const size = Math.max(2, Math.min(20, Math.round(s.poolSize)));
  const base = { culture: s.culture || undefined, era: s.era, invented: s.invented, avoid: seen };
  try {
    const women = names({ ...base, sex: 'f', count: Math.ceil(size / 2) }).map((n) => n.full);
    const men = names({ ...base, sex: 'm', count: Math.floor(size / 2) }).map((n) => n.full);
    return `[Names for new characters: when you introduce someone who has no name yet, name them from this list, picking one that fits them. Women: ${women.join(', ')}. Men: ${men.join(', ')}. Characters who already have names keep them.]`;
  } catch (e) {
    log((e as Error).message);
    return '';
  }
}

/** Runs before every generation (manifest `generate_interceptor`): rolls a fresh pool. */
(globalThis as unknown as Record<string, unknown>).rpgforgeNamesInterceptor = (
  chat: { mes?: string }[],
) => {
  try {
    ctx().setExtensionPrompt(
      KEY,
      poolText(Array.isArray(chat) ? chat : []),
      IN_CHAT,
      1,
      false,
      SYSTEM,
    );
  } catch (e) {
    log('could not set the name pool', e);
  }
};

// ---- macros --------------------------------------------------------------------------------

function registerMacros() {
  const c = ctx();
  const plain: [string, 'f' | 'm' | undefined, 'full' | 'given' | 'family', string][] = [
    ['randomname', undefined, 'full', 'a random full name (RPGForge Names)'],
    ['randomname_f', 'f', 'full', "a random woman's full name"],
    ['randomname_m', 'm', 'full', "a random man's full name"],
    ['randomgiven', undefined, 'given', 'a random given name'],
    ['randomfamily', undefined, 'family', 'a random family name'],
  ];
  const engine = c.powerUserSettings?.experimental_macro_engine ? c.macros : undefined;
  for (const [key, sex, part, description] of plain) {
    const fixed = sex ? { sex } : {};
    try {
      if (engine)
        // The newer engine also takes a culture: {{randomname::japanese}}.
        engine.register(key, {
          description,
          unnamedArgs: [
            {
              name: 'culture',
              description: 'culture or language, e.g. japanese',
              optional: true,
              type: 'string',
            },
          ],
          exampleUsage: [`{{${key}}}`, `{{${key}::japanese}}`],
          handler: ({ unnamedArgs }: { unnamedArgs?: string[] }) =>
            draw({ ...(unnamedArgs?.[0] ? { culture: unnamedArgs[0] } : {}), ...fixed }, part),
        });
      else c.registerMacro(key, () => draw(fixed, part), description);
    } catch (e) {
      log(`could not register {{${key}}}`, e);
    }
  }
}

// ---- settings panel ------------------------------------------------------------------------

function settingsPanel() {
  const s = settings();
  const options = (values: [string, string][], selected: string) =>
    values
      .map(
        ([v, label]) =>
          `<option value="${v}"${v === selected ? ' selected' : ''}>${label}</option>`,
      )
      .join('');
  const html = `
<div class="rpgforge-names-settings">
  <div class="inline-drawer">
    <div class="inline-drawer-toggle inline-drawer-header">
      <b>RPGForge Names</b>
      <div class="inline-drawer-icon fa-solid fa-circle-chevron-down down"></div>
    </div>
    <div class="inline-drawer-content">
      <label class="checkbox_label"><input id="rpgn_pool" type="checkbox"${s.pool ? ' checked' : ''}> Name new characters from a fresh name list each reply</label>
      <small>Adds one short line (about 40 tokens) with ${s.poolSize} names the chat doesn't use yet. Change it per chat with <code>/namepool</code>.</small>
      <label for="rpgn_culture">Culture</label>
      <select id="rpgn_culture" class="text_pole">${options([['', 'Any (mixed)'], ...cultures().map((c) => [c.slug, c.label] as [string, string])], s.culture)}</select>
      <label for="rpgn_era">Era</label>
      <select id="rpgn_era" class="text_pole">${options(
        ERAS.map((e) => [e, e[0]!.toUpperCase() + e.slice(1)] as [string, string]),
        s.era,
      )}</select>
      <label class="checkbox_label"><input id="rpgn_invented" type="checkbox"${s.invented ? ' checked' : ''}> Invent names in the culture's sound (elves, aliens, made-up lands)</label>
      <label for="rpgn_sex">Sex for <code>{{randomname}}</code> and <code>/name</code></label>
      <select id="rpgn_sex" class="text_pole">${options(
        [
          ['any', 'Any'],
          ['f', 'Female'],
          ['m', 'Male'],
        ],
        s.sex,
      )}</select>
      <div class="flex-container">
        <div id="rpgn_roll" class="menu_button">Generate 10</div>
      </div>
      <div id="rpgn_out" style="display:flex;flex-wrap:wrap;gap:4px"></div>
      <small>Click a name to copy it. Real names from Wikidata, weighted by how many people held them. <a href="https://rpgforge.ai/generators/names" target="_blank" rel="noopener">Web version</a></small>
    </div>
  </div>
</div>`;
  jq('#extensions_settings2').append(html);
  const save = () => ctx().saveSettingsDebounced();
  jq('#rpgn_pool').on('change', function (this: HTMLInputElement) {
    settings().pool = this.checked;
    save();
  });
  jq('#rpgn_culture').on('change', function (this: HTMLSelectElement) {
    settings().culture = this.value;
    save();
  });
  jq('#rpgn_sex').on('change', function (this: HTMLSelectElement) {
    settings().sex = this.value as Settings['sex'];
    save();
  });
  jq('#rpgn_era').on('change', function (this: HTMLSelectElement) {
    settings().era = this.value as Era;
    save();
  });
  jq('#rpgn_invented').on('change', function (this: HTMLInputElement) {
    settings().invented = this.checked;
    save();
  });
  jq('#rpgn_roll').on('click', () => {
    const st = effective();
    let list: string[] = [];
    try {
      list = names({
        culture: st.culture || undefined,
        sex: st.sex,
        era: st.era,
        invented: st.invented,
        count: 10,
      }).map((n) => n.full);
    } catch (e) {
      toast().error((e as Error).message);
    }
    const out = jq('#rpgn_out').empty();
    for (const n of list)
      jq('<span class="menu_button" style="padding:2px 8px">')
        .text(n)
        .on('click', () => {
          navigator.clipboard?.writeText(n);
          toast().success(`Copied ${n}`);
        })
        .appendTo(out);
  });
}

// ---- start ---------------------------------------------------------------------------------

(async () => {
  try {
    await loadNames(new URL('../data/names.json.gz', import.meta.url));
  } catch (e) {
    console.error('[RPGForge Names] could not load the name data', e);
    toast().error('RPGForge Names could not load its name data. See the browser console.');
    return;
  }
  // A saved culture that resolves to none falls back to any.
  if (settings().culture && !findCulture(settings().culture)) settings().culture = '';
  for (const step of [registerSlashCommands, registerMacros, settingsPanel])
    try {
      step();
    } catch (e) {
      log(`${step.name} failed`, e);
    }
})();
