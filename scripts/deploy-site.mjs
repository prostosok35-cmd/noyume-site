/**
 * Безопасный деплой сайта: сборка → wrangler deploy → проверка живого бандла.
 * Если прод отдал другой JS, команда завершится с кодом 1.
 *
 *   npm run deploy
 *
 * Wrangler берёт конфиг из wrangler.jsonc и credentials из своей сессии.
 */
import { execSync } from 'node:child_process';
import { loadEnv } from 'vite';

/**
 * Без этих переменных сайт соберётся, но каталог и чат будут пустыми:
 * клиент Supabase уйдёт на placeholder. Лучше остановить деплой, чем
 * выложить внешне живую, но нерабочую витрину.
 */
const REQUIRED_BUILD_ENV = ['VITE_SUPABASE_URL', 'VITE_SUPABASE_PUBLISHABLE_KEY'];
const fileEnv = loadEnv('production', process.cwd(), '');
const missingEnv = REQUIRED_BUILD_ENV.filter((key) => !(process.env[key] ?? fileEnv[key]));
if (missingEnv.length > 0) {
  console.error(
    `\n✖ Нет обязательных переменных сборки: ${missingEnv.join(', ')}. ` +
    'Добавь их в .env.production.local или в переменные сборки Cloudflare и повтори деплой.',
  );
  process.exit(1);
}

function run(command) {
  console.log(`\n$ ${command}`);
  execSync(command, { stdio: 'inherit' });
}

let stage = 'сборка';
try {
  run('npm run build');
  stage = 'публикация';
  run('npx wrangler deploy');
  stage = 'проверка живого бандла';
  run('npm run check:live');
  console.log('\n✓ Деплой завершён: прод совпадает со сборкой.');
} catch {
  console.error(
    `\n✖ Деплой прерван на этапе «${stage}». ` +
    'Смотри вывод выше; при необходимости повтори npm run deploy.',
  );
  process.exit(1);
}
