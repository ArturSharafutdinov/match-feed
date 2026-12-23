import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useParams, Navigate } from 'react-router-dom';
import { api } from './api';
import { plural } from './format';
import { KeywordsTab } from './components/KeywordsTab';
import { MatchFeed } from './components/MatchFeed';
import { SettingsTab } from './components/SettingsTab';
import { SourcesTab } from './components/SourcesTab';
import { MenuButton } from './components/shell/MenuButton';
import { Avatar } from './components/ui/Avatar';
import { ErrorState } from './components/ui/ErrorState';
import { Note } from './components/ui/Note';
import { SkeletonRows } from './components/ui/Skeleton';
import { Switch } from './components/ui/Switch';
import { Tabs } from './components/ui/Tabs';
import './components/group/group-page.css';

const SOURCE_FORMS: [string, string, string] = ['источник', 'источника', 'источников'];
const SET_FORMS: [string, string, string] = [
  'подключённый набор',
  'подключённых набора',
  'подключённых наборов',
];
/** После «у»: «у 1 человека», «у 2 человек». */
const MEMBER_GENITIVE_FORMS: [string, string, string] = ['человека', 'человек', 'человек'];

/** Страница подписки: шапка с паузой, вкладки и содержимое выбранной вкладки. */
export function GroupPage(): JSX.Element {
  const { id, tab } = useParams<{ id: string; tab?: string }>();
  const groupId = Number(id);

  const queryClient = useQueryClient();
  const {
    data: groups,
    isLoading,
    isError,
    isFetching,
    refetch,
  } = useQuery({ queryKey: ['groups'], queryFn: api.groups });
  const group = groups?.find((candidate) => candidate.id === groupId);

  // Тот же запрос, что и во вкладке «Источники»: кэш общий, лишних обращений к серверу нет.
  const { data: sources } = useQuery({
    queryKey: ['sources', groupId],
    queryFn: () => api.sources(groupId),
  });
  const { data: sets } = useQuery({
    queryKey: ['attached-sets', groupId],
    queryFn: () => api.setsOfSubscription(groupId),
  });

  const setEnabled = useMutation({
    mutationFn: (enabled: boolean) => api.updateGroup(groupId, { enabled }),
    onSuccess: () => void queryClient.invalidateQueries({ queryKey: ['groups'] }),
  });

  if (isLoading) {
    return (
      <div className="group">
        <div className="group__bar">
          <MenuButton />
        </div>
        <SkeletonRows label="Загружаю подписку…" count={4} />
      </div>
    );
  }

  if (isError) {
    return (
      <div className="group">
        <div className="group__bar">
          <MenuButton />
        </div>
        <ErrorState
          title="Не удалось загрузить подписку."
          onRetry={() => void refetch()}
          retrying={isFetching}
          className="group__error"
        >
          Сервер не ответил. Проверьте соединение и повторите попытку.
        </ErrorState>
      </div>
    );
  }

  if (!group) return <Navigate to="/" replace />;

  const active = group.enabled === 1;
  const own = group.is_own === 1;
  const base = `/groups/${groupId}`;

  // Чужая подписка читается и настраивается только в части уведомлений: это единственный
  // сигнал «только чтение» в шапке, плашек на каждой вкладке нет.
  const parts: string[] = [];
  if (!own) parts.push(`Ведёт ${group.owner_name ?? 'другой участник'}, только чтение`);
  else if (group.member_count > 0)
    parts.push(
      `Доступ у ${group.member_count} ${plural(group.member_count, MEMBER_GENITIVE_FORMS)}`,
    );
  if (sources) {
    parts.push(
      sources.length === 0
        ? 'Источников пока нет'
        : `${sources.length} ${plural(sources.length, SOURCE_FORMS)}`,
    );
    if (sets && sets.length > 0) parts.push(`${sets.length} ${plural(sets.length, SET_FORMS)}`);
  }

  return (
    <div className="group">
      <header className="group__head">
        <MenuButton />
        <Avatar name={group.name} size="lg" muted={!active} />
        <div className="group__who">
          <h1 className="group__title">{group.name}</h1>
          {parts.length > 0 && <p className="group__sub">{parts.join(', ')}</p>}
        </div>
        <Switch
          className="group__switch"
          checked={active}
          busy={setEnabled.isPending}
          disabled={setEnabled.isPending}
          onChange={(next) => setEnabled.mutate(next)}
          label={
            own
              ? active
                ? 'Подписка активна'
                : 'Подписка на паузе'
              : active
                ? 'Получаю подписку'
                : 'Заглушена для меня'
          }
        />
      </header>

      <Tabs
        className="group__tabs"
        label="Разделы подписки"
        items={[
          { to: base, label: 'Совпадения', end: true },
          { to: `${base}/sources`, label: 'Источники' },
          { to: `${base}/keywords`, label: 'Ключевые слова' },
          { to: `${base}/settings`, label: 'Настройки' },
        ]}
      />

      {own && !active && (
        <Note className="group__paused">
          Подписка на паузе — источники не опрашиваются. Включить её можно переключателем в шапке
          страницы.
        </Note>
      )}

      {!own && group.paused_by_owner === 1 && (
        <Note className="group__paused">
          Владелец приостановил подписку, поэтому новых совпадений пока нет. Всё найденное раньше
          осталось в ленте.
        </Note>
      )}

      {!own && !active && (
        <Note className="group__paused">
          Подписка заглушена для вас: новое не копится и уведомления не приходят. Включить её можно
          переключателем в шапке страницы.
        </Note>
      )}

      {!tab ? (
        <div className="group__body">
          <MatchFeed groupId={groupId} />
        </div>
      ) : (
        <div className="group__sheet">
          <div className="group__column">
            {tab === 'sources' && (
              <SourcesTab
                groupId={groupId}
                readOnlyFor={own ? undefined : (group.owner_name ?? 'владелец')}
              />
            )}
            {tab === 'keywords' && (
              <KeywordsTab
                groupId={groupId}
                readOnlyFor={own ? undefined : (group.owner_name ?? 'владелец')}
              />
            )}
            {tab === 'settings' && <SettingsTab group={group} />}
          </div>
        </div>
      )}
    </div>
  );
}
