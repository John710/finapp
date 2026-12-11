/**
 * FinApp — selection movement and the shortcut in the palette (Ctrl+K).
 *
 * Pure functions, no React or DB (the suite pattern from HomeHub's
 * lib/palette.ts): where the selection is, and which key opens the dialog.
 */

/**
 * Selection after arrows, wrapping around the edges. An empty list has no selection (-1).
 */
export function moveSelection(index: number, delta: number, count: number): number {
  if (count <= 0) return -1;
  return (((index + delta) % count) + count) % count;
}

/** Selection after the list changes: it stays on an element that still exists. */
export function clampSelection(index: number, count: number): number {
  if (count <= 0) return -1;
  return Math.min(Math.max(index, 0), count - 1);
}

/** The element that Enter opens, or null if the list is empty. */
export function selectedItem<T>(items: readonly T[], index: number): T | null {
  if (index < 0 || index >= items.length) return null;
  return items[index] ?? null;
}

/** The key event parts the shortcut is read from, so tests can write it by hand. */
export type PaletteShortcutEvent = {
  ctrlKey: boolean;
  metaKey: boolean;
  altKey: boolean;
  code: string;
  key: string;
};

/**
 * Whether the event opens the dialog: the letter K with Ctrl or Cmd.
 *
 * `key` carries the letter of the current layout (in Cyrillic Ctrl+K arrives as a Cyrillic letter),
 * while `code` names the key itself and reads as "KeyK" in any layout.
 * Ctrl+Alt is AltGr on many layouts, so it is not the shortcut.
 */
export function isPaletteShortcut(event: PaletteShortcutEvent): boolean {
  if (!(event.ctrlKey || event.metaKey) || event.altKey) return false;
  return event.code === "KeyK" || event.key.toLowerCase() === "k";
}
