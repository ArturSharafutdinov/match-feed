import { useEffect, useState, type RefObject } from 'react';
import { snapToWords } from '../lib/selection';

export interface TextSelection {
  /** The word or phrase as it will be saved: edges snapped to word boundaries. */
  term: string;
  /** Copy of the range: positions the popup even after the selection is gone. */
  range: Range;
}

/** Quiet time after the last change, so the popup does not flicker while dragging. */
const SETTLE_MS = 200;
/** On phones a press inside the popup can drop the selection before `click` arrives. */
const KEEP_AFTER_PRESS_MS = 500;

function offsetIn(root: Node, node: Node, offset: number): number {
  const range = document.createRange();
  range.selectNodeContents(root);
  range.setEnd(node, offset);
  return range.toString().length;
}

/** The selection if it lies entirely inside `root`, otherwise null. */
function read(root: HTMLElement): { term: string; range: Range; key: string } | null {
  const selection = window.getSelection();
  if (!selection || selection.rangeCount === 0 || selection.isCollapsed) return null;

  const range = selection.getRangeAt(0);
  if (!root.contains(range.startContainer) || !root.contains(range.endContainer)) return null;

  const start = offsetIn(root, range.startContainer, range.startOffset);
  const end = offsetIn(root, range.endContainer, range.endOffset);
  const term = snapToWords(root.textContent ?? '', start, end);
  if (!term) return null;

  return { term, range: range.cloneRange(), key: `${start}:${end}` };
}

/**
 * What is selected within `scope`. Updates after a pause and never while the mouse
 * button is down; clearing is noticed at once. Pressing inside `keep` (the popup
 * with actions) does not dismiss the selection.
 */
export function useTextSelection(
  scope: RefObject<HTMLElement>,
  keep: RefObject<HTMLElement>,
): TextSelection | null {
  const [current, setCurrent] = useState<TextSelection | null>(null);

  useEffect(() => {
    let timer: number | undefined;
    let mouseDown = false;
    let pressedInside = false;
    let lastKey = '';

    const apply = () => {
      const root = scope.current;
      const next = root ? read(root) : null;

      if (!next) {
        if (pressedInside) return;
        lastKey = '';
        setCurrent(null);
        return;
      }

      // Same selection: keep the object, or consumers would reset their state.
      if (next.key === lastKey) return;
      lastKey = next.key;
      setCurrent({ term: next.term, range: next.range });
    };

    const schedule = () => {
      window.clearTimeout(timer);
      timer = window.setTimeout(() => {
        if (!mouseDown) apply();
      }, SETTLE_MS);
    };

    const onSelectionChange = () => {
      const selection = window.getSelection();
      if (!selection || selection.isCollapsed) {
        window.clearTimeout(timer);
        apply();
        return;
      }
      schedule();
    };

    const onPointerDown = (event: PointerEvent) => {
      if (event.pointerType === 'mouse') mouseDown = true;
      if (keep.current && event.target instanceof Node && keep.current.contains(event.target))
        pressedInside = true;
    };

    const onPointerUp = () => {
      if (mouseDown) {
        mouseDown = false;
        schedule();
      }
      if (pressedInside) {
        window.setTimeout(() => {
          pressedInside = false;
          apply();
        }, KEEP_AFTER_PRESS_MS);
      }
    };

    document.addEventListener('selectionchange', onSelectionChange);
    document.addEventListener('pointerdown', onPointerDown, true);
    document.addEventListener('pointerup', onPointerUp, true);
    document.addEventListener('pointercancel', onPointerUp, true);
    return () => {
      window.clearTimeout(timer);
      document.removeEventListener('selectionchange', onSelectionChange);
      document.removeEventListener('pointerdown', onPointerDown, true);
      document.removeEventListener('pointerup', onPointerUp, true);
      document.removeEventListener('pointercancel', onPointerUp, true);
    };
  }, [scope, keep]);

  return current;
}
