import fs from 'node:fs';
import path from 'node:path';

const OWNER = process.env.GITHUB_OWNER || 'idevpalaksh';
const OUT_DIR = process.env.OUT_DIR || path.resolve('assets');
const TOKEN = process.env.GITHUB_TOKEN || '';

const THEMES = {
  dark: {
    bg: '#0B0E14',
    surface: '#111722',
    border: '#253042',
    divider: '#1E2634',
    title: '#2DD4BF',
    text: '#F1F5F9',
    muted: '#94A3B8',
    cyan: '#2DD4BF',
    violet: '#A78BFA',
    coral: '#FB923C',
  },
  light: {
    bg: '#F8FAFC',
    surface: '#FFFFFF',
    border: '#CBD5E1',
    divider: '#E2E8F0',
    title: '#0D9488',
    text: '#0F172A',
    muted: '#475569',
    cyan: '#0D9488',
    violet: '#7C3AED',
    coral: '#EA580C',
  },
};

function escapeXml(str) {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function assertNumber(value, label) {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0) {
    throw new Error(`Invalid numeric metric for ${label}: ${String(value)}`);
  }
  return value;
}

function formatNumber(n) {
  if (n >= 1000) return `${(n / 1000).toFixed(n >= 10000 ? 0 : 1)}k`;
  return String(n);
}

function parseNextLink(linkHeader) {
  if (!linkHeader) return null;
  const parts = linkHeader.split(',');
  for (const part of parts) {
    const match = part.match(/<([^>]+)>;\s*rel="next"/);
    if (match) return match[1];
  }
  return null;
}

async function fetchJsonWithMeta(url) {
  const headers = {
    Accept: 'application/vnd.github+json',
    'User-Agent': 'idevpalaksh-profile-stats',
  };
  if (TOKEN) headers.Authorization = `Bearer ${TOKEN}`;

  const res = await fetch(url, { headers });
  if (!res.ok) {
    const remaining = res.headers.get('x-ratelimit-remaining');
    const reset = res.headers.get('x-ratelimit-reset');
    if ((res.status === 403 || res.status === 429) && remaining === '0') {
      const resetIso = reset ? new Date(Number(reset) * 1000).toISOString() : 'unknown';
      throw new Error(`GitHub API rate limit exceeded (${res.status}). Resets at ${resetIso}.`);
    }
    throw new Error(`GitHub API error ${res.status} (${res.statusText}) for ${url}`);
  }

  const data = await res.json();
  return { data, linkHeader: res.headers.get('link') };
}

async function fetchAllOwnedPublicRepos(owner) {
  const repos = [];
  let nextUrl = `https://api.github.com/users/${encodeURIComponent(owner)}/repos?per_page=100&type=owner&page=1`;
  let pages = 0;

  while (nextUrl) {
    pages += 1;
    if (pages > 50) {
      throw new Error('Aborting pagination after 50 pages to prevent runaway requests.');
    }
    const { data, linkHeader } = await fetchJsonWithMeta(nextUrl);
    if (!Array.isArray(data)) {
      throw new Error(`Expected repository array from GitHub API, got ${typeof data}`);
    }
    repos.push(...data);
    nextUrl = parseNextLink(linkHeader);
  }

  return repos;
}

async function loadMetrics(owner) {
  const { data: user } = await fetchJsonWithMeta(
    `https://api.github.com/users/${encodeURIComponent(owner)}`
  );

  const publicRepos = assertNumber(user.public_repos, 'public_repos');
  const followers = assertNumber(user.followers, 'followers');
  const following = assertNumber(user.following, 'following');

  const repos = await fetchAllOwnedPublicRepos(owner);
  let totalStars = 0;
  let totalForks = 0;
  let countedRepos = 0;

  for (const repo of repos) {
    if (repo.private) continue;
    totalStars += assertNumber(repo.stargazers_count, `${repo.name}.stargazers_count`);
    totalForks += assertNumber(repo.forks_count, `${repo.name}.forks_count`);
    countedRepos += 1;
  }

  return {
    owner: user.login || owner,
    publicRepos,
    followers,
    following,
    totalStars,
    totalForks,
    countedRepos,
  };
}

function renderSvg(metrics, mode) {
  const t = THEMES[mode];
  const width = 420;
  const height = 195;

  const topRow = [
    { label: 'PUBLIC REPOS', value: formatNumber(metrics.publicRepos), accent: t.cyan, x: 24 },
    { label: 'FOLLOWERS', value: formatNumber(metrics.followers), accent: t.violet, x: 158 },
    { label: 'FOLLOWING', value: formatNumber(metrics.following), accent: t.coral, x: 292 },
  ];

  const bottomRow = [
    { label: 'STARS RECEIVED', value: formatNumber(metrics.totalStars), accent: t.cyan, x: 24 },
    { label: 'TOTAL FORKS', value: formatNumber(metrics.totalForks), accent: t.violet, x: 224 },
  ];

  const topCells = topRow.map((item) => `<g transform="translate(${item.x}, 58)">
    <rect x="0" y="0" width="104" height="48" rx="6" fill="${t.surface}" stroke="${t.divider}" stroke-width="1" />
    <rect x="0" y="0" width="3" height="48" rx="1.5" fill="${item.accent}" />
    <text class="val" x="14" y="27" fill="${t.text}">${escapeXml(item.value)}</text>
    <text class="lbl" x="14" y="40" fill="${t.muted}">${escapeXml(item.label)}</text>
  </g>`).join('\n  ');

  const bottomCells = bottomRow.map((item) => `<g transform="translate(${item.x}, 116)">
    <rect x="0" y="0" width="172" height="42" rx="6" fill="${t.surface}" stroke="${t.divider}" stroke-width="1" />
    <circle cx="15" cy="21" r="3.5" fill="${item.accent}" />
    <text class="lbl" x="27" y="25" fill="${t.muted}">${escapeXml(item.label)}</text>
    <text class="valSm" x="158" y="26" text-anchor="end" fill="${t.text}">${escapeXml(item.value)}</text>
  </g>`).join('\n  ');

  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" width="${width}" height="${height}" role="img" aria-label="GitHub Stats for ${escapeXml(metrics.owner)}">
  <style>
    .title { font-family: system-ui, -apple-system, 'Segoe UI', sans-serif; font-size: 16px; font-weight: 700; }
    .sub { font-family: 'JetBrains Mono', ui-monospace, SFMono-Regular, Menlo, monospace; font-size: 10px; }
    .val { font-family: system-ui, -apple-system, 'Segoe UI', sans-serif; font-size: 20px; font-weight: 700; }
    .valSm { font-family: system-ui, -apple-system, 'Segoe UI', sans-serif; font-size: 17px; font-weight: 700; }
    .lbl { font-family: 'JetBrains Mono', ui-monospace, SFMono-Regular, Menlo, monospace; font-size: 9px; letter-spacing: 0.4px; }
  </style>

  <rect x="0.75" y="0.75" width="${width - 1.5}" height="${height - 1.5}" rx="8" fill="${t.bg}" stroke="${t.border}" stroke-width="1.2" />

  <text class="title" x="24" y="36" fill="${t.title}">GitHub Snapshot</text>
  <text class="sub" x="396" y="35" text-anchor="end" fill="${t.muted}">PUBLIC TELEMETRY</text>

  ${topCells}
  ${bottomCells}

  <line x1="24" y1="168" x2="396" y2="168" stroke="${t.border}" stroke-width="0.8" />
  <text class="sub" x="24" y="183" fill="${t.muted}">@${escapeXml(metrics.owner)} · GitHub REST API</text>
  <text class="sub" x="396" y="183" text-anchor="end" fill="${t.muted}">VERIFIED PUBLIC</text>
</svg>
`;
}

async function main() {
  const metrics = await loadMetrics(OWNER);
  console.log('Fetched public GitHub metrics:', JSON.stringify(metrics));

  fs.mkdirSync(OUT_DIR, { recursive: true });
  for (const mode of ['dark', 'light']) {
    const outPath = path.join(OUT_DIR, `github-stats-${mode}.svg`);
    fs.writeFileSync(outPath, renderSvg(metrics, mode), 'utf8');
    console.log(`Wrote ${outPath}`);
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
