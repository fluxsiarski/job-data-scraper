function unescapeRscPayload(text) {
  return text.replace(/\\"/g, '"').replace(/\\\\/g, '\\');
}

function extractBracketedArray(text, startIndex) {
  let depth = 0;
  for (let i = startIndex; i < text.length; i++) {
    const ch = text[i];
    if (ch === '[') depth += 1;
    else if (ch === ']') {
      depth -= 1;
      if (depth === 0) {
        return text.slice(startIndex, i + 1);
      }
    }
  }
  return null;
}

function parseOffersFromRscPayload(combinedText) {
  const unescaped = unescapeRscPayload(combinedText);
  const dataMarker = '"data":[';
  let searchFrom = 0;
  const candidates = [];

  while (searchFrom < unescaped.length) {
    const idx = unescaped.indexOf(dataMarker, searchFrom);
    if (idx === -1) break;

    const arrStart = idx + '"data":'.length;
    const arrJson = extractBracketedArray(unescaped, arrStart);
    searchFrom = arrStart + 1;

    if (!arrJson || !arrJson.includes('"guid"')) continue;

    try {
      const parsed = JSON.parse(arrJson);
      if (Array.isArray(parsed) && parsed.length > 0 && parsed[0].slug) {
        candidates.push(parsed);
      }
    } catch {
      // try next occurrence
    }
  }

  if (candidates.length === 0) return [];

  candidates.sort((a, b) => b.length - a.length);
  return candidates[0];
}

function collectRscScriptText(document) {
  const scripts = document.querySelectorAll('script');
  let combined = '';

  for (const script of scripts) {
    const text = script.textContent || '';
    if (text.includes('self.__next_f.push')) {
      combined += text;
    }
  }

  return combined;
}

function parseOffersFromPage(document, site) {
  const combined = collectRscScriptText(document);
  let fromRsc = [];
  if (combined) {
    fromRsc = parseOffersFromRscPayload(combined);
  }

  const fromDom = parseOffersFromDom(document, site);
  if (fromRsc.length || fromDom.length) {
    return dedupeOffers([...fromRsc, ...fromDom]);
  }

  return [];
}

function countRscListOffers(document, site) {
  const combined = collectRscScriptText(document);
  if (combined) {
    const offers = parseOffersFromRscPayload(combined);
    if (offers.length > 0) return offers.length;
  }
  return parseOffersFromDom(document, site).length;
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function scrollToLoadFullRscList(document, site) {
  const maxScrolls = 60;
  const scrollDelay = 550;
  const stableNeeded = 3;
  let lastCount = 0;
  let stable = 0;

  for (let i = 0; i < maxScrolls; i += 1) {
    const count = countRscListOffers(document, site);
    if (count === lastCount && count > 0) {
      stable += 1;
      if (stable >= stableNeeded) break;
    } else {
      stable = 0;
      lastCount = count;
    }

    const scrollHeight = Math.max(
      document.documentElement.scrollHeight,
      document.body?.scrollHeight || 0
    );
    window.scrollTo({ top: scrollHeight, left: 0, behavior: 'instant' in window ? 'instant' : 'auto' });
    await sleep(scrollDelay);
  }

  return countRscListOffers(document, site);
}

function dedupeOffers(offers) {
  const seen = new Set();
  return offers.filter((offer) => {
    const key = offer.guid || offer.slug;
    if (!key || seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

function parseOffersFromDom(document, site) {
  const linkContains = site?.detailLinkContains || '/job-offer/';
  const pattern = site?.detailPattern || /\/job-offer\/([^/?#]+)/;
  const links = document.querySelectorAll(`a[href*="${linkContains}"]`);
  const offers = [];
  const seen = new Set();

  for (const link of links) {
    const href = link.getAttribute('href') || '';
    const match = href.match(pattern);
    if (!match) continue;

    const slug = match[1];
    if (seen.has(slug)) continue;
    seen.add(slug);

    const card = link.closest('li, article, [data-testid]') || link;
    const titleEl = card.querySelector('h3, h2, [class*="title"]');
    const companyEl = card.querySelector('[class*="company"], img[alt]');

    offers.push({
      slug,
      title: titleEl?.textContent?.trim() || slug,
      companyName: companyEl?.textContent?.trim() || companyEl?.getAttribute('alt') || 'Brak danych',
      requiredSkills: [],
      niceToHaveSkills: [],
      employmentTypes: [],
    });
  }

  return offers;
}

function getSlugFromUrl(url, site) {
  try {
    const parsed = new URL(url);
    const pattern = site?.detailPattern || /\/job-offer\/([^/?#]+)/;
    const match = parsed.pathname.match(pattern);
    return match ? match[1] : null;
  } catch {
    return null;
  }
}

function parseJsonLdOffer(document) {
  const scripts = document.querySelectorAll('script[type="application/ld+json"]');
  for (const script of scripts) {
    try {
      const data = JSON.parse(script.textContent);
      const items = Array.isArray(data) ? data : [data];
      const job = items.find((item) => item['@type'] === 'JobPosting');
      if (job) return job;
    } catch {
      // continue
    }
  }
  return null;
}
