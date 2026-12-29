import fs from 'node:fs';
import path from 'node:path';

const OWNER = process.env.GITHUB_OWNER || 'idevpalaksh';
const EXCLUDE_REPOS = new Set((process.env.EXCLUDE_REPOS || OWNER).split(',').map((s) => s.trim().toLowerCase()));
const OUT_DIR = process.env.OUT_DIR || path.resolve('dist');
const TOKEN = process.env.GITHUB_TOKEN || '';

const PALETTE_DARK = ['#2DD4BF', '#A78BFA', '#FB923C', '#38BDF8', '#94A3B8', '#64748B'];
const PALETTE_LIGHT = ['#0D9488', '#7C3AED', '#EA580C', '#0284C7', '#64748B', '#94A3B8'];

const THEMES = {
  dark: {
    bg: '#0B0E14',
    border: '#253042',
    title: '#2DD4BF',
    text: '#F1F5F9',
    muted: '#94A3B8',
    track: '#161D2B',
    colors: PALETTE_DARK,
  },
  light: {
    bg: '#F8FAFC',
    border: '#CBD5E1',
    title: '#0D9488',
    text: '#0F172A',
    muted: '#475569',
    track: '#E2E8F0',
    colors: PALETTE_LIGHT,
  },
};

function escapeXml(str) {
  return String(str).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

async function fetchJson(url) {
  const headers = {
    Accept: 'application/vnd.github+json',
    'User-Agent': 'idevpalaksh-profile-metrics',
  };
  if (TOKEN) headers.Authorization = `Bearer ${TOKEN}`;
  const res = await fetch(url, { headers });
  if (!res.ok) {
    throw new Error(`GitHub API ${res.status} for ${url}`);
  }
  return res.json();
}

async function loadLanguageTotals() {
  if (process.env.INPUT_JSON) {
    const data = JSON.parse(fs.readFileSync(process.env.INPUT_JSON, 'utf8'));
    return data;
  }

  const repos = await fetchJson(`https://api.github.com/users/${OWNER}/repos?per_page=100&type=owner`);
  const totals = new Map();
  let repoCount = 0;

  for (const repo of repos) {
    if (repo.fork || repo.private) continue;
    if (EXCLUDE_REPOS.has(repo.name.toLowerCase())) continue;
    const langs = await fetchJson(repo.languages_url);
    let hasLang = false;
    for (const [name, bytes] of Object.entries(langs)) {
      if (bytes > 0) {
        hasLang = true;
        totals.set(name, (totals.get(name) || 0) + bytes);
      }
    }
    if (hasLang) repoCount += 1;
  }

  const sorted = [...totals.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, 6);

  return { repoCount, languages: sorted };
}

function renderSvg(languages, repoCount, mode) {
  const t = THEMES[mode];
  const totalBytes = languages.reduce((acc, [, bytes]) => acc + bytes, 0) || 1;
  const items = languages.map(([name, bytes], i) => ({
    name,
    bytes,
    pct: (bytes / totalBytes) * 100,
    color: t.colors[i % t.colors.length],
  }));

  const width = 420;
  const height = 195;
  const barX = 24;
  const barY = 58;
  const barW = 372;
  const barH = 10;

  let cursorX = barX;
  const segments = items.map((item, idx) => {
    const segW = idx === items.length - 1
      ? Math.max(0, barX + barW - cursorX)
      : Math.max(item.pct > 0 ? 2 : 0, (item.pct / 100) * barW);
    const seg = `<rect x="${cursorX.toFixed(1)}" y="${barY}" width="${segW.toFixed(1)}" height="${barH}" fill="${item.color}" />`;
    cursorX += segW;
    return seg;
  }).join('\n    ');

  const legendRows = items.map((item, idx) => {
    const col = idx % 2;
    const row = Math.floor(idx / 2);
    const lx = col === 0 ? 24 : 218;
    const ly = 96 + row * 26;
    const pctText = item.pct < 0.1 && item.pct > 0 ? '&lt;0.1%' : `${item.pct.toFixed(1)}%`;
    return `<g transform="translate(${lx}, ${ly})">
    <circle cx="5" cy="0" r="4" fill="${item.color}" />
    <text class="lang" x="16" y="4" fill="${t.text}">${escapeXml(item.name)}</text>
    <text class="pct" x="176" y="4" text-anchor="end" fill="${t.muted}">${pctText}</text>
  </g>`;
  }).join('\n  ');

  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" width="${width}" height="${height}" role="img" aria-label="Most Used Languages for ${escapeXml(OWNER)}">
  <defs>
    <clipPath id="barClip_${mode}">
      <rect x="${barX}" y="${barY}" width="${barW}" height="${barH}" rx="5" />
    </clipPath>
  </defs>
  <style>
    .title { font-family: system-ui, -apple-system, 'Segoe UI', sans-serif; font-size: 16px; font-weight: 700; }
    .sub { font-family: 'JetBrains Mono', ui-monospace, SFMono-Regular, Menlo, monospace; font-size: 10px; }
    .lang { font-family: system-ui, -apple-system, 'Segoe UI', sans-serif; font-size: 12.5px; font-weight: 600; }
    .pct { font-family: 'JetBrains Mono', ui-monospace, SFMono-Regular, Menlo, monospace; font-size: 11px; }
  </style>

  <rect x="0.75" y="0.75" width="${width - 1.5}" height="${height - 1.5}" rx="8" fill="${t.bg}" stroke="${t.border}" stroke-width="1.2" />

  <text class="title" x="24" y="36" fill="${t.title}">Most Used Languages</text>
  <text class="sub" x="396" y="35" text-anchor="end" fill="${t.muted}">${repoCount} PUBLIC REPOS</text>

  <rect x="${barX}" y="${barY}" width="${barW}" height="${barH}" rx="5" fill="${t.track}" />
  <g clip-path="url(#barClip_${mode})">
    ${segments}
  </g>

  ${legendRows}

  <line x1="24" y1="168" x2="396" y2="168" stroke="${t.border}" stroke-width="0.8" />
  <text class="sub" x="24" y="183" fill="${t.muted}">@${escapeXml(OWNER)} · GitHub REST API</text>
  <text class="sub" x="396" y="183" text-anchor="end" fill="${t.muted}">BY BYTE COUNT</text>
</svg>
`;
}

async function main() {
  const { repoCount, languages } = await loadLanguageTotals();
  if (!languages.length) {
    throw new Error(`No public language data found for ${OWNER}`);
  }
  fs.mkdirSync(OUT_DIR, { recursive: true });
  for (const mode of ['dark', 'light']) {
    const outPath = path.join(OUT_DIR, `top-langs-${mode}.svg`);
    fs.writeFileSync(outPath, renderSvg(languages, repoCount, mode), 'utf8');
    console.log(`Wrote ${outPath} (${languages.length} languages across ${repoCount} repos)`);
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
