import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useParams, Navigate } from 'react-router-dom';
import { api } from './api';
import { pluralRu } from './i18n/plural';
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
import './components/subscription/subscription-page.css';

const SOURCE_FORMS: [string, string, string] = ['источник', 'источника', 'источников'];
const SET_FORMS: [string, string, string] = [
  'подключённый набор',
  'подключённых набора',
  'подключённых наборов',
];
/** После «у»: «у 1 человека», «у 2 человек». */
const MEMBER_GENITIVE_FORMS: [string, string, string] = ['человека', 'человек', 'человек'];

/** Страница подписки: шапка с паузой, вкладки и содержимое выбранной вкладки. */
export function SubscriptionPage(): JSX.Element {
  const { id, tab } = useParams<{ id: string; tab?: string }>();
  const subscriptionId = Number(id);

  const queryClient = useQueryClient();
  const {
    data: subscriptions,
    isLoading,
    isError,
    isFetching,
    refetch,
  } = useQuery({ queryKey: ['subscriptions'], queryFn: api.subscriptions });
  const subscription = subscriptions?.find((candidate) => candidate.id === subscriptionId);

  // Тот же запрос, что и во вкладке «Источники»: кэш общий, лишних обращений к серверу нет.
  const { data: sources } = useQuery({
    queryKey: ['sources', subscriptionId],
    queryFn: () => api.sources(subscriptionId),
  });
  const { data: sets } = useQuery({
    queryKey: ['attached-sets', subscriptionId],
    queryFn: () => api.setsOfSubscription(subscriptionId),
  });

  const setEnabled = useMutation({
    mutationFn: (enabled: boolean) => api.updateSubscription(subscriptionId, { enabled }),
    onSuccess: () => void queryClient.invalidateQueries({ queryKey: ['subscriptions'] }),
  });

  if (isLoading) {
    return (
      <div className="subscription">
        <div className="subscription__bar">
          <MenuButton />
        </div>
        <SkeletonRows label="Загружаю подписку…" count={4} />
      </div>
    );
  }

  if (isError) {
    return (
      <div className="subscription">
        <div className="subscription__bar">
          <MenuButton />
        </div>
        <ErrorState
          title="Не удалось загрузить подписку."
          onRetry={() => void refetch()}
          retrying={isFetching}
          className="subscription__error"
        >
          Сервер не ответил. Проверьте соединение и повторите попытку.
        </ErrorState>
      </div>
    );
  }

  if (!subscription) return <Navigate to="/" replace />;

  const active = subscription.enabled === 1;
  const own = subscription.is_own === 1;
  const base = `/subscriptions/${subscriptionId}`;

  // Чужая подписка читается и настраивается только в части уведомлений: это единственный
  // сигнал «только чтение» в шапке, плашек на каждой вкладке нет.
  const parts: string[] = [];
  if (!own) parts.push(`Ведёт ${subscription.owner_name ?? 'другой участник'}, только чтение`);
  else if (subscription.member_count > 0)
    parts.push(
      `Доступ у ${subscription.member_count} ${pluralRu(subscription.member_count, MEMBER_GENITIVE_FORMS)}`,
    );
  if (sources) {
    parts.push(
      sources.length === 0
        ? 'Источников пока нет'
        : `${sources.length} ${pluralRu(sources.length, SOURCE_FORMS)}`,
    );
    if (sets && sets.length > 0) parts.push(`${sets.length} ${pluralRu(sets.length, SET_FORMS)}`);
  }

  return (
    <div className="subscription">
      <header className="subscription__head">
        <MenuButton />
        <Avatar name={subscription.name} size="lg" muted={!active} />
        <div className="subscription__who">
          <h1 className="subscription__title">{subscription.name}</h1>
          {parts.length > 0 && <p className="subscription__sub">{parts.join(', ')}</p>}
        </div>
        <Switch
          className="subscription__switch"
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
        className="subscription__tabs"
        label="Разделы подписки"
        items={[
          { to: base, label: 'Совпадения', end: true },
          { to: `${base}/sources`, label: 'Источники' },
          { to: `${base}/keywords`, label: 'Ключевые слова' },
          { to: `${base}/settings`, label: 'Настройки' },
        ]}
      />

      {own && !active && (
        <Note className="subscription__paused">
          Подписка на паузе — источники не опрашиваются. Включить её можно переключателем в шапке
          страницы.
        </Note>
      )}

      {!own && subscription.paused_by_owner === 1 && (
        <Note className="subscription__paused">
          Владелец приостановил подписку, поэтому новых совпадений пока нет. Всё найденное раньше
          осталось в ленте.
        </Note>
      )}

      {!own && !active && (
        <Note className="subscription__paused">
          Подписка заглушена для вас: новое не копится и уведомления не приходят. Включить её можно
          переключателем в шапке страницы.
        </Note>
      )}

      {!tab ? (
        <div className="subscription__body">
          <MatchFeed subscriptionId={subscriptionId} />
        </div>
      ) : (
        <div className="subscription__sheet">
          <div className="subscription__column">
            {tab === 'sources' && (
              <SourcesTab
                subscriptionId={subscriptionId}
                readOnlyFor={own ? undefined : (subscription.owner_name ?? 'владелец')}
              />
            )}
            {tab === 'keywords' && (
              <KeywordsTab
                subscriptionId={subscriptionId}
                readOnlyFor={own ? undefined : (subscription.owner_name ?? 'владелец')}
              />
            )}
            {tab === 'settings' && <SettingsTab subscription={subscription} />}
          </div>
        </div>
      )}
    </div>
  );
}
