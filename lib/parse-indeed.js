const INDEED_HOST = 'https://pl.indeed.com';

function buildIndeedUrl(jobKey) {
  if (!jobKey) return null;
  return `${INDEED_HOST}/viewjob?jk=${jobKey}`;
}

function extractJsObject(html, marker) {
  const idx = html.indexOf(marker);
  if (idx === -1) return null;

  const eq = html.indexOf('=', idx);
  const start = html.indexOf('{', eq);
  if (start === -1) return null;

  let depth = 0;
  let inString = false;
  let escape = false;

  for (let i = start; i < html.length; i += 1) {
    const ch = html[i];

    if (inString) {
      if (escape) escape = false;
      else if (ch === '\\') escape = true;
      else if (ch === '"') inString = false;
      continue;
    }

    if (ch === '"') {
      inString = true;
      continue;
    }

    if (ch === '{') depth += 1;
    else if (ch === '}') {
      depth -= 1;
      if (depth === 0) {
        try {
          return JSON.parse(html.slice(start, i + 1));
        } catch {
          return null;
        }
      }
    }
  }

  return null;
}

function normalizeIndeedListItem(job) {
  const jk = job?.jobkey || job?.jobKey;
  if (!jk) return null;

  const salaryText = job.salarySnippet?.text || null;
  const workTime = Array.isArray(job.jobTypes)
    ? job.jobTypes.map((t) => t.label || t).filter(Boolean).join(', ')
    : null;

  return {
    platform: 'indeed',
    id: jk,
    slug: jk,
    guid: jk,
    title: job.title || job.displayTitle || 'Brak tytułu',
    companyName: job.company || job.truncatedCompany || 'Brak danych',
    companyUrl: job.companyOverviewLink
      ? (job.companyOverviewLink.startsWith('http') ? job.companyOverviewLink : `${INDEED_HOST}${job.companyOverviewLink}`)
      : null,
    city: job.formattedLocation || null,
    locations: job.formattedLocation ? [job.formattedLocation] : [],
    body: job.snippet || '',
    url: buildIndeedUrl(jk),
    applyUrl: null,
    salary: salaryText,
    employmentTypesText: salaryText || 'Nie podano',
    workplaceType: job.remoteLocation ? 'Zdalnie' : null,
    workingTime: workTime,
    experienceLevel: null,
    contractType: null,
    requiredSkills: [],
    niceToHaveSkills: [],
    category: null,
    publishedAt: job.pubDate ? new Date(job.pubDate).toISOString() : null,
    expiredAt: null,
    employmentTypes: [],
  };
}

function parseIndeedOffersFromMosaic(mosaic) {
  const results = mosaic?.metaData?.mosaicProviderJobCardsModel?.results || [];
  return results.map(normalizeIndeedListItem).filter(Boolean);
}

function parseIndeedOffersFromDom(document) {
  const cards = document.querySelectorAll('[data-jk]');
  const offers = [];
  const seen = new Set();

  for (const card of cards) {
    const jk = card.getAttribute('data-jk');
    if (!jk || seen.has(jk)) continue;
    seen.add(jk);

    const titleEl = card.querySelector('[data-testid="job-title"], h2.jobTitle, h2 a, h2');
    const companyEl = card.querySelector('[data-testid="company-name"], [data-testid="attribute_snippet_testid"]');
    const locationEl = card.querySelector('[data-testid="text-location"], [data-testid="job-location"]');

    offers.push({
      platform: 'indeed',
      id: jk,
      slug: jk,
      guid: jk,
      title: titleEl?.textContent?.trim() || 'Brak tytułu',
      companyName: companyEl?.textContent?.trim() || 'Brak danych',
      city: locationEl?.textContent?.trim() || null,
      url: buildIndeedUrl(jk),
      body: '',
      requiredSkills: [],
      niceToHaveSkills: [],
      employmentTypes: [],
      employmentTypesText: 'Nie podano',
    });
  }

  return offers;
}

function parseIndeedOffersFromPageState(state) {
  if (state?.blocked) return [];
  if (state?.mosaic) {
    const offers = parseIndeedOffersFromMosaic(state.mosaic);
    if (offers.length) return offers;
  }
  return [];
}

function parseIndeedOffersFromPage(document) {
  return parseIndeedOffersFromDom(document);
}

async function fetchIndeedPageState() {
  try {
    const response = await chrome.runtime.sendMessage({ type: 'GET_INDEED_STATE' });
    return response?.state || null;
  } catch {
    return null;
  }
}

async function parseIndeedOffersFromPageAsync(document) {
  const state = await fetchIndeedPageState();
  const fromState = parseIndeedOffersFromPageState(state);
  if (fromState.length) return fromState;
  return parseIndeedOffersFromDom(document);
}

function countIndeedListOffers(document) {
  const domCount = document.querySelectorAll('[data-jk]').length;
  if (domCount > 0) return domCount;
  return 0;
}

function parseJsonLdJobPosting(document) {
  const scripts = document.querySelectorAll('script[type="application/ld+json"]');
  for (const script of scripts) {
    try {
      const data = JSON.parse(script.textContent);
      const items = Array.isArray(data) ? data : [data];
      const posting = items.find((item) => item['@type'] === 'JobPosting');
      if (posting) return posting;
    } catch {
      continue;
    }
  }
  return null;
}

function normalizeIndeedDetail(initialData, jsonLd) {
  const model = initialData?.jobInfoWrapperModel?.jobInfoModel;
  const header = model?.jobInfoHeaderModel || {};
  const gqlJob = initialData?.hostQueryExecutionResult?.data?.jobData?.results?.[0]?.job;
  const jk = initialData?.jobKey || header?.jobKey || gqlJob?.key;

  if (!jk && !jsonLd) return null;

  const bodyHtml =
    model?.sanitizedJobDescription?.content ||
    gqlJob?.description?.html ||
    jsonLd?.description ||
    '';

  const salaryText =
    header?.salaryText ||
    (header?.salaryMin && header?.salaryMax
      ? `${header.salaryMin}–${header.salaryMax} ${header.salaryCurrency || 'PLN'}`
      : null);

  const applyUrl = gqlJob?.url || gqlJob?.applyUrl || null;
  const companyName =
    header?.companyName ||
    gqlJob?.employer?.name ||
    jsonLd?.hiringOrganization?.name ||
    'Brak danych';

  return {
    platform: 'indeed',
    id: jk,
    slug: jk,
    guid: jk,
    title: header?.jobTitle || gqlJob?.title || jsonLd?.title || 'Brak tytułu',
    companyName,
    companyUrl: header?.companyOverviewLink
      ? `${INDEED_HOST}${header.companyOverviewLink}`
      : null,
    city: header?.formattedLocation || gqlJob?.location?.formatted?.long || null,
    locations: header?.formattedLocation ? [header.formattedLocation] : [],
    body: bodyHtml,
    url: buildIndeedUrl(jk),
    applyUrl,
    salary: salaryText,
    employmentTypesText: salaryText || 'Nie podano',
    workplaceType: gqlJob?.attributes?.some((a) => /remote|zdal/i.test(a?.label))
      ? 'Zdalnie'
      : null,
    workingTime: gqlJob?.attributes?.map((a) => a.label).filter(Boolean).join(', ') || null,
    experienceLevel: null,
    contractType: null,
    requiredSkills: [],
    niceToHaveSkills: [],
    category: gqlJob?.occupations?.[0]?.label || null,
    publishedAt: jsonLd?.datePosted || null,
    expiredAt: jsonLd?.validThrough || null,
    employmentTypes: [],
  };
}

function parseIndeedDetailFromHtml(html) {
  const initialData = extractJsObject(html, 'window._initialData');
  if (initialData) return normalizeIndeedDetail(initialData, null);

  const mosaic = extractJsObject(html, 'mosaic-provider-jobcards');
  if (mosaic?.metaData?.mosaicProviderJobCardsModel?.results?.[0]) {
    return normalizeIndeedListItem(mosaic.metaData.mosaicProviderJobCardsModel.results[0]);
  }

  return null;
}

function parseIndeedJobFromDetailPage(document) {
  const jsonLd = parseJsonLdJobPosting(document);
  const params = new URLSearchParams(location.search);
  const jk = params.get('jk');

  if (jsonLd && jk) {
    return normalizeIndeedDetail({ jobKey: jk }, jsonLd);
  }

  if (!jk) return null;

  return {
    platform: 'indeed',
    id: jk,
    slug: jk,
    guid: jk,
    title: document.querySelector('h1, [data-testid="jobsearch-JobInfoHeader-title"]')?.textContent?.trim() || document.title,
    companyName: document.querySelector('[data-testid="inlineHeader-companyName"], [data-testid="jobsearch-CompanyInfoContainer"]')?.textContent?.trim() || 'Brak danych',
    url: buildIndeedUrl(jk),
    body: document.querySelector('#jobDescriptionText, [data-testid="jobDescriptionText"]')?.innerHTML || '',
    requiredSkills: [],
    niceToHaveSkills: [],
    employmentTypes: [],
  };
}

async function parseIndeedJobFromDetailPageAsync(document) {
  const state = await fetchIndeedPageState();
  if (state?.initial && !state.blocked) {
    const jsonLd = parseJsonLdJobPosting(document);
    const detail = normalizeIndeedDetail(state.initial, jsonLd);
    if (detail) return detail;
  }
  return parseIndeedJobFromDetailPage(document);
}

function isIndeedBlockedDocument(document) {
  return document.title.includes('Security Check') || document.title.includes('Just a moment');
}

function getIndeedListPagination(state, document, pageUrl) {
  const url = new URL(pageUrl);
  const start = parseInt(url.searchParams.get('start') || '0', 10);
  const pageSize = 10;
  const currentPage = Math.floor(start / pageSize) + 1;

  const offers = (state && parseIndeedOffersFromPageState(state)) || parseIndeedOffersFromDom(document);
  if (!offers.length && start > 0) {
    return { hasNext: false, currentPage, totalPages: null };
  }

  const nextLink = document.querySelector('a[aria-label="Next Page"], a[data-testid="pagination-page-next"]');
  if (nextLink?.href) {
    return { hasNext: true, nextUrl: nextLink.href, currentPage, totalPages: null };
  }

  if (offers.length < pageSize) {
    return { hasNext: false, currentPage, totalPages: null };
  }

  url.searchParams.set('start', String(start + pageSize));
  return { hasNext: true, nextUrl: url.href, currentPage, totalPages: null };
}
