import { useEffect, useState } from 'react';
import { Sparkles, Wand2, AlertCircle, CheckCheck } from 'lucide-react';
import { adminApi, getAdminPassword, type WorldRow } from '@/utils/admin';
import { chatCompletion, fetchAllowedModels } from '@/services/aiChat';

/**
 * AI-ассистент наполнения (диктовка планом):
 * «Хосими Мияби, ZZZ, 3 арта на превью, остальные в паки» →
 * LLM возвращает строгий JSON-план каталога → «Применить» создаёт
 * мир/персонажей/паки через admin-api. Картинки заливаются вручную
 * в ImagesSection (URL ссылками или paste), название и фасовка — уже готовы.
 */

interface PlanCharacter {
  name: string;
  slug: string;
  world: string; // slug мира, существующего или нового
  packets: {
    name: string;
    price: number;
    currency: string;
    delivery_quality: 'stock' | '4k';
    preview_count?: number;
    note?: string;
  }[];
}

interface CatalogPlan {
  worlds: { slug: string; name: string }[];
  characters: PlanCharacter[];
}

function extractJson(text: string): CatalogPlan | null {
  const start = text.indexOf('{');
  const end = text.lastIndexOf('}');
  if (start === -1 || end === -1 || end <= start) return null;
  try {
    const plan = JSON.parse(text.slice(start, end + 1)) as CatalogPlan;
    if (!Array.isArray(plan.worlds) || !Array.isArray(plan.characters)) return null;
    return plan;
  } catch {
    return null;
  }
}

interface AiAssistantSectionProps {
  worlds: WorldRow[];
  onApplied: () => void;
}

export default function AiAssistantSection({ worlds, onApplied }: AiAssistantSectionProps) {
  const [dictation, setDictation] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [plan, setPlan] = useState<CatalogPlan | null>(null);
  const [rawReply, setRawReply] = useState('');
  const [appliedInfo, setAppliedInfo] = useState('');
  const [planModel, setPlanModel] = useState('');

  const knownWorlds = new Set(worlds.map((w) => w.slug));

  // Модель для плана — первая из серверного белого списка (Admin → AI Provider).
  useEffect(() => {
    let alive = true;
    fetchAllowedModels()
      .then((list) => {
        if (!alive) return;
        // AllowedModel — объекты: сравниваем и берём по .id.
        setPlanModel((cur) =>
          cur && list.some((m) => m.id === cur) ? cur : (list.find((m) => !m.adult) ?? list[0])?.id ?? '',
        );
      })
      .catch(() => {/* белый список подтянется позже — проверка в generate */});
    return () => {
      alive = false;
    };
  }, []);

  const generate = async () => {
    setError('');
    setPlan(null);
    setRawReply('');
    if (!planModel) {
      setError('Список моделей пуст — задай белый список в Admin → AI Provider (и ключ через supabase secrets set).');
      return;
    }
    setBusy(true);
    try {
      const reply = await chatCompletion([{ role: 'user', content: dictation }], {
        modelId: planModel,
        systemId: 'catalog-planner',
        temperature: 0.2,
        maxTokens: 1200,
        // Админский вызов: ai-proxy не списывает за него кошелёк устройства.
        adminPassword: getAdminPassword() ?? undefined,
      });
      setRawReply(reply);
      const parsed = extractJson(reply);
      if (!parsed) {
        setError('Модель вернула не JSON-план. Попробуй переформулировать диктовку или другую модель.');
        return;
      }
      setPlan(parsed);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Запрос не удался');
    } finally {
      setBusy(false);
    }
  };

  const apply = async () => {
    if (!plan) return;
    setError('');
    setAppliedInfo('');
    setBusy(true);
    try {
      const worldSlugToId = new Map<string, string>(worlds.map((w) => [w.slug, w.id]));
      const created: string[] = [];

      // Новые миры
      for (const w of plan.worlds) {
        if (knownWorlds.has(w.slug)) continue;
        const row = (await adminApi.create('worlds', {
          slug: w.slug,
          name: w.name,
          sort_order: worlds.length + 1,
          is_active: true,
        })) as { id?: string };
        if (row?.id) worldSlugToId.set(w.slug, row.id);
        created.push(`мир ${w.name}`);
      }

      // Персонажи + паки
      for (const ch of plan.characters) {
        const worldId = worldSlugToId.get(ch.world);
        if (!worldId) {
          throw new Error(`Не найден мир «${ch.world}» для персонажа ${ch.name}`);
        }
        const charRow = (await adminApi.create('characters', {
          world_id: worldId,
          slug: ch.slug,
          name: ch.name,
          sort_order: 0,
          is_active: true,
        })) as { id?: string };
        if (!charRow?.id) throw new Error(`Не удалось создать персонажа ${ch.name}`);
        created.push(`персонаж ${ch.name}`);

        for (let i = 0; i < ch.packets.length; i++) {
          const p = ch.packets[i];
          await adminApi.create('products', {
            character_id: charRow.id,
            name: p.name,
            description: p.note ?? null,
            cover_url: null,
            price: p.price,
            currency: p.currency || 'RUB',
            delivery_quality: p.delivery_quality,
            is_collection: false,
            is_active: true,
            sort_order: i + 1,
          });
          created.push(`пак ${p.name}`);
        }
      }

      setAppliedInfo(`Создано: ${created.join(', ')}`);
      setPlan(null);
      setDictation('');
      onApplied();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Применение плана не удалось');
    } finally {
      setBusy(false);
    }
  };

  const inputCls =
    'w-full rounded-xl border border-white/10 bg-graphite-950/60 px-3 py-2.5 text-sm text-white placeholder:text-graphite-500 focus:outline-none focus:border-yume-500/60';

  return (
    <div className="space-y-4">
      <div>
        <h2 className="font-display text-lg font-bold text-white mb-1">AI Assistant</h2>
        <p className="text-sm text-graphite-400">
          Опиши контент словами — ассистент соберёт план каталога. Твои фразы по шаблону:
          «Хосими Мияби, ZZZ, 3 арта на превью, остальные в пак на продажу».
        </p>
      </div>

      {error && (
        <div className="flex items-start gap-2 rounded-xl border border-red-500/30 bg-red-500/10 p-3 text-sm text-red-300">
          <AlertCircle size={16} className="mt-0.5 shrink-0" />
          <span className="whitespace-pre-wrap">{error}</span>
        </div>
      )}

      <textarea
        value={dictation}
        onChange={(e) => setDictation(e.target.value)}
        rows={4}
        placeholder="Хосими Мияби, ZZZ. 3 арта на превью, остальное — пак 4K за 49 RUB. И ещё Мива, HSR, пак Stock за 59 RUB."
        className={`${inputCls} resize-none`}
      />

      <div className="flex items-center gap-3">
        <button
          onClick={generate}
          disabled={busy || dictation.trim().length < 10}
          className="btn-primary text-sm disabled:opacity-50 disabled:cursor-not-allowed"
        >
          <Wand2 size={16} />
          {busy ? 'Думаю…' : 'Собрать план'}
        </button>
        {plan && (
          <button
            onClick={apply}
            disabled={busy}
            className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl text-sm font-semibold bg-green-600 text-white hover:bg-green-500 disabled:opacity-50"
          >
            <CheckCheck size={16} />
            Применить план
          </button>
        )}
      </div>

      {appliedInfo && (
        <div className="rounded-xl border border-green-400/30 bg-green-400/10 p-3 text-sm text-green-300">
          {appliedInfo}
        </div>
      )}

      {plan && (
        <div className="rounded-xl border border-yume-500/30 bg-yume-500/5 p-4 space-y-3">
          <div className="flex items-center gap-2 text-yume-200 font-semibold">
            <Sparkles size={15} />
            План каталога
          </div>
          <div className="flex flex-wrap gap-1.5">
            {plan.worlds.map((w) => (
              <span key={w.slug} className={`badge ${knownWorlds.has(w.slug) ? 'bg-graphite-700 text-graphite-300' : 'bg-emerald-500/15 text-emerald-300'}`}>
                {knownWorlds.has(w.slug) ? 'мир: ' : 'новый мир: '}
                {w.name} ({w.slug})
              </span>
            ))}
          </div>
          {plan.characters.map((ch) => (
            <div key={ch.slug} className="rounded-lg bg-graphite-900/60 border border-white/5 p-3">
              <div className="font-medium text-white">
                {ch.name} <span className="text-xs text-graphite-500">({ch.slug} · {ch.world})</span>
              </div>
              <ul className="mt-1.5 space-y-0.5 text-sm text-graphite-300">
                {ch.packets.map((p, i) => (
                  <li key={i}>
                    · {p.name} — {p.price} {p.currency}, {p.delivery_quality.toUpperCase()}
                    {p.preview_count ? `, превью: ${p.preview_count}` : ''}
                  </li>
                ))}
              </ul>
            </div>
          ))}
          <p className="text-[11px] text-graphite-500">
            Картинки зальёшь потом: персонаж → Images → URL артов; привязка превью — Products.
          </p>
        </div>
      )}

      {rawReply && !plan && (
        <details className="text-xs text-graphite-500">
          <summary className="cursor-pointer">Сырой ответ модели</summary>
          <pre className="mt-2 whitespace-pre-wrap break-all">{rawReply}</pre>
        </details>
      )}
    </div>
  );
}
