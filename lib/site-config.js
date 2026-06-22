const SITE_CONFIGS = [
  {
    id: 'justjoin',
    label: 'JustJoin.IT',
    listUrl: 'https://justjoin.it/job-offers',
    hosts: ['justjoin.it'],
    listPathTest: (path) => path.includes('/job-offers'),
    detailPattern: /\/job-offer\/([^/?#]+)/,
    detailLinkContains: '/job-offer/',
    apiBase: 'https://api.justjoin.it/v1/offers',
    source: 'justjoin.it',
    exportPrefix: 'justjoin',
    platform: 'rsc',
  },
  {
    id: 'rocketjobs',
    label: 'RocketJobs',
    listUrl: 'https://rocketjobs.pl/oferty-pracy',
    hosts: ['rocketjobs.pl'],
    listPathTest: (path) => path.includes('/oferty-pracy'),
    detailPattern: /\/oferta-pracy\/([^/?#]+)/,
    detailLinkContains: '/oferta-pracy/',
    apiBase: 'https://api.rocketjobs.pl/v1/offers',
    source: 'rocketjobs.pl',
    exportPrefix: 'rocketjobs',
    platform: 'rsc',
  },
  {
    id: 'olx',
    label: 'OLX Praca',
    listUrl: 'https://www.olx.pl/praca/',
    hosts: ['olx.pl'],
    listPathTest: (path) => /\/praca\//.test(path),
    detailPattern: /\/oferta\/praca\/.+-CID\d+-ID([A-Za-z0-9]+)\.html/,
    detailLinkContains: '/oferta/praca/',
    apiBase: 'https://www.olx.pl/api/v1/offers',
    source: 'olx.pl',
    exportPrefix: 'olx',
    platform: 'olx',
  },
  {
    id: 'pracuj',
    label: 'Pracuj.pl',
    listUrl: 'https://www.pracuj.pl/praca',
    hosts: ['pracuj.pl'],
    listPathTest: (path) => path.startsWith('/praca/') && !/,oferta,/.test(path),
    detailPattern: /\/praca\/[^,]+,oferta,(\d+)/,
    detailLinkContains: ',oferta,',
    apiBase: null,
    source: 'pracuj.pl',
    exportPrefix: 'pracuj',
    platform: 'pracuj',
  },
  {
    id: 'talentdays',
    label: 'Talent Days',
    listUrl: 'https://talentdays.pl/oferty-pracy-i-stazy',
    hosts: ['talentdays.pl'],
    listPathTest: (path) => path.startsWith('/oferty-pracy-i-stazy'),
    detailPattern: /\/praca-i-staz\/([^/?#]+)/,
    detailLinkContains: '/praca-i-staz/',
    apiBase: 'https://talentdays.pl/api/rpc/jobOffers/list',
    source: 'talentdays.pl',
    exportPrefix: 'talentdays',
    platform: 'talentdays',
  },
  {
    id: 'indeed',
    label: 'Indeed',
    listUrl: 'https://pl.indeed.com/jobs',
    hosts: ['pl.indeed.com'],
    listPathTest: (path) => path === '/jobs' || path.startsWith('/jobs/'),
    detailPattern: /\/viewjob/,
    detailLinkContains: '/viewjob?jk=',
    apiBase: null,
    source: 'pl.indeed.com',
    exportPrefix: 'indeed',
    platform: 'indeed',
  },
];

function detectSite(url) {
  try {
    const parsed = new URL(url);
    const host = parsed.hostname.replace(/^www\./, '');
    const path = parsed.pathname;

    const site = SITE_CONFIGS.find((s) =>
      s.hosts.some((h) => host === h || host.endsWith(`.${h}`))
    );
    if (!site) return null;

    if (site.listPathTest(path) || site.detailPattern.test(path)) return site;
    return null;
  } catch {
    return null;
  }
}

function isSupportedJobUrl(url) {
  return detectSite(url) != null;
}

function getSiteById(id) {
  return SITE_CONFIGS.find((s) => s.id === id) || null;
}

function getSupportedPortals() {
  return SITE_CONFIGS.filter((s) => s.listUrl).map(({ id, label, listUrl, source }) => ({
    id,
    label,
    listUrl,
    source,
  }));
}

const COLLECT_ALL_PLATFORMS = new Set(['olx', 'pracuj', 'talentdays', 'indeed']);

function siteSupportsCollectAll(site) {
  return COLLECT_ALL_PLATFORMS.has(site?.platform);
}

function buildBatchLabel(pageUrl, site) {
  try {
    const url = new URL(pageUrl);
    const prefix = site?.exportPrefix || 'jobs';

    if (site?.id === 'indeed') {
      const q = (url.searchParams.get('q') || 'all').trim().replace(/\s+/g, '-') || 'all';
      const l = (url.searchParams.get('l') || 'all').trim().replace(/\s+/g, '-') || 'all';
      return `${prefix}-${l}-${q}`.slice(0, 80);
    }

    if (site?.id === 'talentdays') {
      const parts = url.pathname.split('/').filter(Boolean).slice(1).join('-') || 'all';
      return `${prefix}-${parts}`.slice(0, 80);
    }

    const parts = url.pathname.split('/').filter(Boolean);
    const city = (parts[parts.length - 1] || 'all').split(';')[0];
    const filterKeys = [...url.searchParams.entries()]
      .slice(0, 2)
      .map(([k, v]) => `${k}-${v}`)
      .join('_') || 'all';
    return `${prefix}-${city}-${filterKeys}`;
  } catch {
    return `${site?.exportPrefix || 'jobs'}-export`;
  }
}

function buildOfferUrl(site, slugOrPath) {
  if (!slugOrPath) return null;
  if (String(slugOrPath).startsWith('http')) return slugOrPath;

  const host = site.hosts[0];
  if (site.id === 'justjoin') return `https://${host}/job-offer/${slugOrPath}`;
  if (site.id === 'rocketjobs') return `https://${host}/oferta-pracy/${slugOrPath}`;
  if (site.id === 'olx') return slugOrPath.startsWith('/') ? `https://www.${host}${slugOrPath}` : `https://www.${host}/${slugOrPath}`;
  if (site.id === 'pracuj') {
    if (slugOrPath.startsWith('http')) return slugOrPath;
    if (slugOrPath.startsWith('/')) return `https://www.${host}${slugOrPath}`;
  }
  if (site.id === 'talentdays') return `https://${host}/praca-i-staz/${slugOrPath}`;
  if (site.id === 'indeed') return `https://${host}/viewjob?jk=${slugOrPath}`;
  return null;
}
