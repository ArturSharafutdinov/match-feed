import { useState } from 'react';
import { useMutation } from '@tanstack/react-query';
import { api, type Keyword, type KeywordKind } from '../../api';
import { getLocale, useText } from '../../i18n/locale';
import { cx } from '../../lib/cx';
import { Button } from '../ui/Button';
import { Chip } from '../ui/Chip';
import { Note } from '../ui/Note';
import { TextField } from '../ui/TextField';
import './keyword-section.css';

export interface KeywordSectionInfo {
  kind: KeywordKind;
  title: string;
  /** Short singular name of the kind: the button label when a word is added from a message. */
  action: string;
  hint: string;
}

const en = {
  sections: {
    require: {
      title: 'Required words',
      action: 'Required',
      hint: 'All of them must appear. This is AND logic: “apple” + “chip” only finds posts that have both.',
    },
    include: {
      title: 'Any of these words',
      action: 'Any of',
      hint: 'One hit is enough. If the list is empty, everything from the source is taken.',
    },
    exclude: {
      title: 'Stop words',
      action: 'Stop word',
      hint: 'Any hit cancels the match. For example, “wanted” or “sponsored”.',
    },
  },
  removeWord: (term: string) => `Remove the word “${term}”`,
  empty: 'Nothing here yet.',
  newWord: (section: string) => `New word: ${section.toLowerCase()}`,
  placeholder: 'Add a word or phrase',
  add: 'Add',
};

const ru: typeof en = {
  sections: {
    require: {
      title: 'Обязательные слова',
      action: 'Обязательное',
      hint: 'Должны присутствовать все. Это логика «И»: «apple» + «чип» найдёт только посты, где есть оба.',
    },
    include: {
      title: 'Любое из слов',
      action: 'Любое',
      hint: 'Достаточно одного попадания. Если список пуст, из источника забирается всё подряд.',
    },
    exclude: {
      title: 'Стоп-слова',
      action: 'Стоп-слово',
      hint: 'Любое попадание отменяет совпадение. Например «куплю» или «реклама».',
    },
  },
  removeWord: (term) => `Удалить слово «${term}»`,
  empty: 'Пока пусто.',
  newWord: (section) => `Новое слово: ${section.toLowerCase()}`,
  placeholder: 'Добавить слово или фразу',
  add: 'Добавить',
};

const keywordSectionText = { en, ru };

/** The texts are getters, so every read returns the current language. */
function sectionOf(kind: KeywordKind): KeywordSectionInfo {
  const text = () => keywordSectionText[getLocale()].sections[kind];
  return {
    kind,
    get title() {
      return text().title;
    },
    get action() {
      return text().action;
    },
    get hint() {
      return text().hint;
    },
  };
}

export const KEYWORD_SECTIONS: KeywordSectionInfo[] = [
  sectionOf('require'),
  sectionOf('include'),
  sectionOf('exclude'),
];

/**
 * A keyword’s kind reads from its shape, not only its colour: required is a mint fill with “+”,
 * “any of” a grey fill with no sign, a stop word an outline with “−” and strikethrough.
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
  /** null: keywords for the whole subscription; a number: for that source only. */
  sourceId: number | null;
  section: KeywordSectionInfo;
  keywords: Keyword[];
  onChange: () => void;
  headingLevel?: 3 | 4;
  /** Someone else’s subscription: keywords are visible but can’t be added or removed. */
  readOnly?: boolean;
}

/** One kind of keywords: the rule, a list of chips and a field to add one. */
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
  const t = useText(keywordSectionText);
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
                  removeLabel={t.removeWord(keyword.term)}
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
        <p className="keyword-section__none">{t.empty}</p>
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
            label={t.newWord(section.title)}
            hideLabel
            placeholder={t.placeholder}
            value={term}
            error={error}
            onChange={(event) => setTerm(event.target.value)}
          />
          <Button type="submit" disabled={add.isPending || !term.trim()}>
            {t.add}
          </Button>
        </form>
      )}
    </div>
  );
}
