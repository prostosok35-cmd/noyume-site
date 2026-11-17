/**
 * Базовые обои (не сезонные) в том же стиле, что и сезонные: ночное небо,
 * мягкие градиенты и силуэты. Default остаётся CSS-градиентом.
 *
 *   node scripts/generate-base-wallpapers.mjs
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';

const W = 1920;
const H = 1080;
const OUT = path.join(process.cwd(), 'public', 'wallpapers');

function rng(seed) {
  let t = seed >>> 0;
  return () => {
    t += 0x6d2b79f5;
    let x = t;
    x = Math.imul(x ^ (x >>> 15), x | 1);
    x ^= x + Math.imul(x ^ (x >>> 7), x | 61);
    return ((x ^ (x >>> 14)) >>> 0) / 4294967296;
  };
}

function stars(seed, count = 90, maxY = H * 0.8) {
  const r = rng(seed);
  return Array.from({ length: count }, () => {
    const x = Math.round(r() * W * 10) / 10;
    const y = Math.round(r() * maxY * 10) / 10;
    return `<circle cx="${x}" cy="${y}" r="${(0.7 + r() * 2).toFixed(1)}" fill="#fff" opacity="${(0.2 + r() * 0.7).toFixed(2)}"/>`;
  }).join('');
}

function ridge(seed, baseY, amp, fill, opacity = 1) {
  const r = rng(seed);
  const pts = [`0,${H}`, `0,${Math.round(baseY + (r() - 0.5) * amp)}`];
  for (let x = 0; x <= W; x += 150) {
    pts.push(`${x},${Math.round(baseY + (r() - 0.5) * amp)}`);
  }
  pts.push(`${W},${H}`);
  return `<polygon points="${pts.join(' ')}" fill="${fill}" opacity="${opacity}"/>`;
}

function frame(defs, body) {
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" preserveAspectRatio="xMidYMid slice">
  <defs>${defs}</defs>
  ${body}
</svg>
`;
}

const gradient = (id, stops, dir = 'vertical') => `
  <linearGradient id="${id}" x1="0" y1="0" x2="${dir === 'diag' ? 1 : 0}" y2="1">
    ${stops.map(([o, c]) => `<stop offset="${o}" stop-color="${c}"/>`).join('')}
  </linearGradient>`;

const glow = (id, color) => `
  <radialGradient id="${id}">
    <stop offset="0" stop-color="${color}" stop-opacity="0.85"/>
    <stop offset="0.5" stop-color="${color}" stop-opacity="0.22"/>
    <stop offset="1" stop-color="${color}" stop-opacity="0"/>
  </radialGradient>`;

function sunset() {
  return frame(
    `${gradient('sky', [[0, '#1a0d18'], [0.45, '#5a1f2a'], [0.75, '#c25a1f'], [1, '#f0a15a']])}${glow('sun', '#ffcf8a')}`,
    `<rect width="${W}" height="${H}" fill="url(#sky)"/>
     ${stars(11, 50, 500)}
     <circle cx="1280" cy="690" r="420" fill="url(#sun)" opacity="0.55"/>
     <circle cx="1280" cy="690" r="120" fill="#ffd9a0" opacity="0.95"/>
     ${ridge(21, 760, 160, '#3a1a20', 0.9)}
     ${ridge(31, 880, 120, '#241016')}
     ${ridge(41, 980, 80, '#0e0709')}
     <rect y="760" width="${W}" height="320" fill="url(#haze)"/>`.replace(
      '<defs>',
      '<defs><linearGradient id="haze" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#f0a15a" stop-opacity="0"/><stop offset="1" stop-color="#0e0709" stop-opacity="0.55"/></linearGradient>',
    ),
  );
}

function deepSpace() {
  return frame(
    `${gradient('sky', [[0, '#050712'], [0.55, '#0a0d1e'], [1, '#03040a']])}
     ${glow('planet', '#7c4dff')}
     ${glow('ring', '#40c7d6')}`,
    `<rect width="${W}" height="${H}" fill="url(#sky)"/>
     ${stars(23, 190)}
     <circle cx="1460" cy="300" r="170" fill="url(#planet)" opacity="0.7"/>
     <circle cx="1460" cy="300" r="86" fill="#1a1230" stroke="#b89bff" stroke-width="2" opacity="0.55"/>
     <ellipse cx="1460" cy="300" rx="220" ry="52" fill="none" stroke="#9b6fff" stroke-width="3" opacity="0.45" transform="rotate(-18 1460 300)"/>
     <ellipse cx="1460" cy="300" rx="260" ry="68" fill="none" stroke="#40c7d6" stroke-width="2" opacity="0.25" transform="rotate(-18 1460 300)"/>
     <g opacity="0.5">${Array.from({ length: 8 }, (_, i) => {
       const r = rng(300 + i);
       return `<circle cx="${Math.round(r() * W)}" cy="${Math.round(r() * H * 0.7)}" r="${Math.round(20 + r() * 90)}" fill="url(#${i % 2 ? 'planet' : 'ring'})" opacity="0.12"/>`;
     }).join('')}</g>`,
  );
}

function animeCity() {
  return frame(
    `${gradient('sky', [[0, '#0a0d1e'], [0.55, '#1a1535'], [1, '#2a1f45']])}${glow('moon', '#d4c2ff')}`,
    `<rect width="${W}" height="${H}" fill="url(#sky)"/>
     ${stars(31, 100, 620)}
     <circle cx="1450" cy="240" r="190" fill="url(#moon)" opacity="0.25"/>
     <circle cx="1450" cy="240" r="86" fill="#efe6ff" opacity="0.95"/>
     <g fill="#0a0a12">
       ${Array.from({ length: 30 }, (_, i) => {
         const r = rng(400 + i);
         const w = 40 + r() * 100;
         const h = 110 + r() * 300;
         return `<rect x="${Math.round(i * 68 - 20)}" y="${Math.round(780 - h)}" width="${Math.round(w)}" height="${Math.round(h + 60)}"/>`;
       }).join('')}
     </g>
     <g fill="#ffd9a0" opacity="0.55">
       ${Array.from({ length: 70 }, (_, i) => {
         const r = rng(700 + i);
         return `<rect x="${Math.round(r() * W)}" y="${Math.round(560 + r() * 220)}" width="5" height="7"/>`;
       }).join('')}
     </g>
     <g stroke="#d4c2ff" stroke-width="2" opacity="0.22">
       <path d="M0 300 L1920 380"/><path d="M0 360 L1920 440"/>
     </g>
     <polygon points="0,1080 0,820 320,790 640,835 960,800 1280,840 1600,805 1920,830 1920,1080" fill="#05060a"/>`,
  );
}

function milkyWay() {
  return frame(
    `${gradient('sky', [[0, '#04060f'], [0.5, '#0a0d1e'], [1, '#05060c']])}
     ${glow('band', '#9b6fff')}
     ${glow('band2', '#40c7d6')}
     <linearGradient id="milky" x1="0" y1="0" x2="1" y2="1">
       <stop offset="0" stop-color="#7c4dff" stop-opacity="0"/>
       <stop offset="0.45" stop-color="#d4c2ff" stop-opacity="0.22"/>
       <stop offset="1" stop-color="#40c7d6" stop-opacity="0"/>
     </linearGradient>`,
    `<rect width="${W}" height="${H}" fill="url(#sky)"/>
     ${stars(37, 260)}
     <ellipse cx="900" cy="520" rx="980" ry="190" fill="url(#milky)" transform="rotate(-24 900 520)"/>
     <ellipse cx="900" cy="520" rx="700" ry="90" fill="url(#band)" opacity="0.35" transform="rotate(-24 900 520)"/>
     <ellipse cx="900" cy="520" rx="460" ry="52" fill="url(#band2)" opacity="0.25" transform="rotate(-24 900 520)"/>
     <g opacity="0.85">${Array.from({ length: 30 }, (_, i) => {
       const r = rng(900 + i);
       const x = 200 + r() * 1500;
       const y = 300 + x * 0.28 + (r() - 0.5) * 120;
       return `<circle cx="${Math.round(x)}" cy="${Math.round(y)}" r="${(1 + r() * 1.6).toFixed(1)}" fill="#fff"/>`;
     }).join('')}</g>
     ${ridge(47, 970, 90, '#07070d')}`,
  );
}

function nebula() {
  return frame(
    `${gradient('sky', [[0, '#080512'], [0.55, '#120a1e'], [1, '#05030a']])}
     ${glow('pink', '#e879b5')}
     ${glow('violet', '#7c4dff')}
     ${glow('cyan', '#40c7d6')}`,
    `<rect width="${W}" height="${H}" fill="url(#sky)"/>
     ${stars(43, 170)}
     <circle cx="520" cy="350" r="380" fill="url(#pink)" opacity="0.5"/>
     <circle cx="1100" cy="280" r="420" fill="url(#violet)" opacity="0.45"/>
     <circle cx="1480" cy="650" r="360" fill="url(#cyan)" opacity="0.35"/>
     <ellipse cx="960" cy="520" rx="620" ry="240" fill="url(#pink)" opacity="0.18" transform="rotate(18 960 520)"/>
     <ellipse cx="980" cy="540" rx="460" ry="150" fill="url(#violet)" opacity="0.2" transform="rotate(-12 980 540)"/>
     ${ridge(57, 980, 70, '#07060b')}`,
  );
}

const list = [
  ['base-sunset.svg', sunset()],
  ['base-deep-space.svg', deepSpace()],
  ['base-anime-city.svg', animeCity()],
  ['base-milky-way.svg', milkyWay()],
  ['base-nebula.svg', nebula()],
];

mkdirSync(OUT, { recursive: true });
for (const [file, svg] of list) {
  writeFileSync(path.join(OUT, file), svg, 'utf8');
  console.log(`✓ ${file} (${(svg.length / 1024).toFixed(1)} KB)`);
}
console.log(`\n${list.length} базовых обоев → public/wallpapers/`);
