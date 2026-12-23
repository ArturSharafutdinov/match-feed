import { useEffect, useLayoutEffect, useRef, useState, type RefObject } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { api, type KeywordKind } from '../../api';
import { useTextSelection, type TextSelection } from '../../hooks/useTextSelection';
import { cx } from '../../lib/cx';
import { MAX_TERM_LENGTH } from '../../lib/selection';
import { KEYWORD_CHIP, KEYWORD_SECTIONS } from '../keywords/KeywordSection';
import './keyword-popup.css';

export interface KeywordPopupProps {
  /** Текст сообщения: выделение работает только внутри него. */
  scope: RefObject<HTMLElement>;
  /** Подписка, в которую попадёт слово: общее для всех её источников. */
  subscriptionId: number;
  subscriptionName: string;
}

type Outcome =
  | { status: 'added'; kind: KeywordKind; term: string; id: number; range: Range }
  | { status: 'failed'; term: string; message: string; range: Range };

const SCREEN_MARGIN = 8;
/** Высота «хвостика» и зазор до выделения. */
const GAP = 10;
/** На телефоне под выделением остаются ручки и системное меню: плашку опускаем ниже. */
const TOUCH_GAP = 30;
const OUTCOME_MS = 8000;

function addedTitle(kind: KeywordKind, term: string): string {
  if (kind === 'require') return `Обязательное слово «${term}» добавлено`;
  if (kind === 'include') return `Слово «${term}» добавлено в «любое из»`;
  return `Стоп-слово «${term}» добавлено`;
}

/** Ближайший предок с прокруткой: когда выделение уезжает за его край, плашку прячем. */
function scrollParent(node: HTMLElement | null): HTMLElement | null {
  for (let parent = node?.parentElement ?? null; parent; parent = parent.parentElement) {
    const overflow = getComputedStyle(parent).overflowY;
    if (overflow === 'auto' || overflow === 'scroll') return parent;
  }
  return null;
}

/**
 * Ставит плашку у диапазона: над первой строкой выделения, на сенсорных экранах — под последней.
 * Координаты уходят в CSS-переменные, а не в `style`, чтобы вёрстка оставалась в CSS.
 */
function place(popup: HTMLElement, range: Range, bounds: HTMLElement | null): void {
  const rects = range.getClientRects();
  const first = rects[0] ?? range.getBoundingClientRect();
  const last = rects[rects.length - 1] ?? first;
  const coarse = window.matchMedia('(pointer: coarse)').matches;
  const { offsetWidth: width, offsetHeight: height } = popup;

  const edge = bounds?.getBoundingClientRect();

  // Над выделением не должна закрываться шапка листа: верхний край — край прокручиваемой области.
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
 * Плашка над выделенным в сообщении словом: добавляет его в обязательные, «любое из» или стоп-слова
 * подписки. Слово общее для всех источников. Уже найденные сообщения не пересматриваются:
 * ключевые слова работают на новые.
 */
export function KeywordPopup({
  scope,
  subscriptionId,
  subscriptionName,
}: KeywordPopupProps): JSX.Element {
  const queryClient = useQueryClient();
  const popupRef = useRef<HTMLDivElement>(null);
  const selection = useTextSelection(scope, popupRef);

  const [outcome, setOutcome] = useState<Outcome | null>(null);
  // Выделение, из которого слово уже добавлено или плашку закрыли: к нему не возвращаемся.
  const [dismissed, setDismissed] = useState<TextSelection | null>(null);
  const [announcement, setAnnouncement] = useState('');

  const fresh = selection !== null && selection !== dismissed ? selection : null;
  const anchor = outcome?.range ?? fresh?.range ?? null;
  const view = outcome ? 'outcome' : fresh ? 'choose' : null;

  // Новое выделение заменяет прошлый итог.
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
      setAnnouncement(`${addedTitle(kind, chosen.term)}. Действует на новые сообщения.`);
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
      setAnnouncement(`Не получилось добавить «${chosen.term}»: ${cause.message}`);
    },
  });

  const undo = useMutation({
    mutationFn: (added: Extract<Outcome, { status: 'added' }>) => api.deleteKeyword(added.id),
    onSuccess: (_, added) => {
      void refresh();
      setOutcome(null);
      setAnnouncement(`Слово «${added.term}» убрано`);
    },
    onError: (cause: Error, added) => {
      setOutcome({
        status: 'failed',
        term: added.term,
        message: cause.message,
        range: added.range,
      });
      setAnnouncement(`Не получилось убрать «${added.term}»: ${cause.message}`);
    },
  });

  const dismiss = () => {
    if (selection) setDismissed(selection);
    setOutcome(null);
    window.getSelection()?.removeAllRanges();
  };
  const dismissRef = useRef(dismiss);
  dismissRef.current = dismiss;

  // Положение плашки. Размер меняется вместе с содержимым, поэтому пересчёт и по виду, и по итогу.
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

  // Escape закрывает плашку и не доходит до горячих клавиш страницы (на телефоне он закрывает лист чтения).
  // Нажатие мимо плашки убирает итог.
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

  // Итог гаснет сам, если на него не смотрят: наведённый или сфокусированный остаётся.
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
          aria-label={outcome ? 'Результат' : `Добавить «${fresh?.term ?? ''}» в ключевые слова`}
          // Нажатие на плашку не должно снимать выделение, из которого берётся слово.
          onMouseDown={(event) => event.preventDefault()}
        >
          {outcome ? (
            <>
              <p className="keyword-popup__message" aria-hidden="true">
                <b>
                  {outcome.status === 'added'
                    ? addedTitle(outcome.kind, outcome.term)
                    : `Не добавлено: «${outcome.term}»`}
                </b>
                <span>
                  {outcome.status === 'added'
                    ? `Подписка «${subscriptionName}»: только новые сообщения`
                    : outcome.message}
                </span>
              </p>
              <button
                type="button"
                className="keyword-popup__button"
                disabled={undo.isPending}
                onClick={() => (outcome.status === 'added' ? undo.mutate(outcome) : dismiss())}
              >
                {outcome.status === 'added' ? 'Отменить' : 'Закрыть'}
              </button>
            </>
          ) : (
            fresh && (
              <>
                <span className="keyword-popup__term" title={fresh.term}>
                  {tooLong
                    ? `Слишком длинно: ${fresh.term.length} из ${MAX_TERM_LENGTH} знаков`
                    : `«${fresh.term}»`}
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
