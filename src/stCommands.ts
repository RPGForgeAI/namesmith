// The /randomname and /namepool slash commands.
import { cultures, ERAS, findCulture, names, type NameOptions } from './index.js';
import {
  chatOverride,
  ctx,
  effective,
  forgetKeptNames,
  jq,
  KEY,
  log,
  nameButtons,
  pick,
  toast,
  type ChatOverride,
  type Era,
  type Settings,
} from './stContext.js';

const str = (v: unknown) => (v === undefined || v === null ? '' : String(v).trim());
const on = (v: unknown) => ['on', 'true', '1', 'yes'].includes(str(v).toLowerCase());

/**
 * SillyTavern reads key=value only before the free text, so `/randomname japanese era=medieval`
 * arrives as one string: its key=value words become options, the rest is the free text.
 */
function splitArgs(
  named: Record<string, unknown>,
  unnamed: unknown,
): [Record<string, unknown>, string] {
  const args: Record<string, unknown> = { ...named };
  const rest = str(unnamed)
    .split(/\s+/)
    .filter((w) => {
      const m = /^(\w+)=(.*)$/.exec(w);
      if (m) args[m[1]!] = m[2];
      return !m && w;
    });
  return [args, rest.join(' ')];
}

/** What was last typed in the chat box (SillyTavern empties it before running a command). */
let typed = '';

/**
 * A command typed alone in the chat box shows nothing: its result goes nowhere unless piped.
 * So /randomname typed alone shows its names in a popup; piped (`/randomname | /echo`) or run from a
 * script, it only returns them.
 */
function showIfTypedAlone(list: string[]) {
  const c = ctx();
  const fromChatBox = document
    .querySelector('#form_sheld')
    ?.classList.contains('isExecutingCommandsFromChatInput');
  if (!fromChatBox || typed.includes('|') || !list.length) return;
  if (!c.callGenericPopup || !c.POPUP_TYPE) {
    toast().info(list.join(', '));
    return;
  }
  const box = document.createElement('div');
  box.innerHTML =
    '<h3>Names</h3><div class="rpgn-list" style="display:flex;flex-wrap:wrap;gap:4px;justify-content:center"></div><small>Click a name to copy it.</small>';
  nameButtons(list, jq(box.querySelector('.rpgn-list')!));
  void c.callGenericPopup(box, c.POPUP_TYPE.TEXT);
}

function describe(s: Settings): string {
  const culture = s.culture ? (findCulture(s.culture)?.label ?? s.culture) : 'any culture';
  return `${culture}, ${s.era}${s.invented ? ', invented' : ''}`;
}

export function registerSlashCommands() {
  const c = ctx();
  const {
    SlashCommandParser,
    SlashCommand,
    SlashCommandNamedArgument,
    SlashCommandArgument,
    ARGUMENT_TYPE,
  } = c;
  const box = document.querySelector<HTMLTextAreaElement>('#send_textarea');
  box?.addEventListener('input', () => {
    if (box.value.trim()) typed = box.value;
  });
  if (!SlashCommandParser?.addCommandObject) {
    log('this SillyTavern is too old for /randomname; the macros and name pool still work');
    return;
  }
  const named = (name: string, description: string, enumList?: string[]) =>
    SlashCommandNamedArgument.fromProps({
      name,
      description,
      typeList: ARGUMENT_TYPE.STRING,
      ...(enumList ? { enumList } : {}),
    });

  SlashCommandParser.addCommandObject(
    SlashCommand.fromProps({
      // Not /name: SillyTavern already uses that as an alias for /persona.
      name: 'randomname',
      aliases: ['names'],
      returns: 'names, separated by commas',
      callback: (namedArgs: Record<string, unknown>, unnamed: unknown) => {
        const [args, rest] = splitArgs(namedArgs, unnamed);
        const s = effective();
        try {
          const list = names({
            culture: str(args.culture) || rest || s.culture || undefined,
            sex: (str(args.sex) || s.sex) as NameOptions['sex'],
            era: (str(args.era) || s.era) as Era,
            script: (str(args.script) || 'latin') as NameOptions['script'],
            count: Number(str(args.count) || 1),
            invented: args.invented === undefined ? s.invented : on(args.invented),
          }).map((n) => pick(n, str(args.part) || 'full'));
          showIfTypedAlone(list);
          return list.join(', ');
        } catch (e) {
          toast().error((e as Error).message);
          return '';
        }
      },
      namedArgumentList: [
        named(
          'culture',
          'culture or language, e.g. japanese, norse, east-slavic (default: settings)',
        ),
        named('sex', 'f, m or any', ['f', 'm', 'any']),
        named('era', 'when the names are from', [...ERAS]),
        named('script', 'writing system', ['latin', 'ru', 'ja', 'ko', 'zh']),
        named('count', 'how many names (default 1)'),
        named('invented', "made-up names in the culture's sound", ['on', 'off']),
        named('part', 'full, given or family', ['full', 'given', 'family']),
      ],
      unnamedArgumentList: [
        SlashCommandArgument.fromProps({ description: 'culture', typeList: ARGUMENT_TYPE.STRING }),
      ],
      helpString: `<div>Real names by culture, sex and era, weighted by how many people held them.</div>
        <div>Examples: <code>/randomname japanese era=medieval</code>, <code>/randomname norse sex=f count=5</code>, <code>/randomname celtic invented=on</code>.</div>
        <div>Pipe it on: <code>/randomname french | /echo</code></div>`,
    }),
  );

  SlashCommandParser.addCommandObject(
    SlashCommand.fromProps({
      name: 'namepool',
      returns: 'the name pool settings for this chat',
      callback: async (namedArgs: Record<string, unknown>, unnamed: unknown) => {
        const [args, rest] = splitArgs(namedArgs, unnamed);
        const meta = ctx().chatMetadata;
        if (!meta) return '';
        const word = rest.toLowerCase();
        if (word === 'reroll') {
          forgetKeptNames();
          await ctx().saveMetadata();
          toast().info('The name macros will draw new names in this chat');
          return '';
        }
        const next: ChatOverride = word === 'reset' ? {} : { ...chatOverride() };
        if (word === 'off') next.pool = false;
        else if (word === 'on') next.pool = true;
        else if (word && word !== 'reset') next.culture = word;
        if (args.culture !== undefined) next.culture = str(args.culture);
        if (args.era !== undefined) next.era = str(args.era) as Era;
        if (args.invented !== undefined) next.invented = on(args.invented);
        if (next.culture && !findCulture(next.culture)) {
          toast().error(
            `Unknown culture "${next.culture}". Try: ${cultures()
              .map((x) => x.slug)
              .join(', ')}`,
          );
          return '';
        }
        if (next.era && !ERAS.includes(next.era)) {
          toast().error(`Era is one of: ${ERAS.join(', ')}`);
          return '';
        }
        const changed = word || Object.keys(args).length;
        if (changed) {
          meta[KEY] = next;
          await ctx().saveMetadata();
        }
        const s = effective();
        const msg = s.pool
          ? `Name pool for this chat: ${describe(s)}`
          : 'Name pool is off for this chat';
        if (changed) toast().info(msg);
        return msg;
      },
      namedArgumentList: [
        named('culture', 'culture for this chat'),
        named('era', 'era for this chat', [...ERAS]),
        named('invented', 'invented names for this chat', ['on', 'off']),
      ],
      unnamedArgumentList: [
        SlashCommandArgument.fromProps({
          description: 'a culture, or on / off / reset / reroll',
          typeList: ARGUMENT_TYPE.STRING,
        }),
      ],
      helpString: `<div>Sets the name pool for this chat only (saved with the chat).</div>
        <div><code>/namepool japanese era=medieval</code>, <code>/namepool celtic invented=on</code>, <code>/namepool off</code>, <code>/namepool reset</code> (back to the extension settings), <code>/namepool reroll</code> (new names for this chat's <code>{{randomname}}</code> macros). With nothing, says what this chat uses.</div>`,
    }),
  );
}
