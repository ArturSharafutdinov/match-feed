import { useEffect, useRef } from 'react';

export type HotkeyMap = Record<string, (event: KeyboardEvent) => void>;

/** Клавиши, которые можно удерживать для повтора: прокрутка списка. Остальные срабатывают один раз. */
const REPEATABLE = new Set(['j', 'k']);

function isTyping(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  return target.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName);
}

/**
 * Клавиша без привязки к раскладке: при русской раскладке physical J даёт «о», но `code` остаётся KeyJ.
 * Слэш и вопрос — одна физическая клавиша, различаются по Shift.
 */
function physicalKey(event: KeyboardEvent): string | undefined {
  const letter = /^Key([A-Z])$/.exec(event.code);
  if (letter?.[1]) return letter[1].toLowerCase();
  if (event.code === 'Slash') return event.shiftKey ? '?' : '/';
  return undefined;
}

/**
 * Горячие клавиши страницы. Не срабатывают с модификаторами, во время набора текста
 * (кроме Escape), при открытом диалоге и при удержании клавиши (кроме j/k).
 * Ищет обработчик сначала по `event.key`, затем по физической клавише, чтобы работать на любой раскладке.
 * Карту можно менять на каждом рендере: подписка не пересоздаётся.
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
