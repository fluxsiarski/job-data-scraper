const SITE_CONFIGS = [
  {
    id: 'justjoin',
    hosts: ['justjoin.it'],
    listPathTest: (path) => path.includes('/job-offers'),
    detailPattern: /\/job-offer\/([^/?#]+)/,
    detailLinkContains: '/job-offer/',
    apiBase: 'https://api.justjoin.it/v1/offers',
    source: 'justjoin.it',
    exportPrefix: 'justjoinit',
    platform: 'rsc',
  },
  {
    id: 'rocketjobs',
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
    hosts: ['olx.pl'],
    listPathTest: (path) => /\/praca\//.test(path),
    detailPattern: /\/oferta\/praca\/.+-CID\d+-ID([A-Za-z0-9]+)\.html/,
    detailLinkContains: '/oferta/praca/',
    apiBase: 'https://www.olx.pl/api/v1/offers',
    source: 'olx.pl',
    exportPrefix: 'olx',
    platform: 'olx',
  },
];

function detectSite(url) {
  try {
    const parsed = new URL(url);
    const host = parsed.hostname.replace(/^www\./, '');
    const path = parsed.pathname;

    for (const site of SITE_CONFIGS) {
      if (!site.hosts.some((h) => host === h || host.endsWith(`.${h}`))) continue;

      if (site.detailPattern.test(path) || site.detailLinkContains && path.includes(site.detailLinkContains.replace(/^\//, '').split('/')[0])) {
        if (site.detailPattern.test(path) || (site.listPathTest(path))) {
          return site;
        }
      }

      if (site.listPathTest(path)) return site;
      if (site.detailPattern.test(path)) return site;
    }

    return SITE_CONFIGS.find((s) => s.hosts.some((h) => host === h || host.endsWith(`.${h}`))) || null;
  } catch {
    return null;
  }
}

function getSiteById(id) {
  return SITE_CONFIGS.find((s) => s.id === id) || null;
}

function buildBatchLabel(pageUrl, site) {
  try {
    const url = new URL(pageUrl);
    const parts = url.pathname.split('/').filter(Boolean);
    const city = parts[parts.length - 1] || 'all';
    const prefix = site?.exportPrefix || 'jobs';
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
  return null;
}
