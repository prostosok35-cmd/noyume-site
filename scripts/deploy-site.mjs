/**
 * Безопасный деплой сайта: сборка → wrangler deploy → проверка живого бандла.
 * Если прод отдал другой JS, команда завершится с кодом 1.
 *
 *   npm run deploy
 *
 * Wrangler берёт конфиг из wrangler.jsonc и credentials из своей сессии.
 */
import { execSync } from 'node:child_process';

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
