import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api, type Keyword, type KeywordKind } from '../api';

const SECTIONS: { kind: KeywordKind; title: string; hint: string }[] = [
  {
    kind: 'require',
    title: 'Обязательные слова',
    hint: 'Должны присутствовать все. Это логика «И»: «apple» + «чип» найдёт только посты, где есть оба.',
  },
  {
    kind: 'include',
    title: 'Любое из слов',
    hint: 'Достаточно одного попадания. Если список пуст, из источника забирается всё подряд.',
  },
  {
    kind: 'exclude',
    title: 'Стоп-слова',
    hint: 'Любое попадание отменяет совпадение. Например «куплю» или «реклама».',
  },
];

export function KeywordsTab({ groupId }: { groupId: number }): JSX.Element {
  const queryClient = useQueryClient();

  const { data: keywords } = useQuery({
    queryKey: ['keywords', groupId],
    queryFn: () => api.keywords(groupId),
  });
  const { data: sources } = useQuery({
    queryKey: ['sources', groupId],
    queryFn: () => api.sources(groupId),
  });

  const refresh = () => queryClient.invalidateQueries({ queryKey: ['keywords', groupId] });
  const all = keywords ?? [];

  return (
    <>
      <div className="group-block">
        <h3 style={{ marginTop: 0 }}>Общие для всей группы поиска</h3>
        {SECTIONS.map((section) => (
          <KeywordSection
            key={section.kind}
            groupId={groupId}
            sourceId={null}
            section={section}
            keywords={all.filter((k) => k.source_id === null && k.kind === section.kind)}
            onChange={refresh}
          />
        ))}
      </div>

      {(sources ?? []).map((source) => (
        <details key={source.binding_id} className="group-block">
          <summary style={{ cursor: 'pointer', marginBottom: 8 }}>
            Только для «{source.title ?? source.input}»
            {source.use_own_keywords_only === 1 && ' — общие слова отключены'}
          </summary>
          {SECTIONS.map((section) => (
            <KeywordSection
              key={section.kind}
              groupId={groupId}
              sourceId={source.source_id}
              section={section}
              keywords={all.filter((k) => k.source_id === source.source_id && k.kind === section.kind)}
              onChange={refresh}
            />
          ))}
        </details>
      ))}
    </>
  );
}

interface SectionProps {
  groupId: number;
  sourceId: number | null;
  section: (typeof SECTIONS)[number];
  keywords: Keyword[];
  onChange: () => void;
}

function KeywordSection({ groupId, sourceId, section, keywords, onChange }: SectionProps): JSX.Element {
  const [term, setTerm] = useState('');
  const [error, setError] = useState<string | null>(null);

  const add = useMutation({
    mutationFn: (value: string) =>
      api.addKeyword(groupId, { term: value, kind: section.kind, source_id: sourceId }),
    onSuccess: () => {
      setTerm('');
      setError(null);
      onChange();
    },
    onError: (cause: Error) => setError(cause.message),
  });

  return (
    <div className="group-block">
      <h4>{section.title}</h4>
      <p className="hint" style={{ margin: 0 }}>
        {section.hint}
      </p>

      <div className="chips">
        {keywords.map((keyword) => (
          <span className="chip" key={keyword.id}>
            {keyword.term}
            <button
              title="Удалить"
              onClick={() => void api.deleteKeyword(keyword.id).then(onChange)}
            >
              ×
            </button>
          </span>
        ))}
        {keywords.length === 0 && <span className="hint">пусто</span>}
      </div>

      <form
        className="row"
        onSubmit={(event) => {
          event.preventDefault();
          if (term.trim()) add.mutate(term.trim());
        }}
      >
        <input
          placeholder="Добавить слово или фразу"
          value={term}
          onChange={(event) => setTerm(event.target.value)}
        />
        <button type="submit" disabled={add.isPending}>
          Добавить
        </button>
      </form>
      {error && <p className="error">{error}</p>}
    </div>
  );
}
