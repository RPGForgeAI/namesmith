// The generator's vocabulary, with no data behind it: safe for any bundle.

/** Birth eras: before 1500, 1500-1799, the 1800s, from 1900. */
export const ERAS = ['medieval', 'early modern', '1800s', 'modern'] as const;
export type Era = (typeof ERAS)[number];

/** Latin letters, or a culture's own writing. */
export const SCRIPTS = ['latin', 'ru', 'ja', 'ko', 'zh'] as const;
export type Script = (typeof SCRIPTS)[number];

/** `East and Southern African` -> `east-and-southern-african`. */
export const slugOf = (label: string) =>
  label
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');
