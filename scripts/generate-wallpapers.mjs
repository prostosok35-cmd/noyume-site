/**
 * Генератор сезонных обоев (8 сцен: 2 года × 4 сезона).
 *
 *   node scripts/generate-wallpapers.mjs
 *
 * Рисуем SVG сами: никаких внешних картинок, лицензий и сетевых запросов.
 * Файлы кладутся в public/wallpapers и подхватываются content.ts.
 * Сцены детерминированные (seed), поэтому повторный запуск не меняет арт.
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

function n(v) {
  return Math.round(v * 10) / 10;
}

function stars(count, seed, maxY = H * 0.72) {
  const r = rng(seed);
  return Array.from({ length: count }, () => {
    const x = n(r() * W);
    const y = n(r() * maxY);
    const rad = n(0.8 + r() * 2.2);
    const o = (0.25 + r() * 0.65).toFixed(2);
    return `<circle cx="${x}" cy="${y}" r="${rad}" fill="#fff" opacity="${o}"/>`;
  }).join('');
}

function ridge(seed, baseY, amp, fill, opacity = 1) {
  const r = rng(seed);
  const step = 150;
  const pts = [`0,${H}`, `0,${n(baseY + (r() - 0.5) * amp)}`];
  for (let x = 0; x <= W; x += step) {
    pts.push(`${x},${n(baseY + (r() - 0.5) * amp)}`);
  }
  pts.push(`${W},${H}`);
  return `<polygon points="${pts.join(' ')}" fill="${fill}" opacity="${opacity}"/>`;
}

function sun(cx, cy, r, color, glowId) {
  return `
    <circle cx="${cx}" cy="${cy}" r="${n(r * 4.6)}" fill="url(#${glowId})" opacity="0.55"/>
    <circle cx="${cx}" cy="${cy}" r="${r}" fill="${color}"/>
  `;
}

function leaves(count, seed, colors, area = [0, W, 0, H]) {
  const r = rng(seed);
  return Array.from({ length: count }, () => {
    const x = n(area[0] + r() * (area[1] - area[0]));
    const y = n(area[2] + r() * (area[3] - area[2]));
    const s = n(4 + r() * 11);
    const a = Math.round(r() * 360);
    const c = colors[Math.floor(r() * colors.length)];
    return `<ellipse cx="${x}" cy="${y}" rx="${s}" ry="${n(s * 0.42)}" fill="${c}" opacity="${(0.35 + r() * 0.5).toFixed(2)}" transform="rotate(${a} ${x} ${y})"/>`;
  }).join('');
}

function pines(count, seed, baseY, color) {
  const r = rng(seed);
  return Array.from({ length: count }, () => {
    const x = n(r() * W);
    const h = n(70 + r() * 190);
    const w = n(h * 0.48);
    const y = n(baseY + r() * 70);
    return `
      <g opacity="${(0.65 + r() * 0.35).toFixed(2)}">
        <rect x="${n(x - 4)}" y="${n(y - h * 0.18)}" width="8" height="${n(h * 0.25)}" fill="${color}"/>
        <polygon points="${x},${n(y - h)} ${n(x - w / 2)},${y} ${n(x + w / 2)},${y}" fill="${color}"/>
        <polygon points="${x},${n(y - h * 0.78)} ${n(x - w * 0.62)},${n(y + h * 0.08)} ${n(x + w * 0.62)},${n(y + h * 0.08)}" fill="${color}"/>
      </g>`;
  }).join('');
}

function skyGradient(stops) {
  return `
    <linearGradient id="sky" x1="0" y1="0" x2="0" y2="1">
      ${stops.map(([o, c]) => `<stop offset="${o}" stop-color="${c}"/>`).join('')}
    </linearGradient>`;
}

function glowGradient(id, color) {
  return `
    <radialGradient id="${id}">
      <stop offset="0" stop-color="${color}" stop-opacity="0.9"/>
      <stop offset="0.45" stop-color="${color}" stop-opacity="0.32"/>
      <stop offset="1" stop-color="${color}" stop-opacity="0"/>
    </radialGradient>`;
}

function frame(defs, body) {
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" preserveAspectRatio="xMidYMid slice">
  <defs>${defs}</defs>
  ${body}
</svg>
`;
}

function autumn({ sky, sunColor, ridges, leafColors, city = false }) {
  const defs = `${skyGradient(sky)}${glowGradient('sun-glow', sunColor)}`;
  const horizon = city
    ? `<g fill="${ridges[0]}" opacity="0.85">${Array.from({ length: 26 }, (_, i) => {
        const r = rng(900 + i);
        const w = 30 + r() * 80;
        const h = 70 + r() * 210;
        return `<rect x="${n(i * 78 - 20)}" y="${n(700 - h)}" width="${n(w)}" height="${n(h + 40)}"/>`;
      }).join('')}</g>`
    : '';
  return frame(
    defs,
    `<rect width="${W}" height="${H}" fill="url(#sky)"/>
     ${stars(70, 11, 540)}
     ${sun(1420, 330, 92, sunColor, 'sun-glow')}
     <path d="M0 760 Q 480 690 960 750 T 1920 720 V1080 H0Z" fill="${ridges[0]}" opacity="0.8"/>
     ${ridge(21, 820, 150, ridges[1])}
     ${horizon}
     ${ridge(31, 930, 110, ridges[2])}
     <rect y="760" width="${W}" height="320" fill="url(#haze)"/>
     ${leaves(46, 41, leafColors, [0, W, 120, 980])}
     <polygon points="0,1080 0,980 220,940 520,1000 760,955 1040,1010 1320,960 1600,1015 1920,975 1920,1080" fill="${ridges[2]}"/>`,
  ).replace('<defs>', `<defs><linearGradient id="haze" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${sky[2]}" stop-opacity="0"/><stop offset="1" stop-color="${sky[0]}" stop-opacity="0.55"/></linearGradient>`);
}

function winter({ sky, aurora, ridges, snow = true }) {
  const defs = `${skyGradient(sky)}${glowGradient('moon-glow', '#dbeaff')}
    <linearGradient id="aurora" x1="0" y1="0" x2="1" y2="0">
      ${aurora.map((c, i) => `<stop offset="${i / (aurora.length - 1)}" stop-color="${c}"/>`).join('')}
    </linearGradient>
    <filter id="soft"><feGaussianBlur stdDeviation="24"/></filter>`;
  const ribbons = [0, 1, 2]
    .map((i) => {
      const y = 190 + i * 70;
      return `<path d="M-80 ${y} C 380 ${y - 150}, 760 ${y + 170}, 1180 ${y - 40} S 1760 ${y + 90}, 2000 ${y - 90}" fill="none" stroke="url(#aurora)" stroke-width="${70 - i * 14}" opacity="${0.5 - i * 0.1}" filter="url(#soft)"/>`;
    })
    .join('');
  const crystals = snow
    ? ''
    : `<g stroke="#9ff5ff" stroke-width="2" opacity="0.45">${Array.from({ length: 12 }, (_, i) => {
        const r = rng(700 + i);
        const x = n(120 + r() * 1680);
        const y = n(740 + r() * 220);
        const s = n(30 + r() * 90);
        return `<g transform="translate(${x} ${y}) rotate(${Math.round(r() * 60)})"><path d="M0 ${-s} L0 ${s} M${-s * 0.7} ${-s * 0.5} L${s * 0.7} ${s * 0.5} M${s * 0.7} ${-s * 0.5} L${-s * 0.7} ${s * 0.5}"/></g>`;
      }).join('')}</g>`;
  return frame(
    defs,
    `<rect width="${W}" height="${H}" fill="url(#sky)"/>
     ${stars(90, 17, 700)}
     ${ribbons}
     <circle cx="340" cy="260" r="72" fill="#eaf4ff" opacity="0.9"/>
     <circle cx="340" cy="260" r="180" fill="url(#moon-glow)"/>
     ${ridge(23, 780, 170, ridges[0], 0.9)}
     ${ridge(33, 900, 120, ridges[1])}
     ${crystals}
     ${snow ? pines(26, 51, 930, ridges[2]) : ''}
     <polygon points="0,1080 0,1000 260,960 620,1015 980,970 1340,1020 1660,975 1920,1010 1920,1080" fill="${ridges[2]}"/>
     ${snow ? leaves(70, 61, ['#ffffff', '#d9ecff', '#b9d8ff'], [0, W, 60, 1000]) : ''}`,
  );
}

function spring({ sky, moonColor, ridges, petal, wisteria = false }) {
  const defs = `${skyGradient(sky)}${glowGradient('moon-glow', moonColor)}`;
  const branch = wisteria
    ? `<g fill="none" stroke="${ridges[1]}" stroke-width="10" stroke-linecap="round" opacity="0.9">
         <path d="M0 120 C 280 160, 420 90, 700 150"/>
         <path d="M240 150 C 320 280, 280 420, 360 560"/>
         <path d="M520 140 C 560 300, 520 470, 610 640"/>
       </g>
       <g>${Array.from({ length: 46 }, (_, i) => {
          const r = rng(310 + i);
          const x = n(160 + r() * 520);
          const y = n(120 + r() * 620);
          const s = n(6 + r() * 12);
          return `<g opacity="${(0.55 + r() * 0.4).toFixed(2)}"><circle cx="${x}" cy="${y}" r="${s}" fill="${petal}"/><circle cx="${n(x + 4)}" cy="${n(y + 10)}" r="${n(s * 0.8)}" fill="${petal}"/><circle cx="${n(x - 3)}" cy="${n(y + 18)}" r="${n(s * 0.65)}" fill="${petal}"/></g>`;
        }).join('')}</g>`
    : `<g fill="none" stroke="${ridges[1]}" stroke-linecap="round" opacity="0.9">
         <path d="M1920 120 C 1680 150, 1540 80, 1280 170" stroke-width="12"/>
         <path d="M1560 140 C 1500 260, 1540 330, 1460 450" stroke-width="7"/>
         <path d="M1740 150 C 1700 250, 1720 340, 1660 430" stroke-width="6"/>
       </g>
       <g>${Array.from({ length: 38 }, (_, i) => {
          const r = rng(210 + i);
          const x = n(1320 + r() * 560);
          const y = n(90 + r() * 430);
          const s = n(7 + r() * 13);
          return `<g opacity="${(0.6 + r() * 0.35).toFixed(2)}"><circle cx="${x}" cy="${y}" r="${s}" fill="${petal}"/><circle cx="${n(x + s * 0.45)}" cy="${n(y - s * 0.3)}" r="${n(s * 0.72)}" fill="#ffe6ef"/></g>`;
        }).join('')}</g>`;
  return frame(
    defs,
    `<rect width="${W}" height="${H}" fill="url(#sky)"/>
     ${stars(55, 19, 620)}
     <circle cx="520" cy="270" r="96" fill="${moonColor}" opacity="0.95"/>
     <circle cx="520" cy="270" r="260" fill="url(#moon-glow)"/>
     ${ridge(25, 800, 140, ridges[0], 0.85)}
     ${ridge(35, 920, 100, ridges[1])}
     ${ridge(45, 1000, 70, ridges[2])}
     ${branch}
     ${leaves(38, 71, [petal, '#ffd6e2', '#f59ab5'], [0, W, 80, 1020])}`,
  );
}

function summer({ sky, sunColor, sea, fireworks, grid = false }) {
  const defs = `${skyGradient(sky)}${glowGradient('sun-glow', sunColor)}
    <linearGradient id="sea" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0" stop-color="${sea[0]}"/><stop offset="1" stop-color="${sea[1]}"/>
    </linearGradient>`;
  const bursts = fireworks
    .map((c, i) => {
      const cx = 380 + i * 560;
      const cy = 230 + (i % 2) * 90;
      const rays = Array.from({ length: 28 }, (_, j) => {
        const a = (j / 28) * Math.PI * 2;
        const r1 = 28 + (j % 3) * 8;
        const r2 = 110 + (j % 5) * 9;
        return `<line x1="${n(cx + Math.cos(a) * r1)}" y1="${n(cy + Math.sin(a) * r1)}" x2="${n(cx + Math.cos(a) * r2)}" y2="${n(cy + Math.sin(a) * r2)}"/>`;
      }).join('');
      return `<g stroke="${c}" stroke-width="3" opacity="0.7" stroke-linecap="round">${rays}<circle cx="${cx}" cy="${cy}" r="5" fill="${c}" stroke="none"/></g>
        <circle cx="${cx}" cy="${cy}" r="150" fill="url(#sun-glow)" opacity="0.18"/>`;
    })
    .join('');
  const gridLines = grid
    ? `<g stroke="${fireworks[0]}" stroke-width="2" opacity="0.3">
        ${Array.from({ length: 13 }, (_, i) => `<line x1="0" y1="${700 + i * 30}" x2="${W}" y2="${700 + i * 30}"/>`).join('')}
        ${Array.from({ length: 17 }, (_, i) => `<line x1="${i * 120}" y1="700" x2="${480 + i * 60}" y2="1080"/>`).join('')}
      </g>`
    : '';
  return frame(
    defs,
    `<rect width="${W}" height="${H}" fill="url(#sky)"/>
     ${stars(60, 29, 620)}
     ${sun(1380, 470, 120, sunColor, 'sun-glow')}
     ${bursts}
     <rect y="690" width="${W}" height="390" fill="url(#sea)"/>
     ${gridLines}
     <g stroke="${sunColor}" opacity="0.18" stroke-width="3">
       ${Array.from({ length: 22 }, (_, i) => `<line x1="${1180 + (i % 9) * 26}" y1="${720 + i * 14}" x2="${1540 - (i % 7) * 24}" y2="${720 + i * 14}"/>`).join('')}
     </g>
     <polygon points="0,1080 0,1010 260,985 520,1025 820,980 1120,1030 1420,990 1700,1020 1920,995 1920,1080" fill="${sea[1]}"/>`,
  );
}

const wallpapers = [
  {
    file: 'autumn-2026.svg',
    svg: autumn({
      sky: [[0, '#180d12'], [0.55, '#4a1f1a'], [1, '#c25a1f']],
      sunColor: '#ffb15c',
      ridges: ['#3a1e20', '#241317', '#100809'],
      leafColors: ['#ff8a3c', '#ffc46b', '#d94f1e', '#ffe0a3'],
    }),
  },
  {
    file: 'winter-2026.svg',
    svg: winter({
      sky: [[0, '#060d1b'], [0.55, '#0c2237'], [1, '#1b4257']],
      aurora: ['#5effd6', '#8c6cff', '#5effd6'],
      ridges: ['#12263a', '#0a1725', '#050b12'],
    }),
  },
  {
    file: 'spring-2026.svg',
    svg: spring({
      sky: [[0, '#1a0f1a'], [0.55, '#4a2038'], [1, '#c46a8e']],
      moonColor: '#ffe3ef',
      ridges: ['#3a1b2a', '#24101b', '#0d060c'],
      petal: '#ffb7c5',
    }),
  },
  {
    file: 'summer-2026.svg',
    svg: summer({
      sky: [[0, '#07131b'], [0.55, '#0d3340'], [1, '#1d6b74']],
      sunColor: '#ffd28a',
      sea: ['#0b2a33', '#041014'],
      fireworks: ['#40c7d6', '#ffc478', '#ff6a9a'],
    }),
  },
  {
    file: 'autumn-2027.svg',
    svg: autumn({
      sky: [[0, '#191008'], [0.55, '#5a2a10'], [1, '#a8481a']],
      sunColor: '#ffcf8a',
      ridges: ['#3a2214', '#24140c', '#0c0705'],
      leafColors: ['#ffb347', '#e07b39', '#ffd9a0'],
      city: true,
    }),
  },
  {
    file: 'winter-2027.svg',
    svg: winter({
      sky: [[0, '#07161a'], [0.55, '#0b2a2e'], [1, '#123f44']],
      aurora: ['#7cffcf', '#5e8cff', '#b68cff'],
      ridges: ['#123034', '#0a1e22', '#050d10'],
      snow: false,
    }),
  },
  {
    file: 'spring-2027.svg',
    svg: spring({
      sky: [[0, '#151020'], [0.55, '#2a1a3a'], [1, '#5a3a6e']],
      moonColor: '#efe4ff',
      ridges: ['#2a1d3a', '#1a1024', '#0d070f'],
      petal: '#ba96ff',
      wisteria: true,
    }),
  },
  {
    file: 'summer-2027.svg',
    svg: summer({
      sky: [[0, '#1a0f16'], [0.55, '#3a1230'], [1, '#7a1f4a']],
      sunColor: '#ffb440',
      sea: ['#1a0b18', '#07030a'],
      fireworks: ['#ff4096', '#ffb440', '#40e0ff'],
      grid: true,
    }),
  },
];

mkdirSync(OUT, { recursive: true });
for (const wp of wallpapers) {
  writeFileSync(path.join(OUT, wp.file), wp.svg, 'utf8');
  console.log(`✓ ${wp.file} (${(wp.svg.length / 1024).toFixed(1)} KB)`);
}
console.log(`\n${wallpapers.length} обоев → public/wallpapers/`);
