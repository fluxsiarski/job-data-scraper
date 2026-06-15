function parseListOffers(document, pageUrl) {
  const site = detectSite(pageUrl || location.href);
  if (!site) return { offers: [], site: null };

  if (site.platform === 'olx') {
    return { offers: parseOlxOffersFromPage(document), site };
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

  const { offers } = parseListOffers(document, pageUrl || location.href);
  return { pageType: 'list', siteId: site.id, count: offers.length };
}

chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  if (message.type === 'GET_LIST_OFFERS') {
    parseListOffersAsync(document, location.href).then(({ offers, site }) => {
      sendResponse({ offers, count: offers.length, siteId: site?.id, pageUrl: location.href });
    });
    return true;
  }

  if (message.type === 'GET_PAGE_TYPE') {
    const info = getPageInfo(location.href);
    sendResponse(info);
    return false;
  }

  return false;
});
