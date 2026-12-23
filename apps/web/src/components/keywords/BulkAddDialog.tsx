import { useEffect, useMemo, useRef, useState, type ReactNode, type Ref } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { api, type BulkKeywordsResult, type Keyword, type KeywordKind } from '../../api';
import { getLocale, useText } from '../../i18n/locale';
import {
  BULK_LIMIT,
  findConflicts,
  reportTerms,
  splitTerms,
  type TermReport,
} from '../../lib/termList';
import { Button } from '../ui/Button';
import { Dialog } from '../ui/Dialog';
import { Note } from '../ui/Note';
import { TextArea } from '../ui/TextArea';
import { bulkAddText } from './BulkAddDialog.text';
import { KEYWORD_CHIP, KEYWORD_SECTIONS } from './KeywordSection';
import './bulk-add-dialog.css';

export interface BulkAddDialogProps {
  open: boolean;
  onClose: () => void;
  subscriptionId: number;
  /** All keywords of the subscription; duplicates are searched among the shared ones (`source_id === null`). */
  keywords: Keyword[];
}

const KINDS: KeywordKind[] = KEYWORD_SECTIONS.map((section) => section.kind);
const EMPTY: Record<KeywordKind, string> = { require: '', include: '', exclude: '' };

/** How many words a list shows before collapsing the rest into “and N more”. */
const SHOWN = 4;

const short = (term: string): string => (term.length > 28 ? `${term.slice(0, 28)}…` : term);

function quote(terms: string[]): string {
  const t = bulkAddText[getLocale()];
  const shown = terms
    .slice(0, SHOWN)
    .map((term) => t.quoteTerm(short(term)))
    .join(', ');
  return terms.length > SHOWN ? t.andMore(shown, terms.length - SHOWN) : shown;
}

/** The server’s error text as a full sentence: adds the period when there is none. */
const sentence = (text: string): string => (/[.!?…]$/.test(text) ? text : `${text}.`);

/** Summary of one field before sending: what will be added and what skipped. Null when empty. */
function describe(report: TermReport): ReactNode {
  const t = bulkAddText[getLocale()];
  const parts = [
    report.fresh.length > 0 && t.willAdd(report.fresh.length),
    report.duplicates.length > 0 && t.duplicates(report.duplicates.length),
    report.invalid.length > 0 && t.invalid(report.invalid.length),
  ].filter(Boolean) as string[];
  if (parts.length === 0) return null;

  const counts = parts.join(', ');
  return (
    <>
      <span className="bulk-add__count">{counts.charAt(0).toUpperCase() + counts.slice(1)}</span>
      {report.duplicates.length > 0 && (
        <span className="bulk-add__detail">{t.duplicatesList(quote(report.duplicates))}</span>
      )}
      {report.invalid.length > 0 && (
        <span className="bulk-add__detail">
          {t.invalidList(
            report.invalid
              .map((item) => `${t.quoteTerm(short(item.term))} (${t.reason[item.reason]})`)
              .join(', '),
          )}
        </span>
      )}
    </>
  );
}

/**
 * “Add a list” dialog: a field per keyword kind, a summary under each and one button for all.
 * The words are shared by the whole subscription. Parsing and duplicate detection mirror the
 * server’s, but the server decides: the result shows what it answered.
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
  const t = useText(bulkAddText);
  const firstField = useRef<HTMLTextAreaElement>(null);
  const resultBlock = useRef<HTMLDivElement>(null);

  // The dialog opens with the cursor in the first field, ready for pasting a list.
  useEffect(() => {
    if (open && !result) firstField.current?.focus();
  }, [open, result]);

  // Sending removes the Add button along with the focus: move it to the result, so that screen
  // readers announce it right away.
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
      {t.done}
    </Button>
  ) : (
    <>
      <Button onClick={close}>{t.cancel}</Button>
      <Button
        variant="accent"
        disabled={!canAdd}
        aria-busy={add.isPending || undefined}
        onClick={() => add.mutate()}
      >
        {parsed.freshCount > 0 ? t.addWords(parsed.freshCount) : t.add}
      </Button>
    </>
  );

  return (
    <Dialog open={open} onClose={close} title={t.title} width="md" footer={footer}>
      {result ? (
        <BulkResult result={result} blockRef={resultBlock} />
      ) : (
        <>
          <p className="bulk-add__lead">{t.lead}</p>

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
                  placeholder={t.placeholder[section.kind]}
                  rows={section.kind === 'include' ? 4 : 2}
                  spellCheck={false}
                  value={texts[section.kind]}
                  hint={describe(parsed.reports[section.kind]) ?? t.emptyField}
                  onChange={(event) =>
                    setTexts((current) => ({ ...current, [section.kind]: event.target.value }))
                  }
                />
              );
            })}
          </div>

          <div className="bulk-add__notes">
            {parsed.conflicts.length > 0 && (
              <Note title={t.conflictTitle(parsed.conflicts.length)}>
                {t.conflictText(quote(parsed.conflicts), parsed.conflicts.length)}
              </Note>
            )}
            {tooMany && (
              <Note tone="danger" title={t.tooManyTitle}>
                {t.tooMany(BULK_LIMIT, parsed.total)}
              </Note>
            )}
            {add.error && (
              <Note tone="danger" title={t.failedTitle}>
                {t.failed(sentence(add.error.message))}
              </Note>
            )}
          </div>
        </>
      )}
    </Dialog>
  );
}

/** The server’s answer: how many words were added and which were skipped, with reasons. */
function BulkResult({
  result,
  blockRef,
}: {
  result: BulkKeywordsResult;
  blockRef: Ref<HTMLDivElement>;
}): JSX.Element {
  const t = useText(bulkAddText);
  const added = result.added.length;
  const hidden = result.skipped.length - SHOWN * 2;

  return (
    <div className="bulk-add__result" tabIndex={-1} ref={blockRef}>
      <Note title={added > 0 ? t.added(added) : t.nothingAdded}>
        {added > 0 ? t.addedText : t.nothingAddedText}
      </Note>

      {result.skipped.length > 0 && (
        <>
          <p className="bulk-add__skipped-title">{t.skipped(result.skipped.length)}</p>
          <ul className="bulk-add__skipped">
            {result.skipped.slice(0, SHOWN * 2).map((item, index) => (
              <li key={`${item.kind}-${item.term}-${index}`}>
                <span className="bulk-add__skipped-term">{t.quoteTerm(short(item.term))}</span>{' '}
                {t.reason[item.reason]}
              </li>
            ))}
            {hidden > 0 && <li>{t.andMoreItem(hidden)}</li>}
          </ul>
        </>
      )}
    </div>
  );
}
