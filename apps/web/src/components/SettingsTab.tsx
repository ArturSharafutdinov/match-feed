import { useEffect, useState, type ReactNode } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useNavigate } from 'react-router-dom';
import { api, type DeliveryMode, type Subscription, type SubscriptionPatch } from '../api';
import { plural } from '../format';
import { ConsumersPanel } from './consumers/ConsumersPanel';
import { MembersPanel } from './members/MembersPanel';
import { Button } from './ui/Button';
import { Checkbox } from './ui/Checkbox';
import { ConfirmDialog } from './ui/ConfirmDialog';
import { Note } from './ui/Note';
import { Select } from './ui/Select';
import { Switch } from './ui/Switch';
import { TextField } from './ui/TextField';
import './settings/settings-tab.css';

const DELIVERY_HINT: Record<DeliveryMode, string> = {
  instant: 'Уведомление приходит сразу. Подходит для объявлений, где важна каждая находка.',
  digest: 'Совпадения копятся и приходят одной сводкой. Подходит для новостных каналов.',
  silent:
    'В Telegram ничего не приходит, всё копится в ленте и архиве. Когда вернёте другой режим, накопленное в Telegram не придёт: только новое.',
};

/** Поле, которое сохранилось или не сохранилось: подтверждение показывается рядом с ним. */
type Field = 'enabled' | 'name' | 'delivery' | 'digest' | 'quiet' | 'poll' | 'dedup' | 'retention';

type Status = { field: Field; kind: 'saved' } | { field: Field; kind: 'error'; message: string };

type NumericSetting =
  'poll_interval_sec' | 'digest_interval_min' | 'dedup_window_hours' | 'retention_days';

const SAVED_FOR_MS = 2000;

const MEMBER_FORMS: [string, string, string] = ['человек', 'человека', 'человек'];

export function SettingsTab({ subscription }: { subscription: Subscription }): JSX.Element {
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const [status, setStatus] = useState<Status | null>(null);
  const [confirmOpen, setConfirmOpen] = useState(false);

  const quiet = subscription.quiet_hours
    ? (JSON.parse(subscription.quiet_hours) as { from: number; to: number })
    : null;
  const [quietEnabled, setQuietEnabled] = useState(quiet !== null);
  const [quietFrom, setQuietFrom] = useState(quiet?.from ?? 23);
  const [quietTo, setQuietTo] = useState(quiet?.to ?? 8);

  // «Сохранено» держится две секунды и гаснет само.
  useEffect(() => {
    if (status?.kind !== 'saved') return;
    const timer = window.setTimeout(() => setStatus(null), SAVED_FOR_MS);
    return () => window.clearTimeout(timer);
  }, [status]);

  const save = useMutation({
    mutationFn: ({ patch }: { field: Field; patch: SubscriptionPatch }) =>
      api.updateSubscription(subscription.id, patch),
    onSuccess: (_result, { field }) => {
      setStatus({ field, kind: 'saved' });
      void queryClient.invalidateQueries({ queryKey: ['subscriptions'] });
    },
    onError: (cause: Error, { field }) =>
      setStatus({ field, kind: 'error', message: cause.message }),
  });

  const update = (field: Field, patch: SubscriptionPatch) => save.mutate({ field, patch });

  // Для чужой подписки «удалить» значит «отключиться»: она остаётся у владельца и других участников.
  const remove = useMutation({
    mutationFn: () =>
      own ? api.deleteSubscription(subscription.id) : api.leaveSubscription(subscription.id),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['subscriptions'] });
      void queryClient.invalidateQueries({ queryKey: ['matches'] });
      void queryClient.invalidateQueries({ queryKey: ['stats'] });
      navigate('/');
    },
    onError: () => setConfirmOpen(false),
  });

  const own = subscription.is_own === 1;
  const paused = subscription.enabled === 0;

  /** Подсказка поля; после сохранения в её конце появляется «✓ Сохранено». Строка есть всегда, поэтому вёрстка не прыгает. */
  const hint = (field: Field, text: string): ReactNode => (
    <>
      {text}
      {status?.field === field && status.kind === 'saved' && (
        <span className="settings__saved"> ✓ Сохранено</span>
      )}
    </>
  );
  const failure = (field: Field): string | null =>
    status?.field === field && status.kind === 'error' ? status.message : null;

  /** Число сохраняется, когда поле потеряло фокус и значение действительно изменилось. */
  const saveNumber =
    (field: Field, current: number, key: NumericSetting) =>
    (event: { target: HTMLInputElement }) => {
      const value = Number(event.target.value);
      if (value !== current) update(field, { [key]: value });
    };

  return (
    <div className="settings">
      <p className="sr-only" role="status">
        {status?.kind === 'saved' ? 'Сохранено' : ''}
      </p>

      <section className="settings__section" aria-labelledby="settings-main">
        <h2 className="settings__heading" id="settings-main">
          Основное
        </h2>
        <div className="settings__fields">
          <div className="settings__switch">
            <Switch
              checked={!paused}
              disabled={save.isPending}
              onChange={(next) => update('enabled', { enabled: next })}
              label={
                own
                  ? paused
                    ? 'Подписка на паузе'
                    : 'Подписка активна'
                  : paused
                    ? 'Заглушена для меня'
                    : 'Получаю подписку'
              }
            />
            <p className="settings__hint">
              {own
                ? paused
                  ? 'На паузе: источники не опрашиваются, новые совпадения не появляются. Настройки, слова и уже найденное сохраняются. При включении подписка продолжит с текущего момента — то, что вышло за время паузы, не подтянется.'
                  : 'Выключите переключатель, чтобы приостановить подписку, не удаляя её. Опрос прекратится, а источники, ключевые слова и найденное останутся на месте.'
                : paused
                  ? 'Заглушена: новые совпадения для вас не копятся и уведомления не приходят. При включении придёт только то, что появится дальше. У владельца и других участников всё идёт как прежде.'
                  : 'Выключите переключатель, чтобы временно ничего не получать от этой подписки. Для других она продолжит работать.'}
              {status?.field === 'enabled' && status.kind === 'saved' && (
                <span className="settings__saved"> ✓ Сохранено</span>
              )}
            </p>
            {failure('enabled') && <p className="settings__failure">{failure('enabled')}</p>}
          </div>

          {own && (
            <TextField
              className="settings__field"
              label="Название"
              defaultValue={subscription.name}
              hint={hint('name', 'Название видно в боковой колонке и в ленте.')}
              error={failure('name')}
              onBlur={(event) => {
                const name = event.target.value.trim();
                if (name && name !== subscription.name) update('name', { name });
              }}
            />
          )}
        </div>
      </section>

      <section className="settings__section" aria-labelledby="settings-notify">
        <h2 className="settings__heading" id="settings-notify">
          Уведомления
        </h2>
        {!own && (
          <p className="settings__hint settings__hint--lead">
            Эти настройки только ваши: они не влияют на владельца и других участников. Уведомления
            приходят вам в Telegram.
          </p>
        )}
        <div className="settings__fields">
          <Select
            className="settings__field"
            label="Уведомления"
            value={subscription.delivery_mode}
            hint={hint('delivery', DELIVERY_HINT[subscription.delivery_mode])}
            error={failure('delivery')}
            onChange={(event) =>
              update('delivery', { delivery_mode: event.target.value as DeliveryMode })
            }
          >
            <option value="instant">Сразу</option>
            <option value="digest">Сводкой</option>
            <option value="silent">Тихо</option>
          </Select>

          {subscription.delivery_mode === 'digest' && (
            <TextField
              className="settings__field settings__field--narrow"
              type="number"
              min={1}
              max={1440}
              label="Сводка раз в, минут"
              defaultValue={subscription.digest_interval_min}
              hint={hint('digest', 'Столько минут совпадения копятся до отправки одной сводки.')}
              error={failure('digest')}
              onBlur={saveNumber('digest', subscription.digest_interval_min, 'digest_interval_min')}
            />
          )}

          <div>
            <Checkbox
              label="Тихие часы"
              checked={quietEnabled}
              onChange={(event) => {
                setQuietEnabled(event.target.checked);
                update('quiet', {
                  quiet_hours: event.target.checked ? { from: quietFrom, to: quietTo } : null,
                });
              }}
            />
            {quietEnabled && (
              <div className="settings__hours">
                <HourSelect
                  label="С"
                  value={quietFrom}
                  onChange={(value) => {
                    setQuietFrom(value);
                    update('quiet', { quiet_hours: { from: value, to: quietTo } });
                  }}
                />
                <HourSelect
                  label="До"
                  value={quietTo}
                  onChange={(value) => {
                    setQuietTo(value);
                    update('quiet', { quiet_hours: { from: quietFrom, to: value } });
                  }}
                />
              </div>
            )}
            <p className="settings__hint">
              {hint(
                'quiet',
                'В этом окне уведомления не приходят. Накопленное придёт первой же сводкой после окончания тишины.',
              )}
            </p>
            {failure('quiet') && <p className="settings__failure">{failure('quiet')}</p>}
          </div>
        </div>
      </section>

      {own ? (
        <section className="settings__section" aria-labelledby="settings-storage">
          <h2 className="settings__heading" id="settings-storage">
            Опрос и хранение
          </h2>
          <div className="settings__fields">
            <TextField
              className="settings__field settings__field--narrow"
              type="number"
              min={60}
              max={86400}
              label="Интервал опроса, секунд"
              defaultValue={subscription.poll_interval_sec}
              hint={hint(
                'poll',
                'Минимум 60 секунд. Опрос идёт последовательно, поэтому очень частая проверка десятка источников всё равно упрётся в очередь запросов к Telegram.',
              )}
              error={failure('poll')}
              onBlur={saveNumber('poll', subscription.poll_interval_sec, 'poll_interval_sec')}
            />

            <TextField
              className="settings__field settings__field--narrow"
              type="number"
              min={0}
              max={168}
              label="Схлопывать дубли в пределах, часов"
              defaultValue={subscription.dedup_window_hours}
              hint={hint(
                'dedup',
                'Один и тот же пост из нескольких источников даёт одну запись. 0 — не схлопывать.',
              )}
              error={failure('dedup')}
              onBlur={saveNumber('dedup', subscription.dedup_window_hours, 'dedup_window_hours')}
            />

            <TextField
              className="settings__field settings__field--narrow"
              type="number"
              min={0}
              max={3650}
              label="Хранить прочитанное, дней"
              defaultValue={subscription.retention_days}
              hint={hint('retention', 'Непрочитанное не удаляется никогда. 0 — хранить всё.')}
              error={failure('retention')}
              onBlur={saveNumber('retention', subscription.retention_days, 'retention_days')}
            />
          </div>
        </section>
      ) : (
        <section className="settings__section" aria-labelledby="settings-storage">
          <h2 className="settings__heading" id="settings-storage">
            Опрос и хранение
          </h2>
          <p className="settings__hint settings__hint--lead">
            Общие параметры подписки задаёт владелец, поэтому здесь они только для чтения.
          </p>
          <ul className="settings__facts">
            <li>Источники опрашиваются раз в {formatInterval(subscription.poll_interval_sec)}.</li>
            <li>
              {subscription.dedup_window_hours === 0
                ? 'Одинаковые посты из разных источников не схлопываются.'
                : `Один и тот же пост из нескольких источников в пределах ${subscription.dedup_window_hours} ч даёт одну запись.`}
            </li>
            <li>
              {subscription.retention_days === 0
                ? 'Прочитанное хранится без срока.'
                : `Прочитанное хранится ${subscription.retention_days} ${plural(subscription.retention_days, ['день', 'дня', 'дней'])}, непрочитанное не удаляется.`}
            </li>
          </ul>
        </section>
      )}

      {own && (
        <MembersPanel subscriptionId={subscription.id} subscriptionName={subscription.name} />
      )}

      {own && <ConsumersPanel subscription={subscription} />}

      <section className="settings__section" aria-labelledby="settings-delete">
        <h2 className="settings__heading" id="settings-delete">
          {own ? 'Удаление' : 'Отключение'}
        </h2>
        <p className="settings__hint">
          {own
            ? 'Подписка удалится вместе со своими совпадениями и ключевыми словами. Источники и наборы останутся и пригодятся в других подписках.'
            : 'Подписка пропадёт из вашего списка, а у владельца и других участников останется. Вернуться можно, только если владелец добавит вас снова.'}
          {own && subscription.member_count > 0 && (
            <>
              {' '}
              Сейчас ею пользуются ещё {subscription.member_count}{' '}
              {plural(subscription.member_count, MEMBER_FORMS)}: они тоже её потеряют.
            </>
          )}
        </p>
        {remove.error && (
          <Note tone="danger" className="settings__note">
            {remove.error.message}
          </Note>
        )}
        <Button variant="danger" className="settings__delete" onClick={() => setConfirmOpen(true)}>
          {own ? 'Удалить подписку' : 'Отключиться от подписки'}
        </Button>
      </section>

      <ConfirmDialog
        open={confirmOpen}
        tone="danger"
        title={own ? 'Удалить подписку?' : 'Отключиться от подписки?'}
        confirmLabel={own ? 'Удалить подписку' : 'Отключиться'}
        busy={remove.isPending}
        onConfirm={() => remove.mutate()}
        onCancel={() => setConfirmOpen(false)}
      >
        {own ? (
          <>
            Подписка «{subscription.name}» удалится вместе со всеми совпадениями.
            {subscription.member_count > 0 && (
              <>
                {' '}
                Её потеряют и {subscription.member_count}{' '}
                {plural(subscription.member_count, MEMBER_FORMS)}, у которых она подключена.
              </>
            )}{' '}
            Это нельзя отменить.
          </>
        ) : (
          <>
            Подписка «{subscription.name}» пропадёт из вашего списка вместе с вашими непрочитанными.
            У владельца она останется. Вернуться можно, только если владелец добавит вас снова.
          </>
        )}
      </ConfirmDialog>
    </div>
  );
}

/** 120 секунд — «2 мин», 90 — «90 с»: целые минуты читаются проще. */
function formatInterval(seconds: number): string {
  return seconds % 60 === 0 ? `${seconds / 60} мин` : `${seconds} с`;
}

function HourSelect({
  label,
  value,
  onChange,
}: {
  label: string;
  value: number;
  onChange: (value: number) => void;
}): JSX.Element {
  return (
    <Select
      className="settings__hour"
      label={label}
      value={value}
      onChange={(event) => onChange(Number(event.target.value))}
    >
      {Array.from({ length: 24 }, (_, hour) => (
        <option key={hour} value={hour}>
          {String(hour).padStart(2, '0')}:00
        </option>
      ))}
    </Select>
  );
}
