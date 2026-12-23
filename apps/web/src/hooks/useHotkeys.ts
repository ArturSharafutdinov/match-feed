import { useEffect, useRef } from 'react';

export type HotkeyMap = Record<string, (event: KeyboardEvent) => void>;

/** Keys that repeat while held (list navigation). The rest fire once. */
const REPEATABLE = new Set(['j', 'k']);

function isTyping(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  return target.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName);
}

/**
 * Layout-independent key: with a Russian layout the J key types a Cyrillic letter,
 * but `code` is still KeyJ. “/” and “?” share a physical key and differ by Shift.
 */
function physicalKey(event: KeyboardEvent): string | undefined {
  const letter = /^Key([A-Z])$/.exec(event.code);
  if (letter?.[1]) return letter[1].toLowerCase();
  if (event.code === 'Slash') return event.shiftKey ? '?' : '/';
  return undefined;
}

/**
 * Page hotkeys. They do not fire with modifiers, while typing (except Escape), with
 * a dialog open, or on key repeat (except j/k). A handler is looked up by
 * `event.key` first and then by the physical key, so that any layout works.
 * The map may change on every render: the listener is not re-subscribed.
 */
export function useHotkeys(map: HotkeyMap, enabled = true): void {
  const latest = useRef(map);
  latest.current = map;

  useEffect(() => {
    if (!enabled) return;

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.ctrlKey || event.metaKey || event.altKey) return;
      if (event.key !== 'Escape' && isTyping(event.target)) return;
      if (document.querySelector('dialog[open]')) return;

      const key = latest.current[event.key] ? event.key : physicalKey(event);
      if (key === undefined) return;
      if (event.repeat && !REPEATABLE.has(key)) return;

      latest.current[key]?.(event);
    };

    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [enabled]);
}
