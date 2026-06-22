function parseListOffers(document, pageUrl) {
  const site = detectSite(pageUrl || location.href);
  if (!site) return { offers: [], site: null };

  if (site.platform === 'olx') {
    return { offers: parseOlxOffersFromPage(document), site };
  }

  if (site.platform === 'pracuj') {
    return { offers: parsePracujOffersFromPage(document), site };
  }

  if (site.platform === 'talentdays') {
    return { offers: parseTalentdaysOffersFromPage(document, pageUrl), site };
  }

  if (site.platform === 'indeed') {
    return { offers: parseIndeedOffersFromPage(document), site };
  }

  return { offers: parseOffersFromPage(document, site), site };
}

async function parseListOffersAsync(document, pageUrl) {
  const site = detectSite(pageUrl || location.href);
  if (!site) return { offers: [], site: null };

  if (site.platform === 'olx') {
    const offers = await parseOlxOffersFromPageAsync(document);
    return { offers, site };
  }

  if (site.platform === 'pracuj') {
    const offers = await parsePracujOffersFromPageAsync(document);
    return { offers, site };
  }

  if (site.platform === 'talentdays') {
    const offers = await parseTalentdaysOffersFromPageAsync(document, pageUrl || location.href);
    return { offers, site };
  }

  if (site.platform === 'indeed') {
    const offers = await parseIndeedOffersFromPageAsync(document);
    return { offers, site };
  }

  if (site.platform === 'rsc') {
    await scrollToLoadFullRscList(document, site);
    const offers = parseOffersFromPage(document, site);
    return { offers, site };
  }

  return { offers: parseOffersFromPage(document, site), site };
}

function countOlxListOffers(document) {
  return document.querySelectorAll('[data-testid="l-card"], [data-cy="l-card"]').length;
}

function getPageInfo(pageUrl) {
  const site = detectSite(pageUrl || location.href);
  if (!site) return { pageType: 'unknown', siteId: null, count: 0 };

  const path = new URL(pageUrl || location.href).pathname;
  const isDetail = site.detailPattern.test(path);

  if (isDetail) {
    return { pageType: 'detail', siteId: site.id, count: 1 };
  }

  if (site.platform === 'olx') {
    const domCount = countOlxListOffers(document);
    if (domCount > 0) {
      return { pageType: 'list', siteId: site.id, count: domCount };
    }
  }

  if (site.platform === 'pracuj') {
    const domCount = countPracujListOffers(document);
    if (domCount > 0) {
      return { pageType: 'list', siteId: site.id, count: domCount };
    }
  }

  if (site.platform === 'talentdays') {
    const domCount = document.querySelectorAll('a[href*="/praca-i-staz/"]').length;
    if (domCount > 0) {
      return { pageType: 'list', siteId: site.id, count: domCount };
    }
  }

  if (site.platform === 'indeed') {
    if (isIndeedBlockedDocument(document)) {
      return { pageType: 'list', siteId: site.id, count: 0 };
    }
    const domCount = countIndeedListOffers(document);
    if (domCount > 0) {
      return { pageType: 'list', siteId: site.id, count: domCount };
    }
  }

  const { offers } = parseListOffers(document, pageUrl || location.href);
  return { pageType: 'list', siteId: site.id, count: offers.length };
}

chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  if (message.type === 'GET_LIST_OFFERS') {
    parseListOffersAsync(document, location.href).then(async ({ offers, site }) => {
      const result = {
        offers,
        count: offers.length,
        siteId: site?.id,
        pageUrl: location.href,
      };
      if (message.includePagination && site) {
        result.pagination = await getListPaginationAsync(site, document, location.href);
      }
      sendResponse(result);
    });
    return true;
  }

  if (message.type === 'COLLECT_ALL_OFFERS') {
    const site = detectSite(location.href);
    if (site?.platform === 'talentdays') {
      collectAllTalentdaysOffers(location.href, document, message.maxBatches || 100)
        .then((offers) => sendResponse({ ok: true, offers, count: offers.length, siteId: site.id }))
        .catch((err) => sendResponse({ ok: false, error: err.message }));
      return true;
    }
    sendResponse({ ok: false, error: 'Nieobsługiwany portal' });
    return false;
  }

  if (message.type === 'GET_PAGE_TYPE') {
    const info = getPageInfo(location.href);
    sendResponse(info);
    return false;
  }

  return false;
});
