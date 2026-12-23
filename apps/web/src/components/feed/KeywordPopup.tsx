import { useEffect, useLayoutEffect, useRef, useState, type RefObject } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { api, type KeywordKind } from '../../api';
import { useTextSelection, type TextSelection } from '../../hooks/useTextSelection';
import { useText } from '../../i18n/locale';
import { cx } from '../../lib/cx';
import { MAX_TERM_LENGTH } from '../../lib/selection';
import { KEYWORD_CHIP, KEYWORD_SECTIONS } from '../keywords/KeywordSection';
import './keyword-popup.css';

const en = {
  added: (kind: KeywordKind, term: string) => {
    if (kind === 'require') return `Added “${term}” to required words`;
    if (kind === 'include') return `Added “${term}” to “any of”`;
    return `Added “${term}” to stop words`;
  },
  addedAnnouncement: (title: string) => `${title}. Applies to new messages.`,
  addFailed: (term: string, reason: string) => `Couldn’t add “${term}”: ${reason}`,
  removed: (term: string) => `Removed “${term}”`,
  removeFailed: (term: string, reason: string) => `Couldn’t remove “${term}”: ${reason}`,
  result: 'Result',
  addToKeywords: (term: string) => `Add “${term}” to keywords`,
  notAdded: (term: string) => `Not added: “${term}”`,
  appliesTo: (subscription: string) => `Subscription “${subscription}”: new messages only`,
  undo: 'Undo',
  close: 'Close',
  tooLong: (length: number, max: number) => `Too long: ${length} of ${max} characters`,
  quoted: (term: string) => `“${term}”`,
};
const ru: typeof en = {
  added: (kind, term) => {
    if (kind === 'require') return `Обязательное слово «${term}» добавлено`;
    if (kind === 'include') return `Слово «${term}» добавлено в «любое из»`;
    return `Стоп-слово «${term}» добавлено`;
  },
  addedAnnouncement: (title) => `${title}. Действует на новые сообщения.`,
  addFailed: (term, reason) => `Не получилось добавить «${term}»: ${reason}`,
  removed: (term) => `Слово «${term}» убрано`,
  removeFailed: (term, reason) => `Не получилось убрать «${term}»: ${reason}`,
  result: 'Результат',
  addToKeywords: (term) => `Добавить «${term}» в ключевые слова`,
  notAdded: (term) => `Не добавлено: «${term}»`,
  appliesTo: (subscription) => `Подписка «${subscription}»: только новые сообщения`,
  undo: 'Отменить',
  close: 'Закрыть',
  tooLong: (length, max) => `Слишком длинно: ${length} из ${max} знаков`,
  quoted: (term) => `«${term}»`,
};
const popupText = { en, ru };

export interface KeywordPopupProps {
  /** The message text: only selections inside it count. */
  scope: RefObject<HTMLElement>;
  /** The subscription that receives the keyword; it applies to all of its sources. */
  subscriptionId: number;
  subscriptionName: string;
}

type Outcome =
  | { status: 'added'; kind: KeywordKind; term: string; id: number; range: Range }
  | { status: 'failed'; term: string; message: string; range: Range };

const SCREEN_MARGIN = 8;
/** Height of the tail plus the gap to the selection. */
const GAP = 10;
/** Phones put selection handles and a system menu under the selection, so the popup goes lower. */
const TOUCH_GAP = 30;
const OUTCOME_MS = 8000;

/** The nearest scrolling ancestor: the popup hides when the selection leaves its bounds. */
function scrollParent(node: HTMLElement | null): HTMLElement | null {
  for (let parent = node?.parentElement ?? null; parent; parent = parent.parentElement) {
    const overflow = getComputedStyle(parent).overflowY;
    if (overflow === 'auto' || overflow === 'scroll') return parent;
  }
  return null;
}

/**
 * Positions the popup at the range: above the first line of the selection, or below the last
 * one on touch screens. Coordinates go into CSS variables rather than `style`, so that layout
 * stays in CSS.
 */
function place(popup: HTMLElement, range: Range, bounds: HTMLElement | null): void {
  const rects = range.getClientRects();
  const first = rects[0] ?? range.getBoundingClientRect();
  const last = rects[rects.length - 1] ?? first;
  const coarse = window.matchMedia('(pointer: coarse)').matches;
  const { offsetWidth: width, offsetHeight: height } = popup;

  const edge = bounds?.getBoundingClientRect();

  // The popup must not cover the sheet header, so the ceiling is the top of the scrolling area.
  const ceiling = Math.max(SCREEN_MARGIN, edge?.top ?? 0);
  const above = first.top - height - GAP;
  const below = last.bottom + (coarse ? TOUCH_GAP : GAP);
  let side: 'above' | 'below' = coarse ? 'below' : 'above';
  if (side === 'above' && above < ceiling) side = 'below';
  else if (side === 'below' && below + height > window.innerHeight - SCREEN_MARGIN) side = 'above';

  const anchor = side === 'above' ? first : last;
  const center = anchor.left + anchor.width / 2;
  const left = Math.min(
    Math.max(center - width / 2, SCREEN_MARGIN),
    Math.max(SCREEN_MARGIN, window.innerWidth - width - SCREEN_MARGIN),
  );
  const notch = Math.min(Math.max(center - left, 20), Math.max(20, width - 20));

  const hidden = edge !== undefined && (anchor.bottom < edge.top || anchor.top > edge.bottom);

  popup.style.setProperty('--kw-x', `${Math.round(left)}px`);
  popup.style.setProperty('--kw-y', `${Math.round(side === 'above' ? above : below)}px`);
  popup.style.setProperty('--kw-notch', `${Math.round(notch)}px`);
  popup.dataset.side = side;
  popup.toggleAttribute('data-offscreen', hidden);
}

/**
 * A popup over a word selected in a message that adds it to the subscription's required,
 * “any of” or stop words, for all of its sources. Existing matches are not re-evaluated:
 * keywords apply to new messages only.
 */
export function KeywordPopup({
  scope,
  subscriptionId,
  subscriptionName,
}: KeywordPopupProps): JSX.Element {
  const queryClient = useQueryClient();
  const popupRef = useRef<HTMLDivElement>(null);
  const selection = useTextSelection(scope, popupRef);
  const t = useText(popupText);

  const [outcome, setOutcome] = useState<Outcome | null>(null);
  // A selection already used to add a word, or closed by the user: never offer it again.
  const [dismissed, setDismissed] = useState<TextSelection | null>(null);
  const [announcement, setAnnouncement] = useState('');

  const fresh = selection !== null && selection !== dismissed ? selection : null;
  const anchor = outcome?.range ?? fresh?.range ?? null;
  const view = outcome ? 'outcome' : fresh ? 'choose' : null;

  // A new selection replaces the previous outcome.
  useEffect(() => {
    if (fresh) setOutcome(null);
  }, [fresh]);

  const refresh = () => queryClient.invalidateQueries({ queryKey: ['keywords', subscriptionId] });

  const add = useMutation({
    mutationFn: ({ kind, selection: chosen }: { kind: KeywordKind; selection: TextSelection }) =>
      api.addKeyword(subscriptionId, { term: chosen.term, kind, source_id: null }),
    onSuccess: (keyword, { kind, selection: chosen }) => {
      void refresh();
      setDismissed(chosen);
      setOutcome({ status: 'added', kind, term: chosen.term, id: keyword.id, range: chosen.range });
      setAnnouncement(t.addedAnnouncement(t.added(kind, chosen.term)));
      window.getSelection()?.removeAllRanges();
    },
    onError: (cause: Error, { selection: chosen }) => {
      setDismissed(chosen);
      setOutcome({
        status: 'failed',
        term: chosen.term,
        message: cause.message,
        range: chosen.range,
      });
      setAnnouncement(t.addFailed(chosen.term, cause.message));
    },
  });

  const undo = useMutation({
    mutationFn: (added: Extract<Outcome, { status: 'added' }>) => api.deleteKeyword(added.id),
    onSuccess: (_, added) => {
      void refresh();
      setOutcome(null);
      setAnnouncement(t.removed(added.term));
    },
    onError: (cause: Error, added) => {
      setOutcome({
        status: 'failed',
        term: added.term,
        message: cause.message,
        range: added.range,
      });
      setAnnouncement(t.removeFailed(added.term, cause.message));
    },
  });

  const dismiss = () => {
    if (selection) setDismissed(selection);
    setOutcome(null);
    window.getSelection()?.removeAllRanges();
  };
  const dismissRef = useRef(dismiss);
  dismissRef.current = dismiss;

  // Positioning. The size changes with the content, so recompute on both view and outcome changes.
  useLayoutEffect(() => {
    const popup = popupRef.current;
    if (!popup || !anchor) return;

    const bounds = scrollParent(scope.current);
    let frame = 0;
    const update = () => place(popup, anchor, bounds);
    const onMove = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(update);
    };

    update();
    window.addEventListener('scroll', onMove, true);
    window.addEventListener('resize', onMove);
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener('scroll', onMove, true);
      window.removeEventListener('resize', onMove);
    };
  }, [anchor, view, outcome?.status, scope]);

  // Escape closes the popup and must not reach the page hotkeys (on a phone it would close the
  // reading sheet). A press outside the popup dismisses the outcome.
  useEffect(() => {
    if (!view) return;

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      event.stopPropagation();
      dismissRef.current();
    };
    const onPointerDown = (event: PointerEvent) => {
      if (view !== 'outcome') return;
      if (event.target instanceof Node && popupRef.current?.contains(event.target)) return;
      setOutcome(null);
    };

    document.addEventListener('keydown', onKeyDown, true);
    document.addEventListener('pointerdown', onPointerDown, true);
    return () => {
      document.removeEventListener('keydown', onKeyDown, true);
      document.removeEventListener('pointerdown', onPointerDown, true);
    };
  }, [view]);

  // The outcome fades on its own, but stays while hovered or focused.
  useEffect(() => {
    if (!outcome) return;

    let timer = 0;
    const wait = (ms: number) => {
      timer = window.setTimeout(() => {
        if (popupRef.current?.matches(':hover, :focus-within')) wait(3000);
        else setOutcome(null);
      }, ms);
    };
    wait(OUTCOME_MS);
    return () => window.clearTimeout(timer);
  }, [outcome]);

  const tooLong = fresh !== null && fresh.term.length > MAX_TERM_LENGTH;

  return (
    <>
      <div className="sr-only" role="status" aria-live="polite">
        {announcement}
      </div>

      {view && (
        <div
          key={view}
          ref={popupRef}
          className={cx('keyword-popup', outcome && 'keyword-popup--outcome')}
          role="group"
          aria-label={outcome ? t.result : t.addToKeywords(fresh?.term ?? '')}
          // Pressing the popup must not clear the selection the word is taken from.
          onMouseDown={(event) => event.preventDefault()}
        >
          {outcome ? (
            <>
              <p className="keyword-popup__message" aria-hidden="true">
                <b>
                  {outcome.status === 'added'
                    ? t.added(outcome.kind, outcome.term)
                    : t.notAdded(outcome.term)}
                </b>
                <span>
                  {outcome.status === 'added' ? t.appliesTo(subscriptionName) : outcome.message}
                </span>
              </p>
              <button
                type="button"
                className="keyword-popup__button"
                disabled={undo.isPending}
                onClick={() => (outcome.status === 'added' ? undo.mutate(outcome) : dismiss())}
              >
                {outcome.status === 'added' ? t.undo : t.close}
              </button>
            </>
          ) : (
            fresh && (
              <>
                <span className="keyword-popup__term" title={fresh.term}>
                  {tooLong ? t.tooLong(fresh.term.length, MAX_TERM_LENGTH) : t.quoted(fresh.term)}
                </span>
                <div className="keyword-popup__actions">
                  {KEYWORD_SECTIONS.map((section) => (
                    <button
                      key={section.kind}
                      type="button"
                      className="keyword-popup__button"
                      disabled={tooLong || add.isPending}
                      onClick={() => add.mutate({ kind: section.kind, selection: fresh })}
                    >
                      {KEYWORD_CHIP[section.kind].prefix && (
                        <span className="keyword-popup__glyph" aria-hidden="true">
                          {KEYWORD_CHIP[section.kind].prefix}
                        </span>
                      )}
                      {section.action}
                    </button>
                  ))}
                </div>
              </>
            )
          )}
        </div>
      )}
    </>
  );
}
