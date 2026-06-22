const COLLECT_MAX_PAGES = { olx: 50, pracuj: 30, talentdays: 100, indeed: 50 };
const COLLECT_MAX_OFFERS = 500;

function mergeOfferLists(existing, incoming) {
  const seen = new Set();
  const out = [];
  for (const offer of [...existing, ...incoming]) {
    const key = String(offer.id || offer.slug || offer.guid || offer.url || '');
    if (!key || seen.has(key)) continue;
    seen.add(key);
    out.push(offer);
  }
  return out;
}

function normalizeCollectStartUrl(site, pageUrl) {
  const url = new URL(pageUrl);
  if (site.platform === 'olx') {
    url.searchParams.delete('page');
  } else if (site.platform === 'pracuj') {
    url.searchParams.delete('pn');
  } else if (site.platform === 'indeed') {
    url.searchParams.delete('start');
  }
  return url.href;
}

function formatCollectLabel(job) {
  const log = job.collectPageLog || [];
  if (!log.length) return job.collectLabel || 'Zbieram oferty...';
  const summary = log.map((entry) => `s${entry.page}:+${entry.added}`).join(', ');
  const last = log[log.length - 1];
  const pageInfo = job.collectTotalPages
    ? ` (str. ${last.page}/${job.collectTotalPages})`
    : ` (str. ${last.page})`;
  return `${summary} → ${job.collectedCount} unikalnych${pageInfo}`;
}

async function getListPaginationAsync(site, document, pageUrl) {
  if (site.platform === 'olx') {
    const state = await fetchOlxPageState();
    return getOlxListPagination(state, document, pageUrl);
  }
  if (site.platform === 'pracuj') {
    const state = await fetchPracujPageState();
    return getPracujListPagination(state, document, pageUrl);
  }
  if (site.platform === 'indeed') {
    const state = await fetchIndeedPageState();
    return getIndeedListPagination(state, document, pageUrl);
  }
  return { hasNext: false, currentPage: 1, totalPages: null };
}
