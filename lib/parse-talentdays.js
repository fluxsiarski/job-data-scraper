const TALENTDAYS_HOST = 'https://talentdays.pl';
const LIST_API = `${TALENTDAYS_HOST}/api/rpc/jobOffers/list`;

const CITY_SLUGS = new Set([
  'wroclaw', 'warszawa', 'krakow', 'poznan', 'gdansk', 'katowice', 'lodz',
  'lublin', 'szczecin', 'bydgoszcz', 'bialystok', 'rzeszow', 'torun',
  'kielce', 'olsztyn', 'opole', 'gorzow-wielkopolski',
]);

const CATEGORY_SLUGS = new Set([
  'it', 'marketing', 'finanse', 'inzynieria', 'hr', 'design', 'logistyka',
  'sprzedaz', 'consulting', 'praca-biurowa', 'obsluga-klienta', 'zdrowie',
  'prawo', 'zarzadzanie', 'media', 'sektor-publiczny', 'turystyka', 'inne',
]);

const JOB_TYPE_SLUGS = new Set(['praktyka-staz', 'praca', 'praca-staz']);

function buildTalentdaysUrl(slug) {
  if (!slug) return null;
  if (String(slug).startsWith('http')) return slug;
  return `${TALENTDAYS_HOST}/praca-i-staz/${slug}`;
}

function formatTalentdaysSalary(wages) {
  if (!wages) return null;
  const items = Array.isArray(wages) ? wages : [wages];
  const w = items.find((item) => item?.min || item?.max) || items[0];
  if (!w) return null;

  const currency = w.currency || 'PLN';
  const gross = w.gross ? ' brutto' : '';
  const period = w.period === 'MONTHLY' ? ' / mies.' : w.period === 'HOURLY' ? ' / godz.' : '';

  if (w.min && w.max) return `${w.min}–${w.max} ${currency}${gross}${period}`;
  if (w.min) return `od ${w.min} ${currency}${gross}${period}`;
  if (w.max) return `do ${w.max} ${currency}${gross}${period}`;
  return null;
}

function mapWorkplace(workplace) {
  if (!Array.isArray(workplace) || !workplace.length) return null;
  const labels = {
    REMOTE: 'Zdalnie',
    OFFICE: 'Stacjonarnie',
    HYBRID: 'Hybrydowo',
  };
  return workplace.map((w) => labels[w] || w).join(', ');
}

function mapContractType(wages) {
  const w = Array.isArray(wages) ? wages[0] : wages;
  const labels = {
    EMPLOYMENT: 'Umowa o pracę',
    B2B: 'B2B',
    COMMISSION: 'Prowizja',
    WORK: 'Praca',
    OTHER: 'Inne',
  };
  return labels[w?.type] || w?.type || null;
}

function mapExperience(experience) {
  const labels = {
    ZERO: '0 lat',
    ONE_TO_TWO: '1–2 lata',
    MORE_THAN_TWO: '2+ lata',
  };
  return labels[experience] || experience || null;
}

function normalizeTalentdaysListItem(item) {
  if (!item?.slug) return null;

  const salaryText = formatTalentdaysSalary(item.wages);

  return {
    platform: 'talentdays',
    id: item.id || item.slug,
    slug: item.slug,
    guid: item.id || item.slug,
    title: item.position || 'Brak tytułu',
    companyName: item.employer?.name || 'Brak danych',
    companyUrl: item.employer?.slug ? `${TALENTDAYS_HOST}/pracodawca/${item.employer.slug}` : null,
    city: item.city?.name || null,
    locations: item.city?.name ? [item.city.name] : [],
    body: item.summary || '',
    url: buildTalentdaysUrl(item.slug),
    applyUrl: item.application?.url || item.application?.email || null,
    salary: salaryText,
    employmentTypesText: salaryText || 'Nie podano',
    workplaceType: mapWorkplace(item.workplace),
    workingTime: item.jobType === 'INTERNSHIP' ? 'Staż / praktyka' : item.jobType === 'WORK' ? 'Praca' : null,
    experienceLevel: mapExperience(item.experience),
    contractType: null,
    requiredSkills: [],
    niceToHaveSkills: [],
    category: item.category?.name || null,
    publishedAt: null,
    expiredAt: null,
    employmentTypes: [],
  };
}

function normalizeTalentdaysDetail(detail) {
  if (!detail) return null;

  const salaryText = formatTalentdaysSalary(detail.wages);
  const apply = detail.application || {};

  return {
    platform: 'talentdays',
    id: detail.id || detail.slug,
    slug: detail.slug,
    guid: detail.id || detail.slug,
    title: detail.position || 'Brak tytułu',
    companyName: detail.employer?.name || 'Brak danych',
    companyUrl: detail.employer?.slug ? `${TALENTDAYS_HOST}/pracodawca/${detail.employer.slug}` : null,
    city: detail.city?.name || null,
    locations: detail.city?.name ? [detail.city.name] : [],
    body: detail.content || detail.summary || '',
    url: buildTalentdaysUrl(detail.slug),
    applyUrl: apply.url || apply.email || null,
    salary: salaryText,
    employmentTypesText: salaryText || 'Nie podano',
    workplaceType: mapWorkplace(detail.workplace),
    workingTime: detail.jobType === 'INTERNSHIP' ? 'Staż / praktyka' : detail.jobType === 'WORK' ? 'Praca' : null,
    experienceLevel: mapExperience(detail.experience),
    contractType: mapContractType(detail.wages),
    requiredSkills: [],
    niceToHaveSkills: [],
    category: detail.category?.name || detail.major?.name || null,
    publishedAt: null,
    expiredAt: detail.expirationDate || null,
    employmentTypes: detail.wages || [],
  };
}

function parseTalentdaysFiltersFromPath(pathname) {
  const parts = pathname.replace(/^\/oferty-pracy-i-stazy\/?/, '').split('/').filter(Boolean);
  const citySlugs = [];
  const categorySlugs = [];
  let jobTypeSlug = null;

  for (const part of parts) {
    if (CITY_SLUGS.has(part)) citySlugs.push(part);
    else if (JOB_TYPE_SLUGS.has(part)) jobTypeSlug = part;
    else if (CATEGORY_SLUGS.has(part)) categorySlugs.push(part);
  }

  const json = { perPage: 20, cursor: null };
  if (citySlugs.length) json.citySlugs = citySlugs;
  if (categorySlugs.length) json.categorySlugs = categorySlugs;
  if (jobTypeSlug) json.jobTypeSlug = jobTypeSlug;
  return json;
}

function extractTalentdaysFiltersFromPage(document) {
  const el = document.getElementById('__NEXT_DATA__');
  if (!el?.textContent) return null;
  try {
    const next = JSON.parse(el.textContent);
    return next?.props?.pageProps?.filters || null;
  } catch {
    return null;
  }
}

function buildTalentdaysListRequest(pageUrl, document) {
  const pathFilters = parseTalentdaysFiltersFromPath(new URL(pageUrl).pathname);
  const pageFilters = extractTalentdaysFiltersFromPage(document);

  if (pageFilters && typeof pageFilters === 'object') {
    return {
      perPage: 20,
      cursor: null,
      citySlugs: pageFilters.citySlugs || pathFilters.citySlugs,
      categorySlugs: pageFilters.categorySlugs || pathFilters.categorySlugs,
      jobTypeSlug: pageFilters.jobTypeSlug || pathFilters.jobTypeSlug,
      search: pageFilters.search || undefined,
      employerSlug: pageFilters.employerSlug || undefined,
    };
  }

  return pathFilters;
}

async function fetchTalentdaysListOffers(pageUrl, document) {
  const body = { json: buildTalentdaysListRequest(pageUrl, document) };
  const response = await fetch(LIST_API, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    credentials: 'include',
    body: JSON.stringify(body),
  });

  if (!response.ok) {
    throw new Error(`Talentdays API ${response.status}`);
  }

  const payload = await response.json();
  const root = payload?.json || payload;
  return {
    offers: (root?.data || []).map(normalizeTalentdaysListItem).filter(Boolean),
    nextCursor: root?.nextCursor ?? root?.meta?.nextCursor ?? null,
    hasMore: root?.hasMore ?? Boolean(root?.nextCursor),
  };
}

async function collectAllTalentdaysOffers(pageUrl, document, maxBatches = 100) {
  const baseRequest = buildTalentdaysListRequest(pageUrl, document);
  let cursor = null;
  let all = [];
  const seen = new Set();

  for (let batch = 0; batch < maxBatches; batch += 1) {
    const response = await fetch(LIST_API, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'include',
      body: JSON.stringify({ json: { ...baseRequest, cursor } }),
    });
    if (!response.ok) throw new Error(`Talentdays API ${response.status}`);

    const payload = await response.json();
    const root = payload?.json || payload;
    const batchOffers = (root?.data || []).map(normalizeTalentdaysListItem).filter(Boolean);
    if (!batchOffers.length) break;

    for (const offer of batchOffers) {
      const key = offer.id || offer.slug;
      if (!key || seen.has(key)) continue;
      seen.add(key);
      all.push(offer);
    }
    if (all.length >= 500) break;

    const nextCursor = root?.nextCursor ?? root?.meta?.nextCursor ?? null;
    const hasMore = root?.hasMore ?? Boolean(nextCursor);
    if (!hasMore || !nextCursor) break;
    cursor = nextCursor;
    await new Promise((r) => setTimeout(r, 400));
  }

  return all;
}

function parseTalentdaysOffersFromDom(document) {
  const links = document.querySelectorAll('a[href*="/praca-i-staz/"]');
  const offers = [];
  const seen = new Set();

  for (const link of links) {
    const href = link.getAttribute('href') || '';
    const match = href.match(/\/praca-i-staz\/([^/?#]+)/);
    if (!match) continue;
    const slug = match[1];
    if (seen.has(slug)) continue;
    seen.add(slug);

    const card = link.closest('article, li, div') || link;
    offers.push({
      platform: 'talentdays',
      id: slug,
      slug,
      guid: slug,
      title: card.querySelector('h2, h3, h4')?.textContent?.trim() || link.textContent?.trim() || 'Brak tytułu',
      companyName: card.querySelector('[class*="employer"], [class*="company"]')?.textContent?.trim() || 'Brak danych',
      url: buildTalentdaysUrl(slug),
      body: '',
      requiredSkills: [],
      niceToHaveSkills: [],
      employmentTypes: [],
      employmentTypesText: 'Nie podano',
    });
  }

  return offers;
}

function parseTalentdaysOffersFromPage(document, pageUrl) {
  return parseTalentdaysOffersFromDom(document);
}

async function parseTalentdaysOffersFromPageAsync(document, pageUrl) {
  try {
    const result = await fetchTalentdaysListOffers(pageUrl || location.href, document);
    const offers = result?.offers || result;
    if (offers.length) return offers;
  } catch (err) {
    console.warn('Talentdays API list failed:', err.message);
  }
  return parseTalentdaysOffersFromDom(document);
}

function countTalentdaysListOffers(document, pageUrl) {
  const domCount = document.querySelectorAll('a[href*="/praca-i-staz/"]').length;
  if (domCount > 0) return domCount;
  return 0;
}

function parseTalentdaysDetailFromNextData(state) {
  const raw = state?.props?.pageProps?.stringifiedJobOffer;
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw);
    return normalizeTalentdaysDetail(parsed?.json || parsed);
  } catch {
    return null;
  }
}

function parseTalentdaysDetailFromHtml(html) {
  const match = html.match(/<script id="__NEXT_DATA__" type="application\/json">([\s\S]*?)<\/script>/);
  if (!match) return null;
  try {
    const state = JSON.parse(match[1]);
    return parseTalentdaysDetailFromNextData(state);
  } catch {
    return null;
  }
}

function parseTalentdaysJobFromDetailPage(document) {
  const el = document.getElementById('__NEXT_DATA__');
  if (el?.textContent) {
    try {
      const detail = parseTalentdaysDetailFromNextData(JSON.parse(el.textContent));
      if (detail) return detail;
    } catch {
      /* fall through */
    }
  }

  const slugMatch = location.pathname.match(/\/praca-i-staz\/([^/?#]+)/);
  if (!slugMatch) return null;

  return {
    platform: 'talentdays',
    id: slugMatch[1],
    slug: slugMatch[1],
    guid: slugMatch[1],
    title: document.querySelector('h1')?.textContent?.trim() || document.title,
    companyName: document.querySelector('[class*="employer"], [class*="company"]')?.textContent?.trim() || 'Brak danych',
    url: location.href,
    body: document.querySelector('main')?.innerHTML || '',
    requiredSkills: [],
    niceToHaveSkills: [],
    employmentTypes: [],
  };
}
