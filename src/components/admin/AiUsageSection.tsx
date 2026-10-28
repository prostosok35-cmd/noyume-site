import { useCallback, useEffect, useMemo, useState } from 'react';
import { Activity, RefreshCw, Cpu, MonitorSmartphone, Network, CalendarDays } from 'lucide-react';
import { adminApi, type AiUsageSnapshot } from '@/utils/admin';
import { LoadingSpinner, ErrorDisplay, EmptyState } from '@/components/admin/RecordModal';

/**
 * Расход AI — единственное место, где видно, куда уходят деньги владельца.
 *
 * Источник: таблица ai_usage, которую edge-функция ai-proxy увеличивает
 * ПЕРЕД каждым платным вызовом (и откатывает, если квота не пустила). То есть
 * числа здесь — это реально принятые прокси запросы, а не оценки. Сутки
 * считаются по UTC (там же, где `day` в базе), поэтому у дня есть подпись.
 */

const KIND_LABEL: Record<string, string> = {
  chat: 'текст',
  image: 'картинки',
  'image-edit': 'правка',
  video: 'видео',
  tts: 'озвучка',
  music: 'музыка',
  sfx: 'звуки',
};

function todayUtc(): string {
  return new Date().toISOString().slice(0, 10);
}

function fmtDay(iso: string): string {
  const [, m, d] = iso.split('-');
  return d && m ? `${d}.${m}` : iso;
}

const MONTHS = ['янв', 'фев', 'мар', 'апр', 'мая', 'июн', 'июл', 'авг', 'сен', 'окт', 'ноя', 'дек'];

function fmtDayLong(iso: string): string {
  const [y, m, d] = iso.split('-');
  if (!y || !m || !d) return iso;
  return `${Number(d)} ${MONTHS[Number(m) - 1] ?? m} ${y}`;
}

/** Ключ устройства — случайная строка; целиком нужен только для сверки, в UI хватает хвоста. */
function shortKey(key: string): string {
  if (key.length <= 12) return key || '—';
  return `${key.slice(0, 4)}…${key.slice(-4)}`;
}

export default function AiUsageSection() {
  const [day, setDay] = useState<string>(todayUtc());
  const [snapshot, setSnapshot] = useState<AiUsageSnapshot | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const load = useCallback(async (target: string) => {
    setLoading(true);
    setError('');
    try {
      const data = await adminApi.aiUsage(target);
      setSnapshot(data);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Не удалось загрузить расход AI');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load(day);
  }, [day, load]);

  const weekMax = useMemo(
    () => Math.max(1, ...(snapshot?.week ?? []).map((w) => w.requests)),
    [snapshot],
  );
  const share = (n: number) =>
    snapshot && snapshot.totals.requests > 0 ? Math.round((n / snapshot.totals.requests) * 100) : 0;

  const kpis = [
    { label: 'Вызовов', value: snapshot?.totals.requests ?? 0, icon: Activity },
    { label: 'Устройств', value: snapshot?.totals.devices ?? 0, icon: MonitorSmartphone },
    { label: 'Моделей', value: snapshot?.totals.models ?? 0, icon: Cpu },
    { label: 'Сетей (IP)', value: snapshot?.totals.networks ?? 0, icon: Network },
  ];

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="font-display text-lg font-bold text-white mb-1 flex items-center gap-2">
            <Activity size={18} className="text-yume-300" />
            Расход AI
          </h2>
          <p className="text-sm text-graphite-400 max-w-2xl">
            Принятые прокси платные вызовы: по моделям, устройствам и видам генерации. Сутки считаются
            по UTC — как в таблице <code className="text-graphite-300">ai_usage</code>.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <label className="flex items-center gap-2 text-xs text-graphite-400">
            <CalendarDays size={14} />
            <input
              type="date"
              value={day}
              max={todayUtc()}
              onChange={(e) => setDay(e.target.value || todayUtc())}
              className="rounded-xl border border-white/10 bg-graphite-950/60 px-3 py-2 text-sm text-white focus:outline-none focus:border-yume-500/60"
            />
          </label>
          <button
            onClick={() => load(day)}
            disabled={loading}
            className="flex items-center gap-2 px-3 py-2 rounded-xl border border-white/10 text-sm text-graphite-300 hover:text-white hover:border-white/20 transition-all disabled:opacity-50"
          >
            <RefreshCw size={14} className={loading ? 'animate-spin' : ''} />
            Обновить
          </button>
        </div>
      </div>

      {error && <ErrorDisplay message={error} />}

      {loading && !snapshot ? (
        <LoadingSpinner />
      ) : !snapshot ? (
        <EmptyState message="Данных нет." />
      ) : (
        <>
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-2">
            {kpis.map((k) => {
              const Icon = k.icon;
              return (
                <div key={k.label} className="rounded-xl bg-graphite-950/40 border border-white/5 p-4">
                  <div className="flex items-center gap-2 text-graphite-500 text-[11px] uppercase tracking-wider font-bold">
                    <Icon size={13} /> {k.label}
                  </div>
                  <div className="mt-1 font-display text-2xl font-bold text-white">
                    {k.value.toLocaleString('ru-RU')}
                  </div>
                </div>
              );
            })}
          </div>

          <div className="rounded-xl bg-graphite-950/40 border border-white/5 p-4">
            <div className="flex items-baseline justify-between mb-3">
              <h3 className="text-sm font-semibold text-white">Последние 7 дней</h3>
              <span className="text-xs text-graphite-500">
                {fmtDayLong(snapshot.week[0]?.day ?? snapshot.day)} — {fmtDayLong(snapshot.day)}
              </span>
            </div>
            <div className="flex items-end gap-2 h-24">
              {snapshot.week.map((w) => (
                <div key={w.day} className="flex-1 flex flex-col items-center gap-1 min-w-0">
                  <span className="text-[10px] text-graphite-400 tabular-nums">{w.requests}</span>
                  <div
                    title={`${fmtDayLong(w.day)}: ${w.requests} вызовов`}
                    className={`w-full rounded-t-md ${
                      w.day === snapshot.day ? 'bg-yume-400/80' : 'bg-yume-500/30'
                    }`}
                    style={{ height: `${Math.max(2, Math.round((w.requests / weekMax) * 64))}px` }}
                  />
                  <span
                    className={`text-[10px] tabular-nums ${
                      w.day === snapshot.day ? 'text-yume-200' : 'text-graphite-500'
                    }`}
                  >
                    {fmtDay(w.day)}
                  </span>
                </div>
              ))}
            </div>
          </div>

          {snapshot.totals.requests === 0 ? (
            <EmptyState message={`За ${fmtDayLong(snapshot.day)} платных вызовов не было.`} />
          ) : (
            <>
              <div className="rounded-xl bg-graphite-950/40 border border-white/5 p-4">
                <h3 className="text-sm font-semibold text-white mb-3">По моделям</h3>
                <div className="space-y-2">
                  {snapshot.byModel.map((m) => (
                    <div key={`${m.kind}-${m.model}`} className="flex items-center gap-3">
                      <div className="w-40 sm:w-56 min-w-0">
                        <div className="text-sm text-white truncate" title={m.model || 'без модели'}>
                          {m.model || '— без модели —'}
                        </div>
                        <div className="text-[11px] text-graphite-500">
                          {KIND_LABEL[m.kind] ?? m.kind}
                          {typeof m.devices === 'number' ? ` · ${m.devices} строк` : ''}
                        </div>
                      </div>
                      <div className="flex-1 h-2 rounded-full bg-white/5 overflow-hidden">
                        <div
                          className="h-full rounded-full bg-yume-500/70"
                          style={{ width: `${Math.max(2, share(m.requests))}%` }}
                        />
                      </div>
                      <div className="w-20 text-right text-sm text-white tabular-nums">
                        {m.requests.toLocaleString('ru-RU')}
                      </div>
                      <div className="w-10 text-right text-[11px] text-graphite-500 tabular-nums">
                        {share(m.requests)}%
                      </div>
                    </div>
                  ))}
                </div>
              </div>

              <div className="rounded-xl bg-graphite-950/40 border border-white/5 p-4">
                <h3 className="text-sm font-semibold text-white mb-1">По устройствам</h3>
                <p className="text-[11px] text-graphite-500 mb-3">
                  Устройство = паспорт x-device-key в браузере. Квота в сутки считается по нему, а не по этой
                  таблице напрямую, поэтому суммы по устройствам всегда сходятся с итогом.
                </p>
                <div className="overflow-x-auto">
                  <table className="w-full text-sm">
                    <thead>
                      <tr className="text-left text-[11px] uppercase tracking-wider text-graphite-500">
                        <th className="pb-2 font-bold">Устройство</th>
                        <th className="pb-2 font-bold">IP</th>
                        <th className="pb-2 font-bold">Вызовы</th>
                        <th className="pb-2 font-bold">По видам</th>
                      </tr>
                    </thead>
                    <tbody>
                      {snapshot.byDevice.map((d) => (
                        <tr key={d.device_key} className="border-t border-white/5">
                          <td className="py-2 pr-3 text-graphite-200 font-mono text-xs" title={d.device_key}>
                            {shortKey(d.device_key)}
                          </td>
                          <td className="py-2 pr-3 text-graphite-400 font-mono text-xs">{d.ip}</td>
                          <td className="py-2 pr-3 text-white tabular-nums">
                            {d.requests.toLocaleString('ru-RU')}
                          </td>
                          <td className="py-2 text-graphite-400 text-xs">
                            {Object.entries(d.kinds)
                              .sort((a, b) => b[1] - a[1])
                              .map(([kind, n]) => `${KIND_LABEL[kind] ?? kind} ${n}`)
                              .join(' · ')}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            </>
          )}
        </>
      )}
    </div>
  );
}
