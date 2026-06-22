const PRACUJ_HOST = 'https://www.pracuj.pl';
const OFFER_ID_PATTERN = /,oferta,(\d+)/;

function extractNextData(document) {
  const el = document.getElementById('__NEXT_DATA__');
  if (el?.textContent) {
    try {
      return JSON.parse(el.textContent);
    } catch {
      return null;
    }
  }

  const scripts = document.querySelectorAll('script:not([src])');
  for (const script of scripts) {
    const text = script.textContent || '';
    const match = text.match(/<script id="__NEXT_DATA__"[^>]*>([\s\S]*?)<\/script>/);
    if (match) {
      try {
        return JSON.parse(match[1]);
      } catch {
        continue;
      }
    }
    if (text.includes('__NEXT_DATA__')) {
      const idx = text.indexOf('__NEXT_DATA__');
      const jsonStart = text.indexOf('{', idx);
      if (jsonStart === -1) continue;
      let depth = 0;
      for (let i = jsonStart; i < text.length; i += 1) {
        const ch = text[i];
        if (ch === '{') depth += 1;
        else if (ch === '}') {
          depth -= 1;
          if (depth === 0) {
            try {
              return JSON.parse(text.slice(jsonStart, i + 1));
            } catch {
              break;
            }
          }
        }
      }
    }
  }

  return null;
}

function parseNextDataFromHtml(html) {
  const match = html.match(/<script id="__NEXT_DATA__" type="application\/json">([\s\S]*?)<\/script>/);
  if (!match) return null;
  try {
    return JSON.parse(match[1]);
  } catch {
    return null;
  }
}

function extractOfferIdFromUrl(url) {
  if (!url) return null;
  const match = String(url).match(OFFER_ID_PATTERN);
  return match ? match[1] : null;
}

function titleFromPracujUrl(url) {
  try {
    const match = new URL(url).pathname.match(/\/praca\/(.+),oferta,/);
    if (!match) return null;
    return decodeURIComponent(match[1]).replace(/-/g, ' ').replace(/\s+/g, ' ').trim() || null;
  } catch {
    return null;
  }
}

function getSalaryText(item) {
  if (!item) return null;
  const salary = item.salary ?? item.salaryDisplayText;
  if (!salary) return null;
  if (typeof salary === 'string') return salary;
  if (typeof salary === 'object') return salary.displayText || null;
  return null;
}

function getCompanyInfo(group) {
  const company = group?.company || {};
  return {
    name: company.name || group?.companyName || group?.employerName || null,
    url: buildPracujUrl(company.url || company.profileUrl || group?.companyUrl || group?.employerUrl),
    id: company.id || group?.companyId || null,
  };
}

function buildPracujBody(detail) {
  if (!detail) return '';

  if (detail.descriptionText) return detail.descriptionText;
  if (detail.description) return detail.description;
  if (detail.descriptionHtml) return detail.descriptionHtml;

  const sections = detail.descriptionSections || detail.sections || [];
  const sectionText = sections
    .map((s) => {
      const title = s.title || s.type || '';
      const body = s.plainText || (Array.isArray(s.elements) ? s.elements.join('\n') : '');
      return title ? `${title}\n${body}` : body;
    })
    .filter(Boolean)
    .join('\n\n');
  if (sectionText) return sectionText;

  const parts = [];
  if (detail.responsibilities?.length) {
    parts.push(`Obowiązki:\n${detail.responsibilities.join('\n')}`);
  }
  if (detail.requirements?.length) {
    parts.push(`Wymagania:\n${detail.requirements.join('\n')}`);
  }
  if (detail.benefits?.length) {
    parts.push(`Benefity:\n${detail.benefits.join('\n')}`);
  }
  if (detail.aiSummary) parts.push(detail.aiSummary);

  return parts.join('\n\n') || detail.descriptionSnippet || '';
}

function getGroupedOffers(state) {
  const data = state?.props?.pageProps?.data || state?.props?.pageProps || {};
  const direct =
    data?.jobOffers?.groupedOffers ||
    data?.groupedOffers ||
    data?.jobOffers?.offers ||
    data?.offers ||
    null;
  if (direct?.length) return direct;

  const pageProps = state?.props?.pageProps;
  if (!pageProps) return [];

  const stack = [pageProps];
  const seen = new Set();
  while (stack.length) {
    const node = stack.pop();
    if (!node || typeof node !== 'object' || seen.has(node)) continue;
    seen.add(node);
    if (Array.isArray(node.groupedOffers) && node.groupedOffers.length) return node.groupedOffers;
    for (const value of Object.values(node)) {
      if (value && typeof value === 'object') stack.push(value);
    }
  }

  return [];
}

function getPracujDetailFromState(state) {
  const data = state?.props?.pageProps?.data || state?.props?.pageProps || {};
  return (
    data?.jobOffer ||
    data?.offer ||
    data?.jobOfferDetails ||
    data?.offerDetails ||
    data?.jobOfferDetail ||
    data?.offerDetail ||
    data?.details ||
    null
  );
}

function joinList(value) {
  if (!value) return null;
  if (Array.isArray(value)) return value.filter(Boolean).join(', ') || null;
  return String(value);
}

function buildPracujUrl(href) {
  if (!href) return null;
  if (href.startsWith('http')) return href;
  return `${PRACUJ_HOST}${href.startsWith('/') ? href : `/${href}`}`;
}

function normalizePracujListItem(group) {
  const subOffers = group?.offers || [];
  const first = subOffers[0] || {};
  const href =
    group?.url ||
    first?.url ||
    first?.offerUrl ||
    group?.offerUrl ||
    group?.primaryLocation?.url ||
    null;
  const url = buildPracujUrl(href);
  const numericId =
    extractOfferIdFromUrl(url) ||
    String(
      group?.partitionId ||
        first?.partitionId ||
        group?.offerId ||
        first?.offerId ||
        first?.jobOfferId ||
        ''
    );

  if (!numericId) return null;

  const company = getCompanyInfo(group);
  const locations = group?.locations?.length
    ? group.locations
    : subOffers;
  const workplaces = locations
    .map((o) => o.displayWorkplace || o.displayAddress || o.workplace || o.city)
    .filter(Boolean);
  const salaryText = getSalaryText(group) || getSalaryText(first);
  const title =
    group?.title ||
    group?.jobTitle ||
    first?.title ||
    first?.jobTitle ||
    titleFromPracujUrl(url) ||
    'Brak tytułu';

  return {
    platform: 'pracuj',
    id: numericId,
    slug: numericId,
    guid: group?.id || group?.groupId || first?.partitionId || numericId,
    title,
    companyName: company.name || 'Brak danych',
    companyUrl: company.url,
    companyId: company.id,
    city: workplaces[0] || group?.primaryLocation?.displayWorkplace || group?.displayWorkplace || null,
    locations: workplaces,
    body: buildPracujBody(group) || group?.descriptionSnippet || group?.description || '',
    applyUrl: buildPracujUrl(group?.applyUrl || first?.applyUrl || group?.atsFormUrl),
    salary: salaryText,
    employmentTypesText: salaryText || 'Nie podano',
    workplaceType: joinList(group?.workModes),
    workingTime: joinList(group?.workSchedules),
    contractType: joinList(group?.typesOfContract || group?.contractTypes),
    experienceLevel: joinList(group?.positionLevels),
    requiredSkills: group?.technologiesExpected || group?.technologies || [],
    niceToHaveSkills: group?.technologiesOptional || [],
    languages: [],
    publishedAt: group?.publishedAt || group?.postedAt || group?.publicationDate || null,
    expiredAt: group?.expiresAt || group?.expirationDate || null,
    url,
    employmentTypes: group?.salaries || [],
  };
}

function normalizePracujDetail(detail) {
  if (!detail) return null;

  const url = buildPracujUrl(
    detail.url || detail.offerUrl || detail.primaryLocation?.url || detail.locations?.[0]?.url
  );
  const numericId =
    extractOfferIdFromUrl(url) ||
    String(detail.partitionId || detail.offerId || detail.id || '');
  const company = getCompanyInfo(detail);
  const salaryText = getSalaryText(detail);
  const workplaces = (detail.locations || detail.workplaces || detail.offers || [])
    .map((w) => w.displayAddress || w.displayWorkplace || w.city)
    .filter(Boolean);

  return {
    platform: 'pracuj',
    id: numericId,
    slug: numericId,
    guid: detail.id || detail.groupId || detail.partitionId || numericId,
    title:
      detail.title ||
      detail.jobTitle ||
      titleFromPracujUrl(url) ||
      'Brak tytułu',
    companyName: company.name || 'Brak danych',
    companyUrl: company.url,
    companyId: company.id,
    city: workplaces[0] || detail.primaryLocation?.displayWorkplace || detail.displayWorkplace || null,
    locations: workplaces,
    body: buildPracujBody(detail),
    applyUrl: buildPracujUrl(detail.applyUrl || detail.atsFormUrl),
    salary: salaryText,
    employmentTypesText: salaryText || 'Nie podano',
    workplaceType: joinList(detail.workModes),
    workingTime: joinList(detail.workSchedules),
    contractType: joinList(detail.typesOfContract || detail.contractTypes),
    experienceLevel: joinList(detail.positionLevels),
    requiredSkills:
      detail.technologiesExpected ||
      detail.technologies ||
      detail.requiredSkills ||
      [],
    niceToHaveSkills: detail.technologiesOptional || detail.optionalSkills || [],
    languages: [],
    publishedAt: detail.publishedAt || detail.postedAt || detail.firstPublishedAt || null,
    expiredAt: detail.expiresAt || detail.expirationDate || null,
    url,
    employmentTypes: detail.salaries || [],
  };
}

function parsePracujOffersFromState(state, document) {
  const grouped = getGroupedOffers(state);
  const fromState = grouped?.length
    ? dedupePracujOffers(grouped.map(normalizePracujListItem).filter(Boolean))
    : [];
  const fromDom = parsePracujOffersFromDom(document);

  if (fromState.length || fromDom.length) {
    return dedupePracujOffers([...fromState, ...fromDom]);
  }

  const detail = getPracujDetailFromState(state);
  if (detail) {
    const normalized = normalizePracujDetail(detail);
    return normalized ? [normalized] : [];
  }

  return [];
}

function parsePracujOffersFromPage(document) {
  const state = extractNextData(document);
  if (state) return parsePracujOffersFromState(state, document);
  return parsePracujOffersFromDom(document);
}

async function fetchPracujPageState() {
  try {
    const response = await chrome.runtime.sendMessage({ type: 'GET_PRACUJ_STATE' });
    return response?.state || null;
  } catch {
    return null;
  }
}

async function parsePracujOffersFromPageAsync(document) {
  const injected = await fetchPracujPageState();
  if (injected) return parsePracujOffersFromState(injected, document);
  return parsePracujOffersFromPage(document);
}

function parsePracujOffersFromDom(document) {
  const links = document.querySelectorAll('a[href*=",oferta,"]');
  const offers = [];
  const seen = new Set();

  for (const link of links) {
    const href = link.getAttribute('href') || '';
    const id = extractOfferIdFromUrl(href);
    if (!id || seen.has(id)) continue;
    seen.add(id);

    const card = link.closest('article, li, [data-test], [data-testid], div') || link;
    const offerUrl = buildPracujUrl(href);
    const title =
      card.querySelector('[data-testid*="title"], [data-test*="title"]')?.textContent?.trim() ||
      card.querySelector('h2, h3, h4, [role="heading"]')?.textContent?.trim() ||
      link.getAttribute('aria-label')?.trim() ||
      link.textContent?.trim() ||
      titleFromPracujUrl(offerUrl) ||
      'Brak tytułu';
    const companyEl = card.querySelector(
      '[data-testid*="company"], [data-test*="company"], [class*="company"], [class*="Company"]'
    );

    offers.push({
      platform: 'pracuj',
      id,
      slug: id,
      guid: id,
      title,
      companyName: companyEl?.textContent?.trim() || 'Brak danych',
      url: offerUrl,
      requiredSkills: [],
      niceToHaveSkills: [],
      employmentTypes: [],
      employmentTypesText: 'Nie podano',
    });
  }

  return offers;
}

function dedupePracujOffers(offers) {
  const seen = new Set();
  return offers.filter((offer) => {
    const key = offer.id || offer.slug || offer.url;
    if (!key || seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

function countPracujListOffers(document) {
  const state = extractNextData(document);
  const grouped = getGroupedOffers(state);
  if (grouped?.length) return dedupePracujOffers(grouped.map(normalizePracujListItem).filter(Boolean)).length;

  return document.querySelectorAll('a[href*=",oferta,"]').length;
}

function parsePracujJobFromDetailPage(document) {
  const state = extractNextData(document);
  const detail = getPracujDetailFromState(state);
  if (detail) return normalizePracujDetail(detail);

  const url = window.location.href;
  const id = extractOfferIdFromUrl(url);
  if (!id) return null;

  return {
    platform: 'pracuj',
    id,
    slug: id,
    guid: id,
    title: document.querySelector('h1')?.textContent?.trim() || document.title,
    companyName: document.querySelector('[class*="company"], [class*="Company"]')?.textContent?.trim() || 'Brak danych',
    url,
    requiredSkills: [],
    niceToHaveSkills: [],
    employmentTypes: [],
  };
}

async function parsePracujJobFromDetailPageAsync(document) {
  const injected = await fetchPracujPageState();
  if (injected) {
    const detail = getPracujDetailFromState(injected);
    if (detail) return normalizePracujDetail(detail);
  }
  return parsePracujJobFromDetailPage(document);
}

function parsePracujDetailFromHtml(html) {
  const state = parseNextDataFromHtml(html);
  const detail = getPracujDetailFromState(state);
  return detail ? normalizePracujDetail(detail) : null;
}

function getPracujListPagination(state, document, pageUrl) {
  const url = new URL(pageUrl);
  let currentPage = parseInt(url.searchParams.get('pn') || '1', 10);
  const data = state?.props?.pageProps?.data || {};
  const pag = data.pagination || data.jobOffers?.pagination || data.paging || {};
  if (pag.pageNumber) currentPage = Number(pag.pageNumber) || currentPage;
  if (pag.currentPage) currentPage = Number(pag.currentPage) || currentPage;
  const totalPages = pag.totalPages || pag.pageCount || pag.pagesCount || null;

  const nextEl = document.querySelector(
    'a[data-test="pages-next"], a[rel="next"], a[aria-label*="Następna"], button[aria-label*="Następna"]'
  );
  const nextHref = nextEl?.href || nextEl?.getAttribute?.('href');
  if (nextHref) {
    const nextUrl = nextHref.startsWith('http') ? nextHref : `${url.origin}${nextHref}`;
    return { hasNext: true, nextUrl, currentPage, totalPages };
  }

  const nextPage = currentPage + 1;
  url.searchParams.set('pn', String(nextPage));
  return { hasNext: true, nextUrl: url.href, currentPage, totalPages };
}
