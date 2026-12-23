import { useEffect, useMemo, useRef, useState, type ReactNode, type Ref } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import {
  api,
  type BulkKeywordsResult,
  type BulkSkipReason,
  type Keyword,
  type KeywordKind,
} from '../../api';
import { pluralRu } from '../../i18n/plural';
import {
  BULK_LIMIT,
  findConflicts,
  reportTerms,
  splitTerms,
  type InvalidReason,
  type TermReport,
} from '../../lib/termList';
import { MAX_TERM_LENGTH } from '../../lib/selection';
import { Button } from '../ui/Button';
import { Dialog } from '../ui/Dialog';
import { Note } from '../ui/Note';
import { TextArea } from '../ui/TextArea';
import { KEYWORD_CHIP, KEYWORD_SECTIONS } from './KeywordSection';
import './bulk-add-dialog.css';

export interface BulkAddDialogProps {
  open: boolean;
  onClose: () => void;
  subscriptionId: number;
  /** Все слова подписки: дубли ищем среди общих (`source_id === null`). */
  keywords: Keyword[];
}

const KINDS: KeywordKind[] = KEYWORD_SECTIONS.map((section) => section.kind);
const EMPTY: Record<KeywordKind, string> = { require: '', include: '', exclude: '' };

const PLACEHOLDER: Record<KeywordKind, string> = {
  require: 'Например, vue',
  include: 'Например:\nnuxt\npinia\nвью',
  exclude: 'Например, ищу работу',
};

const REASON: Record<BulkSkipReason | InvalidReason, string> = {
  duplicate: 'уже есть',
  too_long: `длиннее ${MAX_TERM_LENGTH} знаков`,
  only_punctuation: 'одни знаки препинания',
};

/** Сколько слов показываем в перечне, остальные сворачиваем в «и ещё N». */
const SHOWN = 4;

const short = (term: string): string => (term.length > 28 ? `${term.slice(0, 28)}…` : term);

function quote(terms: string[]): string {
  const shown = terms
    .slice(0, SHOWN)
    .map((term) => `«${short(term)}»`)
    .join(', ');
  return terms.length > SHOWN ? `${shown} и ещё ${terms.length - SHOWN}` : shown;
}

const wordsOf = (count: number): string => pluralRu(count, ['слово', 'слова', 'слов']);

/** Текст ошибки сервера как законченное предложение: точка нужна, когда её нет. */
const sentence = (text: string): string => (/[.!?…]$/.test(text) ? text : `${text}.`);

/** Итог по одному полю, пока слова только вставлены: сколько добавится и что пропустится. Пусто — null. */
function describe(report: TermReport): ReactNode {
  const parts = [
    report.fresh.length > 0 && `добавится ${report.fresh.length}`,
    report.duplicates.length > 0 && `уже есть ${report.duplicates.length}`,
    report.invalid.length > 0 && `не подойдёт ${report.invalid.length}`,
  ].filter(Boolean) as string[];
  if (parts.length === 0) return null;

  const counts = parts.join(', ');
  return (
    <>
      <span className="bulk-add__count">{counts.charAt(0).toUpperCase() + counts.slice(1)}</span>
      {report.duplicates.length > 0 && (
        <span className="bulk-add__detail">Уже есть: {quote(report.duplicates)}</span>
      )}
      {report.invalid.length > 0 && (
        <span className="bulk-add__detail">
          Не подойдёт:{' '}
          {report.invalid
            .map((item) => `«${short(item.term)}» (${REASON[item.reason]})`)
            .join(', ')}
        </span>
      )}
    </>
  );
}

/**
 * Окно «Добавить списком»: три поля по видам слов, итог под каждым, одна кнопка на всё.
 * Слова общие для всей подписки. Разбор и поиск дублей повторяют серверные, но решает сервер:
 * в итоге показывается то, что он ответил.
 */
export function BulkAddDialog({
  open,
  onClose,
  subscriptionId,
  keywords,
}: BulkAddDialogProps): JSX.Element {
  const queryClient = useQueryClient();
  const [texts, setTexts] = useState(EMPTY);
  const [result, setResult] = useState<BulkKeywordsResult | null>(null);
  const firstField = useRef<HTMLTextAreaElement>(null);
  const resultBlock = useRef<HTMLDivElement>(null);

  // Окно открывается сразу в первое поле: курсор там нужен, чтобы вставить список.
  useEffect(() => {
    if (open && !result) firstField.current?.focus();
  }, [open, result]);

  // После отправки кнопка «Добавить» исчезает вместе с фокусом: переносим его на итог, и скринридер читает его сразу.
  useEffect(() => {
    if (result) resultBlock.current?.focus();
  }, [result]);

  const existing = useMemo(() => {
    const byKind: Record<KeywordKind, string[]> = { require: [], include: [], exclude: [] };
    for (const keyword of keywords)
      if (keyword.source_id === null) byKind[keyword.kind].push(keyword.term);
    return byKind;
  }, [keywords]);

  const parsed = useMemo(() => {
    const lists: Record<KeywordKind, string[]> = { require: [], include: [], exclude: [] };
    const reports = {} as Record<KeywordKind, TermReport>;
    for (const kind of KINDS) {
      lists[kind] = splitTerms(texts[kind]);
      reports[kind] = reportTerms(lists[kind], existing[kind]);
    }
    const fresh: Record<KeywordKind, string[]> = {
      require: reports.require.fresh,
      include: reports.include.fresh,
      exclude: reports.exclude.fresh,
    };
    return {
      lists,
      reports,
      total: KINDS.reduce((sum, kind) => sum + lists[kind].length, 0),
      freshCount: KINDS.reduce((sum, kind) => sum + fresh[kind].length, 0),
      conflicts: findConflicts(fresh, existing),
    };
  }, [texts, existing]);

  const add = useMutation({
    mutationFn: () => api.addKeywordsBulk(subscriptionId, parsed.lists),
    onSuccess: (response) => {
      void queryClient.invalidateQueries({ queryKey: ['keywords', subscriptionId] });
      setTexts(EMPTY);
      setResult(response);
    },
  });

  const close = () => {
    setResult(null);
    add.reset();
    onClose();
  };

  const tooMany = parsed.total > BULK_LIMIT;
  const canAdd = parsed.freshCount > 0 && !tooMany && !add.isPending;

  const footer = result ? (
    <Button variant="accent" onClick={close}>
      Готово
    </Button>
  ) : (
    <>
      <Button onClick={close}>Отмена</Button>
      <Button
        variant="accent"
        disabled={!canAdd}
        aria-busy={add.isPending || undefined}
        onClick={() => add.mutate()}
      >
        {parsed.freshCount > 0
          ? `Добавить ${parsed.freshCount} ${wordsOf(parsed.freshCount)}`
          : 'Добавить'}
      </Button>
    </>
  );

  return (
    <Dialog open={open} onClose={close} title="Добавить слова списком" width="md" footer={footer}>
      {result ? (
        <BulkResult result={result} blockRef={resultBlock} />
      ) : (
        <>
          <p className="bulk-add__lead">
            Слова встанут на всю подписку, на все её источники, и сработают на новые сообщения.
            Каждое слово или фраза с новой строки или через запятую.
          </p>

          <div className="bulk-add__fields">
            {KEYWORD_SECTIONS.map((section, index) => {
              const glyph = KEYWORD_CHIP[section.kind].prefix;
              return (
                <TextArea
                  key={section.kind}
                  ref={index === 0 ? firstField : undefined}
                  label={
                    <>
                      {glyph && (
                        <span className="bulk-add__glyph" aria-hidden="true">
                          {glyph}
                        </span>
                      )}
                      {section.title}
                    </>
                  }
                  placeholder={PLACEHOLDER[section.kind]}
                  rows={section.kind === 'include' ? 4 : 2}
                  spellCheck={false}
                  value={texts[section.kind]}
                  hint={describe(parsed.reports[section.kind]) ?? 'Пока пусто'}
                  onChange={(event) =>
                    setTexts((current) => ({ ...current, [section.kind]: event.target.value }))
                  }
                />
              );
            })}
          </div>

          <div className="bulk-add__notes">
            {parsed.conflicts.length > 0 && (
              <Note
                title={
                  parsed.conflicts.length === 1
                    ? 'Слово в двух видах сразу.'
                    : 'Слова в двух видах сразу.'
                }
              >
                {quote(parsed.conflicts)} {parsed.conflicts.length === 1 ? 'окажется' : 'окажутся'}{' '}
                и в стоп-словах, и среди нужных слов: такие сообщения не придут никогда.
              </Note>
            )}
            {tooMany && (
              <Note tone="danger" title="Слишком много слов.">
                За один раз можно добавить не больше {BULK_LIMIT}, сейчас {parsed.total}. Разбейте
                список на части.
              </Note>
            )}
            {add.error && (
              <Note tone="danger" title="Не получилось добавить.">
                {sentence(add.error.message)} Слова остались в полях, попробуйте ещё раз.
              </Note>
            )}
          </div>
        </>
      )}
    </Dialog>
  );
}

/** Что ответил сервер: сколько добавлено и что пропущено с причинами. */
function BulkResult({
  result,
  blockRef,
}: {
  result: BulkKeywordsResult;
  blockRef: Ref<HTMLDivElement>;
}): JSX.Element {
  const added = result.added.length;
  const hidden = result.skipped.length - SHOWN * 2;

  return (
    <div className="bulk-add__result" tabIndex={-1} ref={blockRef}>
      <Note title={added > 0 ? `Добавлено ${added} ${wordsOf(added)}.` : 'Ничего не добавилось.'}>
        {added > 0
          ? 'Они сработают на сообщения, которые придут с этого момента.'
          : 'Все слова из списка уже есть или не подошли.'}
      </Note>

      {result.skipped.length > 0 && (
        <>
          <p className="bulk-add__skipped-title">Не добавлено: {result.skipped.length}</p>
          <ul className="bulk-add__skipped">
            {result.skipped.slice(0, SHOWN * 2).map((item, index) => (
              <li key={`${item.kind}-${item.term}-${index}`}>
                <span className="bulk-add__skipped-term">«{short(item.term)}»</span>{' '}
                {REASON[item.reason]}
              </li>
            ))}
            {hidden > 0 && <li>и ещё {hidden}</li>}
          </ul>
        </>
      )}
    </div>
  );
}
