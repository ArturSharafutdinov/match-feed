import { useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useNavigate } from 'react-router-dom';
import { api, type DeliveryMode, type Subscription, type SubscriptionPatch } from '../api';
import { Toggle } from './Toggle';

const DELIVERY_HINT: Record<DeliveryMode, string> = {
  instant: 'Уведомление приходит сразу. Подходит для объявлений, где важна каждая находка.',
  digest: 'Совпадения копятся и приходят одной сводкой. Подходит для новостных каналов.',
  silent: 'Уведомлений нет, всё просто копится в ленте и архиве.',
};

export function SettingsTab({ group }: { group: Subscription }): JSX.Element {
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const [saved, setSaved] = useState(false);

  const quiet = group.quiet_hours ? (JSON.parse(group.quiet_hours) as { from: number; to: number }) : null;
  const [quietEnabled, setQuietEnabled] = useState(quiet !== null);
  const [quietFrom, setQuietFrom] = useState(quiet?.from ?? 23);
  const [quietTo, setQuietTo] = useState(quiet?.to ?? 8);

  const save = useMutation({
    mutationFn: (patch: SubscriptionPatch) => api.updateGroup(group.id, patch),
    onSuccess: () => {
      setSaved(true);
      setTimeout(() => setSaved(false), 1500);
      void queryClient.invalidateQueries({ queryKey: ['groups'] });
    },
  });

  const update = (patch: SubscriptionPatch) => save.mutate(patch);

  const paused = group.enabled === 0;

  return (
    <>
      <div className="field">
        <span className="row" style={{ gap: 8 }}>
          <Toggle
            checked={!paused}
            onChange={(next) => update({ enabled: next })}
            label={paused ? 'Возобновить подписку' : 'Приостановить подписку'}
          />
          <span>Подписка активна</span>
        </span>
        <p className="hint">
          {paused
            ? 'На паузе: источники не опрашиваются, новые совпадения не появляются. Настройки, слова и уже найденное сохраняются. При включении подписка продолжит с текущего момента — то, что вышло за время паузы, не подтянется.'
            : 'Снимите галочку, чтобы приостановить подписку, не удаляя её. Опрос прекратится, а источники, ключевые слова и найденное останутся на месте.'}
        </p>
      </div>

      <div className="field">
        <label>Название</label>
        <input
          defaultValue={group.name}
          onBlur={(event) => {
            const name = event.target.value.trim();
            if (name && name !== group.name) update({ name });
          }}
        />
      </div>

      <div className="field">
        <label>Интервал опроса, секунд</label>
        <input
          type="number"
          min={60}
          max={86400}
          defaultValue={group.poll_interval_sec}
          onBlur={(event) => update({ poll_interval_sec: Number(event.target.value) })}
        />
        <p className="hint">
          Минимум 60 секунд. Опрос идёт последовательно, поэтому очень частая проверка десятка
          источников всё равно упрётся в очередь запросов к Telegram.
        </p>
      </div>

      <div className="field">
        <label>Уведомления</label>
        <select
          value={group.delivery_mode}
          onChange={(event) => update({ delivery_mode: event.target.value as DeliveryMode })}
        >
          <option value="instant">Сразу</option>
          <option value="digest">Сводкой</option>
          <option value="silent">Тихо</option>
        </select>
        <p className="hint">{DELIVERY_HINT[group.delivery_mode]}</p>
      </div>

      {group.delivery_mode === 'digest' && (
        <div className="field">
          <label>Сводка раз в, минут</label>
          <input
            type="number"
            min={1}
            max={1440}
            defaultValue={group.digest_interval_min}
            onBlur={(event) => update({ digest_interval_min: Number(event.target.value) })}
          />
        </div>
      )}

      <div className="field">
        <label className="row" style={{ gap: 6 }}>
          <input
            type="checkbox"
            checked={quietEnabled}
            onChange={(event) => {
              setQuietEnabled(event.target.checked);
              update({ quiet_hours: event.target.checked ? { from: quietFrom, to: quietTo } : null });
            }}
          />
          Тихие часы
        </label>
        {quietEnabled && (
          <div className="row">
            <HourSelect value={quietFrom} onChange={(value) => {
              setQuietFrom(value);
              update({ quiet_hours: { from: value, to: quietTo } });
            }} />
            <span>—</span>
            <HourSelect value={quietTo} onChange={(value) => {
              setQuietTo(value);
              update({ quiet_hours: { from: quietFrom, to: value } });
            }} />
          </div>
        )}
        <p className="hint">
          В этом окне уведомления не приходят. Накопленное придёт первой же сводкой после
          окончания тишины.
        </p>
      </div>

      <div className="field">
        <label>Схлопывать дубли в пределах, часов</label>
        <input
          type="number"
          min={0}
          max={168}
          defaultValue={group.dedup_window_hours}
          onBlur={(event) => update({ dedup_window_hours: Number(event.target.value) })}
        />
        <p className="hint">
          Один и тот же пост из нескольких источников даёт одну карточку. 0 — не схлопывать.
        </p>
      </div>

      <div className="field">
        <label>Хранить прочитанное, дней</label>
        <input
          type="number"
          min={0}
          max={3650}
          defaultValue={group.retention_days}
          onBlur={(event) => update({ retention_days: Number(event.target.value) })}
        />
        <p className="hint">Непрочитанное не удаляется никогда. 0 — хранить всё.</p>
      </div>

      {saved && <p className="hint">Сохранено</p>}

      <hr style={{ margin: '24px 0', border: 'none', borderTop: '1px solid var(--border)' }} />

      <button
        className="ghost"
        onClick={() => {
          if (!confirm(`Удалить подписку «${group.name}» вместе со всеми совпадениями?`)) return;
          void api.deleteGroup(group.id).then(() => {
            void queryClient.invalidateQueries({ queryKey: ['groups'] });
            navigate('/');
          });
        }}
      >
        Удалить подписку
      </button>
    </>
  );
}

function HourSelect({ value, onChange }: { value: number; onChange: (value: number) => void }): JSX.Element {
  return (
    <select value={value} onChange={(event) => onChange(Number(event.target.value))}>
      {Array.from({ length: 24 }, (_, hour) => (
        <option key={hour} value={hour}>
          {String(hour).padStart(2, '0')}:00
        </option>
      ))}
    </select>
  );
}
