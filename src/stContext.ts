// What the SillyTavern extension's parts share: SillyTavern's API as used here, the settings
// (global, and per chat from /namepool), and drawing one name from them.
import { ERAS, isLoaded, names, type NameOptions } from './index.js';

/** The parts of SillyTavern.getContext() this extension uses. */
type StContext = {
  name1: string;
  name2: string;
  extensionSettings: Record<string, unknown>;
  chatMetadata?: Record<string, unknown>;
  saveMetadata(): Promise<void>;
  saveMetadataDebounced?(): void;
  getCurrentChatId?(): string | undefined;
  callGenericPopup?(content: HTMLElement, type: number): Promise<unknown>;
  POPUP_TYPE?: { TEXT: number };
  saveSettingsDebounced(): void;
  setExtensionPrompt(
    key: string,
    value: string,
    position: number,
    depth: number,
    scan: boolean,
    role: number,
  ): void;
  registerMacro(key: string, fn: () => string, description: string): void;
  macros?: { register(key: string, definition: object): void };
  powerUserSettings?: { experimental_macro_engine?: boolean };
  SlashCommandParser?: { addCommandObject(command: unknown): void };
  SlashCommand: { fromProps(props: object): unknown };
  SlashCommandNamedArgument: { fromProps(props: object): unknown };
  SlashCommandArgument: { fromProps(props: object): unknown };
  ARGUMENT_TYPE: { STRING: string };
};
/** The jQuery calls the settings panel makes. */
export type Jq = {
  append(html: string): Jq;
  on(event: string, handler: (this: HTMLInputElement & HTMLSelectElement) => void): Jq;
  empty(): Jq;
  text(text: string): Jq;
  appendTo(target: Jq): Jq;
};
declare const SillyTavern: { getContext(): StContext };
declare const $: (selector: string | Element) => Jq;
declare const toastr: Toast;
/** SillyTavern's page globals, reached through these so the other files declare nothing. */
export const toast = (): Toast => toastr;
export const jq = (selector: string | Element): Jq => $(selector);
type Toast = {
  error(msg: string): void;
  success(msg: string): void;
  info(msg: string): void;
};

export const KEY = 'namesmith';
/** Chat metadata key for the names the macros drew in that chat. */
const KEPT = 'namesmith_names';
export type Era = (typeof ERAS)[number];
export type Settings = {
  culture: string;
  sex: 'f' | 'm' | 'any';
  era: Era;
  invented: boolean;
  /** Put a few fresh names into every prompt for new characters. */
  pool: boolean;
  poolSize: number;
};
/** What one chat changes from the settings (`/namepool`), kept in the chat's metadata. */
export type ChatOverride = Partial<Pick<Settings, 'culture' | 'era' | 'invented' | 'pool'>>;
const DEFAULTS: Settings = {
  culture: '',
  sex: 'any',
  era: 'modern',
  invented: false,
  pool: true,
  poolSize: 6,
};
export const IN_CHAT = 1;
export const SYSTEM = 0;

export const ctx = () => SillyTavern.getContext();
export const log = (...a: unknown[]) => console.warn('[Namesmith]', ...a);

export function settings(): Settings {
  const all = ctx().extensionSettings;
  const merged: Settings = { ...DEFAULTS, ...((all[KEY] as Partial<Settings> | undefined) ?? {}) };
  all[KEY] = merged;
  return merged;
}
export function chatOverride(): ChatOverride {
  return (ctx().chatMetadata?.[KEY] as ChatOverride | undefined) ?? {};
}
/** The settings with this chat's override on top. */
export const effective = (): Settings => ({ ...settings(), ...chatOverride() });

export const pick = (n: { full: string; given: string; family: string | null }, part: string) =>
  part === 'given' ? n.given : part === 'family' ? (n.family ?? n.given) : n.full;

/** One name from the effective settings with `over` on top; '' until loaded or on a bad culture. */
export function draw(
  over: Partial<NameOptions> = {},
  part: 'full' | 'given' | 'family' = 'full',
): string {
  if (!isLoaded()) return '';
  const s = effective();
  try {
    return pick(
      names({
        culture: s.culture || undefined,
        sex: s.sex,
        era: s.era,
        invented: s.invented,
        ...over,
        count: 1,
      })[0]!,
      part,
    );
  } catch (e) {
    log((e as Error).message);
    return '';
  }
}

/** The names the macros drew in this chat, by macro call; empty outside a chat. */
export function keptNames(): Record<string, string> {
  const c = ctx();
  if (!c.chatMetadata || !c.getCurrentChatId?.()) return {};
  return (c.chatMetadata[KEPT] as Record<string, string> | undefined) ?? {};
}

export function forgetKeptNames() {
  const meta = ctx().chatMetadata;
  if (meta) delete meta[KEPT];
}

/**
 * A macro's name in this chat. The first use draws it and saves it with the chat, so a card
 * that says {{randomname_f}} gets the same woman every turn; a new chat draws again. Outside a
 * chat (a card preview) it is a fresh draw each time.
 */
export function keptName(
  id: string,
  over: Partial<NameOptions>,
  part: 'full' | 'given' | 'family',
): string {
  const c = ctx();
  if (!c.chatMetadata || !c.getCurrentChatId?.()) return draw(over, part);
  const kept = (c.chatMetadata[KEPT] ??= {}) as Record<string, string>;
  if (kept[id]) return kept[id];
  const name = draw({ ...over, avoid: Object.values(kept).join('\n') }, part);
  if (!name) return name;
  kept[id] = name;
  try {
    if (c.saveMetadataDebounced) c.saveMetadataDebounced();
    else void c.saveMetadata().catch((e) => log('could not save the chat', e));
  } catch (e) {
    log('could not save the chat', e);
  }
  return name;
}

/** Names as buttons that copy themselves when clicked (the panel's list and /randomname's popup). */
export function nameButtons(list: string[], target: Jq) {
  for (const n of list)
    jq('<span class="menu_button" style="padding:2px 8px;white-space:nowrap">')
      .text(n)
      .on('click', () => {
        void navigator.clipboard?.writeText(n);
        toast().success(`Copied ${n}`);
      })
      .appendTo(target);
}
