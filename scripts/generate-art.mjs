/**
 * Арт сайта подключённой моделью (OpenAI-совместимый провайдер).
 *
 *   npm run art                # сгенерировать всё недостающее
 *   npm run art -- --only=covers
 *   npm run art -- --force     # перерисовать поверх существующего
 *
 * Ключ и адрес берутся из AI_API_KEY / AI_BASE_URL (.env.local), модель —
 * ART_MODEL (по умолчанию gpt-image-2.5: рисует тот же кадр примерно втрое
 * дешевле, чем 2.6-sunburst). В код и в репозиторий ключ не попадает.
 *
 * Главное здесь — не скрипт, а STYLE: один визуальный язык на все картинки.
 * Обои, обложки новостей и спрайты мини-игр рисуются по одному брифу,
 * поэтому сайт выглядит серией, а не набором случайных иллюстраций.
 * Файлы кладутся в public/art и подхватываются content.ts.
 */
import { mkdirSync, writeFileSync, existsSync } from 'node:fs';
import path from 'node:path';
import sharp from 'sharp';

const args = process.argv.slice(2);
const only = args.find((a) => a.startsWith('--only='))?.slice('--only='.length);
const force = args.includes('--force');

const BASE = (process.env.AI_BASE_URL ?? '').replace(/\/+$/, '');
const KEY = process.env.AI_API_KEY ?? '';
const MODEL = process.env.ART_MODEL ?? 'gpt-image-2.5';
if (!BASE || !KEY) {
  console.error('Нужны AI_BASE_URL и AI_API_KEY (.env.local).');
  process.exit(2);
}

/**
 * Общий бриф. Всё остальное — только сюжет кадра. Палитра и характер
 * (ночь, мягкое неоновое свечение, туманная глубина, зерно плёнки,
 * аниме-фон без персонажей) повторяются в каждом промпте дословно.
 */
const STYLE =
  'Cohesive key-art series for a premium anime portal. Painterly anime background art, ' +
  'cinematic night-noir mood, deep midnight-indigo base (#0a0c18), accents of violet #7c4dff, ' +
  'cyan #40c7d6, sakura pink #e879b5 and warm amber. Soft volumetric nebula glow, thin starfield, ' +
  'layered atmospheric depth with fog between the planes, subtle film grain, gentle bloom on lights. ' +
  'Elegant, calm, expensive-looking. No characters, no text, no letters, no logo, no watermark, no border.';

/**
 * Модель не отдаёт альфу, поэтому спрайт рисуется на чистом чёрном, а игра
 * кладёт его через mix-blend-mode: screen — чёрное просто исчезает.
 */
const SPRITE_BG =
  'On a pure solid black background (#000000), the icon only, no frame, no shadow on the floor, ' +
  'no text, no border.';

const OUT = path.join(process.cwd(), 'public', 'art');
/** Сырые PNG от провайдера: в git и в сборку не попадают, нужны для пережатия. */
const RAW = path.join(process.cwd(), '.tmp', 'art-raw');

/**
 * Провайдер знает только 1024/2048/2880/3840×2160 — рисуем сразу большими,
 * а в веб отдаём WebP нужного размера: 4K-PNG весил бы десятки мегабайт.
 */
const RENDER = {
  walls: { size: '3840x2160', width: 1920, height: 1080, quality: 84 },
  walls2: { size: '3840x2160', width: 1920, height: 1080, quality: 84 },
  covers: { size: '2048x2048', width: 1200, height: 800, quality: 82 },
  sprites: { size: '1024x1024', width: 256, height: 256, quality: 90 },
};

/** wallpaper: широкий кадр под фон; cover: карточка 3:2; sprite: иконка на прозрачном. */
const PRESETS = [
  // ── Обои ───────────────────────────────────────────────────────────────
  {
    id: 'wall-night',
    group: 'walls',
    prompt:
      'Wide 3:2 desktop wallpaper: crescent moon over layered mountain silhouettes, a faint warm village glow ' +
      'at the horizon, drifting sakura petals, empty calm center for interface content. ' +
      STYLE,
  },
  {
    id: 'wall-autumn',
    group: 'walls',
    prompt:
      'Wide 3:2 desktop wallpaper: autumn night, amber and rust foliage drifting over dark ridges, ' +
      'low sun haze burning through mist, distant city lights in the valley. ' +
      STYLE,
  },
  {
    id: 'wall-winter',
    group: 'walls',
    prompt:
      'Wide 3:2 desktop wallpaper: winter night, aurora ribbons in mint and violet above snowy pines, ' +
      'frozen lake reflecting the sky, falling snow. ' +
      STYLE,
  },
  {
    id: 'wall-spring',
    group: 'walls',
    prompt:
      'Wide 3:2 desktop wallpaper: spring night, blooming sakura branch framing the top corner, ' +
      'pale moon, petals in the air, soft pink mist over the hills. ' +
      STYLE,
  },
  {
    id: 'wall-summer',
    group: 'walls',
    prompt:
      'Wide 3:2 desktop wallpaper: summer night over the sea, cyan and amber fireworks reflected in calm water, ' +
      'warm horizon glow, silhouette of a distant pier. ' +
      STYLE,
  },

  // Второй сезонный набор (2027–2028): другие сюжеты, тот же язык.
  {
    id: 'wall-amber-fog',
    group: 'walls2',
    prompt:
      'Wide 3:2 desktop wallpaper: thick amber fog over terraced hills at dusk, ' +
      'street lights of a mountain town glowing through the haze, dark maples in the foreground. ' +
      STYLE,
  },
  {
    id: 'wall-ice-crystals',
    group: 'walls2',
    prompt:
      'Wide 3:2 desktop wallpaper: close view of huge ice crystals on a frozen lake, ' +
      'mint and cyan refractions, starfield visible through the ice, snow dust in the air. ' +
      STYLE,
  },
  {
    id: 'wall-wisteria',
    group: 'walls2',
    prompt:
      'Wide 3:2 desktop wallpaper: hanging wisteria tunnels at dawn, violet blossoms dripping from branches, ' +
      'pale lilac mist between the trunks, first light on the horizon. ' +
      STYLE,
  },
  {
    id: 'wall-neon-heat',
    group: 'walls2',
    prompt:
      'Wide 3:2 desktop wallpaper: hot summer night over a neon-lit waterfront, magenta and cyan light ' +
      'reflected in still water, distant skyline in violet haze. ' +
      STYLE,
  },

  // ── Обложки проектов и новостей ────────────────────────────────────────
  {
    id: 'cover-noyume-packs',
    group: 'covers',
    prompt:
      'Card artwork: a fan of three floating holographic card packs, edge-lit violet and cyan, ' +
      'one pack tilted forward with a glowing star sigil, particles drifting. ' +
      STYLE,
  },
  {
    id: 'cover-case-battle',
    group: 'covers',
    prompt:
      'Card artwork: two floating crystalline cubes colliding, shards and sparks frozen mid-air, ' +
      'rose and amber light clashing, dark arena haze. ' +
      STYLE,
  },
  {
    id: 'cover-animeart',
    group: 'covers',
    prompt:
      'Card artwork: three floating framed canvases at slight angles, each holding a tiny luminous landscape, ' +
      'cyan and pink rim light, gallery dust in the air. ' +
      STYLE,
  },
  {
    id: 'cover-starlight',
    group: 'covers',
    prompt:
      'Card artwork: a constellation shaped like a branching story path, mint stars joined by thin light, ' +
      'open book silhouette dissolving into particles below. ' +
      STYLE,
  },
  {
    id: 'cover-yume-radio',
    group: 'covers',
    prompt:
      'Card artwork: a floating retro radio glowing amber, concentric sound rings expanding into the dark, ' +
      'lo-fi cassette ribbons curling in the air. ' +
      STYLE,
  },
  {
    id: 'cover-noyume-portal',
    group: 'covers',
    prompt:
      'Card artwork: a luminous ring portal seen from the side, violet-to-cyan gradient core, ' +
      'starlight bending around its edge, thin orbiting ellipse rings. ' +
      STYLE,
  },
  {
    id: 'cover-chat-characters',
    group: 'covers',
    prompt:
      'Card artwork: two glowing speech bubbles overlapping in the dark, one pink one violet, ' +
      'soft inner light, tiny sparks between them, no text inside. ' +
      STYLE,
  },
  {
    id: 'cover-generation-studio',
    group: 'covers',
    prompt:
      'Card artwork: a glass prism splitting a beam into violet, cyan and pink, floating geometric wireframe ' +
      'fragments around it, studio haze. ' +
      STYLE,
  },

  // ── Спрайты мини-игр ───────────────────────────────────────────────────
  {
    id: 'sprite-heart',
    group: 'sprites',
    prompt:
      'Single game sprite, centered, huge margin: a luminous violet crystal heart with a soft neon outer glow, ' +
      'clean thick vector-like silhouette, gentle inner bevel, subtle rim light. ' +
      SPRITE_BG,
  },
  {
    id: 'sprite-star',
    group: 'sprites',
    prompt:
      'Single game sprite, centered, huge margin: a warm gold four-point star with a soft neon outer glow, ' +
      'clean thick vector-like silhouette, gentle inner bevel, subtle rim light. ' +
      SPRITE_BG,
  },
  {
    id: 'sprite-note',
    group: 'sprites',
    prompt:
      'Single game sprite, centered, huge margin: a mint-cyan music note with a soft neon outer glow, ' +
      'clean thick vector-like silhouette, gentle inner bevel, subtle rim light. ' +
      SPRITE_BG,
  },
  {
    id: 'sprite-spark',
    group: 'sprites',
    prompt:
      'Single game sprite, centered, huge margin: a sakura-pink diamond sparkle with a soft neon outer glow, ' +
      'clean thick vector-like silhouette, gentle inner bevel, subtle rim light. ' +
      SPRITE_BG,
  },
];

async function generate(job) {
  const render = RENDER[job.group];
  const file = path.join(OUT, `${job.id}.webp`);
  const raw = path.join(RAW, `${job.id}.png`);
  if (!force && existsSync(file)) {
    console.log(`· ${job.id}: уже есть, пропускаю`);
    return;
  }

  const started = Date.now();
  const res = await fetch(`${BASE}/images/generations`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${KEY}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ model: MODEL, prompt: job.prompt, size: render.size, n: 1 }),
  });

  const text = await res.text();
  if (!res.ok) {
    throw new Error(`${job.id}: HTTP ${res.status} — ${text.slice(0, 300)}`);
  }

  let body;
  try {
    body = JSON.parse(text);
  } catch {
    throw new Error(`${job.id}: не JSON — ${text.slice(0, 200)}`);
  }

  const item = body.data?.[0] ?? body.images?.[0] ?? body;
  let bytes;
  if (item?.b64_json) {
    bytes = Buffer.from(item.b64_json, 'base64');
  } else if (body.url ?? item?.url) {
    const url = body.url ?? item.url;
    const img = await fetch(url);
    if (!img.ok) throw new Error(`${job.id}: скачивание ${img.status}`);
    bytes = Buffer.from(await img.arrayBuffer());
  } else {
    throw new Error(`${job.id}: в ответе нет картинки — ${text.slice(0, 200)}`);
  }

  writeFileSync(raw, bytes);

  // Пережимаем и обрезаем под реальное место на странице.
  const webp = await sharp(bytes)
    .resize(render.width, render.height, {
      fit: 'cover',
      position: job.group === 'sprites' ? 'centre' : 'attention',
      withoutEnlargement: false,
    })
    .webp({ quality: render.quality, effort: 5 })
    .toBuffer();
  writeFileSync(file, webp);

  const secs = ((Date.now() - started) / 1000).toFixed(1);
  console.log(
    `✓ ${job.id}.webp · ${(webp.length / 1024).toFixed(0)} KB ` +
      `(raw ${(bytes.length / 1024 / 1024).toFixed(1)} MB) · ${secs}s`,
  );
}

const jobs = only ? PRESETS.filter((p) => p.group === only) : PRESETS;
if (!jobs.length) {
  console.error(`Нет группы «${only}». Есть: walls, walls2, covers, sprites.`);
  process.exit(2);
}

mkdirSync(OUT, { recursive: true });
mkdirSync(RAW, { recursive: true });
console.log(`→ ${MODEL} · ${jobs.length} картинок · ${BASE}\n`);

// По две за раз: провайдер не любит шквал, а прогресс всё равно виден.
const queue = [...jobs];
const failures = [];
await Promise.all(
  Array.from({ length: 2 }, async () => {
    for (;;) {
      const job = queue.shift();
      if (!job) return;
      try {
        await generate(job);
      } catch (err) {
        failures.push(err.message);
        console.error(`✖ ${err.message}`);
      }
    }
  }),
);

if (failures.length) {
  console.error(`\n${failures.length} из ${jobs.length} не вышло. Повтори npm run art — готовые пропустятся.`);
  process.exit(1);
}
console.log(`\nГотово: ${jobs.length} картинок в public/art/`);
