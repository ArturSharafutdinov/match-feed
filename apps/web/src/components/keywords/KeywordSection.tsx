import { useState } from 'react';
import { useMutation } from '@tanstack/react-query';
import { api, type Keyword, type KeywordKind } from '../../api';
import { cx } from '../../lib/cx';
import { Button } from '../ui/Button';
import { Chip } from '../ui/Chip';
import { Note } from '../ui/Note';
import { TextField } from '../ui/TextField';
import './keyword-section.css';

export interface KeywordSectionInfo {
  kind: KeywordKind;
  title: string;
  /** Короткое имя вида в единственном числе: подпись кнопки, когда слово добавляют из текста сообщения. */
  action: string;
  hint: string;
}

export const KEYWORD_SECTIONS: KeywordSectionInfo[] = [
  {
    kind: 'require',
    title: 'Обязательные слова',
    action: 'Обязательное',
    hint: 'Должны присутствовать все. Это логика «И»: «apple» + «чип» найдёт только посты, где есть оба.',
  },
  {
    kind: 'include',
    title: 'Любое из слов',
    action: 'Любое',
    hint: 'Достаточно одного попадания. Если список пуст, из источника забирается всё подряд.',
  },
  {
    kind: 'exclude',
    title: 'Стоп-слова',
    action: 'Стоп-слово',
    hint: 'Любое попадание отменяет совпадение. Например «куплю» или «реклама».',
  },
];

/**
 * Вид слова читается формой, а не цветом: обязательное — мятная заливка и «+»,
 * «любое из» — серая заливка без значка, стоп-слово — контур, «−» и зачёркивание.
 */
export const KEYWORD_CHIP: Record<
  KeywordKind,
  { tone: 'soft' | 'neutral' | 'outline'; prefix?: string }
> = {
  require: { tone: 'soft', prefix: '+' },
  include: { tone: 'neutral' },
  exclude: { tone: 'outline', prefix: '−' },
};

interface Props {
  subscriptionId: number;
  /** null — слова для всей подписки, число — только для этого источника. */
  sourceId: number | null;
  section: KeywordSectionInfo;
  keywords: Keyword[];
  onChange: () => void;
  headingLevel?: 3 | 4;
  /** Чужая подписка: слова видны, добавлять и удалять их нельзя. */
  readOnly?: boolean;
}

/** Блок слов одного вида: правило, список чипов и поле добавления. */
export function KeywordSection({
  subscriptionId,
  sourceId,
  section,
  keywords,
  onChange,
  headingLevel = 3,
  readOnly = false,
}: Props): JSX.Element {
  const [term, setTerm] = useState('');
  const [error, setError] = useState<string | null>(null);
  const Heading = headingLevel === 3 ? 'h3' : 'h4';
  const chip = KEYWORD_CHIP[section.kind];

  const add = useMutation({
    mutationFn: (value: string) =>
      api.addKeyword(subscriptionId, { term: value, kind: section.kind, source_id: sourceId }),
    onSuccess: () => {
      setTerm('');
      setError(null);
      onChange();
    },
    onError: (cause: Error) => setError(cause.message),
  });

  const remove = useMutation({
    mutationFn: (id: number) => api.deleteKeyword(id),
    onSuccess: onChange,
  });

  return (
    <div className="keyword-section">
      <Heading className="keyword-section__title">{section.title}</Heading>
      <p className="keyword-section__hint">{section.hint}</p>

      {keywords.length > 0 ? (
        <ul className="keyword-section__list">
          {keywords.map((keyword) => (
            <li key={keyword.id}>
              {readOnly ? (
                <Chip tone={chip.tone} prefix={chip.prefix}>
                  <span className={cx(section.kind === 'exclude' && 'keyword-section__struck')}>
                    {keyword.term}
                  </span>
                </Chip>
              ) : (
                <Chip
                  tone={chip.tone}
                  prefix={chip.prefix}
                  onRemove={() => remove.mutate(keyword.id)}
                  removeLabel={`Удалить слово «${keyword.term}»`}
                >
                  <span className={cx(section.kind === 'exclude' && 'keyword-section__struck')}>
                    {keyword.term}
                  </span>
                </Chip>
              )}
            </li>
          ))}
        </ul>
      ) : (
        <p className="keyword-section__none">Пока пусто.</p>
      )}

      {remove.error && (
        <Note tone="danger" className="keyword-section__error">
          {remove.error.message}
        </Note>
      )}

      {!readOnly && (
        <form
          className="keyword-section__form"
          onSubmit={(event) => {
            event.preventDefault();
            const value = term.trim();
            if (value) add.mutate(value);
          }}
        >
          <TextField
            className="keyword-section__field"
            label={`Новое слово: ${section.title.toLowerCase()}`}
            hideLabel
            placeholder="Добавить слово или фразу"
            value={term}
            error={error}
            onChange={(event) => setTerm(event.target.value)}
          />
          <Button type="submit" disabled={add.isPending || !term.trim()}>
            Добавить
          </Button>
        </form>
      )}
    </div>
  );
}
