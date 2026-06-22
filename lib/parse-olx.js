function parseJsonState(raw) {
  if (!raw) return null;
  if (typeof raw === 'object') return raw;
  if (typeof raw !== 'string') return null;

  try {
    return JSON.parse(raw);
  } catch {
    try {
      return JSON.parse(JSON.parse(`"${raw.replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"`));
    } catch {
      return null;
    }
  }
}

function readJsStringLiteral(text, quoteIndex) {
  const quote = text[quoteIndex];
  if (quote !== '"' && quote !== "'") return null;

  let value = '';
  for (let i = quoteIndex + 1; i < text.length; i += 1) {
    const ch = text[i];
    if (ch === '\\') {
      const next = text[i + 1];
      if (next === 'n') value += '\n';
      else if (next === 'r') value += '\r';
      else if (next === 't') value += '\t';
      else if (next === 'b') value += '\b';
      else if (next === 'f') value += '\f';
      else if (next === 'u') {
        value += String.fromCharCode(parseInt(text.slice(i + 2, i + 6), 16));
        i += 5;
      } else value += next;
      i += 1;
      continue;
    }
    if (ch === quote) return value;
    value += ch;
  }

  return null;
}

function extractPrerenderedStateFromScriptText(text) {
  const marker = 'window.__PRERENDERED_STATE__';
  const idx = text.indexOf(marker);
  if (idx === -1) return null;

  let cursor = text.indexOf('=', idx) + 1;
  while (cursor < text.length && /\s/.test(text[cursor])) cursor += 1;

  if (text[cursor] === '"' || text[cursor] === "'") {
    const literal = readJsStringLiteral(text, cursor);
    return parseJsonState(literal);
  }

  const objectStart = text.indexOf('{', cursor);
  if (objectStart === -1) return null;

  let depth = 0;
  for (let i = objectStart; i < text.length; i += 1) {
    const ch = text[i];
    if (ch === '{') depth += 1;
    else if (ch === '}') {
      depth -= 1;
      if (depth === 0) {
        try {
          return JSON.parse(text.slice(objectStart, i + 1));
        } catch {
          return null;
        }
      }
    }
  }

  return null;
}

function extractPrerenderedState(document) {
  const scripts = document.querySelectorAll('script:not([src])');
  for (const script of scripts) {
    const text = script.textContent || '';
    if (!text.includes('__PRERENDERED_STATE__')) continue;
    const state = extractPrerenderedStateFromScriptText(text);
    if (state) return state;
  }

  return null;
}

function olxParamValue(params, key) {
  if (!Array.isArray(params)) return null;
  const item = params.find((p) => p.key === key || p.name === key);
  if (!item) return null;
  return item.value?.label || item.value?.key || item.value || null;
}

function olxSalaryText(salary, params) {
  if (salary?.from != null || salary?.to != null) {
    const from = salary.from;
    const to = salary.to;
    const currency = (salary.currencyCode || salary.currency || 'PLN').toUpperCase();
    const period = salary.period === 'hourly' || salary.type === 'hourly' ? 'h' : 'mies.';
    if (from != null && to != null && from !== to) return `${from}–${to} ${currency}/${period}`;
    return `${from ?? to} ${currency}/${period}`;
  }

  const salaryParam = Array.isArray(params)
    ? params.find((p) => p.key === 'salary' || p.name === 'salary')
    : null;
  const value = salaryParam?.value;
  if (value?.from != null || value?.to != null) {
    const from = value.from;
    const to = value.to;
    const currency = (value.currency || 'PLN').toUpperCase();
    const period = value.type === 'hourly' ? 'h' : 'mies.';
    if (from != null && to != null && from !== to) return `${from}–${to} ${currency}/${period}`;
    return `${from ?? to} ${currency}/${period}`;
  }

  const paramSalary = olxParamValue(params, 'salary');
  return paramSalary || 'Nie podano';
}

function normalizeOlxAd(ad) {
  const url = ad.url?.startsWith('http')
    ? ad.url
    : ad.url
      ? `https://www.olx.pl${ad.url}`
      : ad.urlPath
        ? `https://www.olx.pl${ad.urlPath}`
        : null;

  return {
    platform: 'olx',
    id: ad.id,
    slug: String(ad.id),
    guid: String(ad.id),
    title: ad.title || 'Brak tytułu',
    companyName: ad.employer?.companyName || ad.user?.company_name || ad.user?.name || 'Brak danych',
    companyUrl: ad.employer?.slug ? `https://${ad.employer.slug}.olx.pl` : null,
    city: ad.location?.cityName || ad.location?.city?.name || null,
    district: ad.location?.districtName || null,
    body: ad.description || '',
    applyUrl: ad.applyUrl || ad.external_url || ad.externalUrl || null,
    salary: olxSalaryText(ad.salary, ad.params),
    contractType: olxParamValue(ad.params, 'agreement') || olxParamValue(ad.params, 'type'),
    experienceLevel: olxParamValue(ad.params, 'experience'),
    workplaceType: olxParamValue(ad.params, 'workplace'),
    workingTime: olxParamValue(ad.params, 'type') || olxParamValue(ad.params, 'availability'),
    requiredSkills: [],
    niceToHaveSkills: [],
    languages: [],
    category: ad.category?.type || ad.category?.name || null,
    publishedAt: ad.createdTime || ad.created_time || ad.lastRefreshTime || null,
    expiredAt: ad.validToTime || ad.valid_to || null,
    remoteInterview: olxParamValue(ad.params, 'remote_recruitment') === 'tak',
    url,
    employmentTypes: [],
    employmentTypesText: olxSalaryText(ad.salary, ad.params),
    params: (ad.params || ad.parameters || []).map((p) => ({
      key: p.key || p.name,
      label: p.value?.label || p.value?.key || p.value,
    })),
  };
}

function parseOlxOffersFromState(state, document) {
  if (state?.jobAd?.job) {
    return [normalizeOlxAd(state.jobAd.job)];
  }

  const fromState = state?.listing?.listing?.ads?.length
    ? state.listing.listing.ads.map(normalizeOlxAd)
    : [];
  const fromDom = parseOlxOffersFromDom(document);

  if (fromState.length || fromDom.length) {
    return dedupeOlxOffers([...fromState, ...fromDom]);
  }

  return [];
}

function parseOlxOffersFromPage(document) {
  const state = extractPrerenderedState(document);
  if (state) return parseOlxOffersFromState(state, document);
  return parseOlxOffersFromDom(document);
}

async function fetchOlxPageState() {
  try {
    const response = await chrome.runtime.sendMessage({ type: 'GET_OLX_STATE' });
    return response?.state || null;
  } catch {
    return null;
  }
}

async function parseOlxOffersFromPageAsync(document) {
  const state = await fetchOlxPageState();
  if (state) return parseOlxOffersFromState(state, document);
  return parseOlxOffersFromDom(document);
}

async function parseOlxJobFromDetailPageAsync(document) {
  const state = await fetchOlxPageState();
  if (state?.jobAd?.job) return normalizeOlxAd(state.jobAd.job);
  return parseOlxJobFromDetailPage(document);
}

function dedupeOlxOffers(offers) {
  const seen = new Set();
  return offers.filter((offer) => {
    const key = String(offer.id || offer.slug || offer.url || '');
    if (!key || seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

function parseOlxOffersFromDom(document) {
  const cards = document.querySelectorAll('[data-testid="l-card"], [data-cy="l-card"]');
  const offers = [];
  const seen = new Set();

  for (const card of cards) {
    const id = card.getAttribute('id');
    const link = card.querySelector('a[href*="/oferta/praca/"]');
    const href = link?.getAttribute('href') || '';
    const title = card.querySelector('h4, h3, h6')?.textContent?.trim() || 'Brak tytułu';
    const key = id || href;
    if (!key || seen.has(key)) continue;
    seen.add(key);

    offers.push({
      platform: 'olx',
      id: id ? Number(id) || id : null,
      slug: id ? String(id) : href,
      guid: id ? String(id) : href,
      title,
      companyName: 'Brak danych',
      url: href.startsWith('http') ? href : `https://www.olx.pl${href}`,
      requiredSkills: [],
      niceToHaveSkills: [],
      employmentTypes: [],
    });
  }

  return offers;
}

function parseOlxJobFromDetailPage(document) {
  const state = extractPrerenderedState(document);
  if (state?.jobAd?.job) return normalizeOlxAd(state.jobAd.job);
  return null;
}

function getOlxListPagination(state, document, pageUrl) {
  const url = new URL(pageUrl);
  let currentPage = parseInt(url.searchParams.get('page') || '1', 10);
  const listing = state?.listing?.listing || state?.listing;
  const pag = listing?.pagination || listing?.pager;
  if (pag?.page) currentPage = Number(pag.page) || currentPage;
  const totalPages = pag?.totalPages || pag?.pagesCount || pag?.lastPage || null;

  const nextEl = document.querySelector(
    'a[data-testid="pagination-forward"], a[data-cy="pagination-forward"], a[rel="next"]'
  );
  const nextHref = nextEl?.href || nextEl?.closest('a')?.href;
  if (nextHref && nextHref.startsWith('http') && !nextEl?.hasAttribute?.('disabled')) {
    return { hasNext: true, nextUrl: nextHref, currentPage, totalPages };
  }

  const nextPage = currentPage + 1;
  url.searchParams.set('page', String(nextPage));
  return { hasNext: true, nextUrl: url.href, currentPage, totalPages };
}
