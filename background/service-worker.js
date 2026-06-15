importScripts(
  '../lib/html-to-text.js',
  '../lib/skill-match.js',
  '../lib/parse-offer.js',
  '../lib/site-config.js',
  '../lib/parse-olx.js',
  '../lib/parse-offer-olx.js',
  '../lib/format-export.js',
  '../lib/download-utils.js'
);

const FETCH_DELAY_MS = 400;
const MAX_CONCURRENT = 3;

let scrapeState = {
  running: false,
  saving: false,
  total: 0,
  completed: 0,
  failed: 0,
  recent: [],
  batchLabel: '',
  siteId: null,
  lastDownload: null,
  downloadError: null,
  pendingInPopup: false,
};

let keepAlivePorts = new Set();

chrome.runtime.onConnect.addListener((port) => {
  if (port.name !== 'keepalive') return;
  keepAlivePorts.add(port);
  port.onDisconnect.addListener(() => keepAlivePorts.delete(port));
});

async function getUserSettings() {
  const [skills, download] = await Promise.all([
    new Promise((resolve) => {
      chrome.storage.sync.get(
        { skills: '', experienceLevel: 'junior', autoSave: false },
        resolve
      );
    }),
    getDownloadSettings(),
  ]);
  return { ...skills, ...download };
}

function updateProgress(extra = {}) {
  scrapeState = { ...scrapeState, ...extra };
  chrome.runtime.sendMessage({ type: 'PROGRESS', state: scrapeState }).catch(() => {});
}

function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

async function fetchRscOfferDetail(slug, site) {
  const response = await fetch(`${site.apiBase}/${encodeURIComponent(slug)}`);
  if (!response.ok) {
    throw new Error(`API ${response.status} for ${slug}`);
  }
  return response.json();
}

async function fetchOlxOfferDetail(id) {
  const response = await fetch(`https://www.olx.pl/api/v1/offers/${id}/`);
  if (!response.ok) {
    throw new Error(`OLX API ${response.status} for ${id}`);
  }
  const json = await response.json();
  return json?.data || json;
}

async function processOffer(listOffer, settings, jsonLdFallback, site) {
  if (site?.platform === 'olx' || listOffer.platform === 'olx') {
    let detail = null;
    const id = listOffer.id || listOffer.slug;
    try {
      if (id) detail = await fetchOlxOfferDetail(id);
    } catch (err) {
      console.warn('OLX API fetch failed:', err.message);
    }

    const merged = mergeOlxOffer(listOffer, detail);
    const bodyText = htmlToText(merged.bodyHtml);
    const skillMatch = matchSkills(merged.requiredSkills, settings.skills);

    return {
      companyName: merged.companyName,
      companyUrl: merged.companyUrl,
      companySize: merged.companySize,
      offer: toSlimOlxOffer(merged, bodyText, skillMatch),
    };
  }

  let detail = null;

  try {
    if (listOffer.slug) {
      detail = await fetchRscOfferDetail(listOffer.slug, site);
    }
  } catch (err) {
    console.warn('API fetch failed, using fallback:', err.message);
    if (jsonLdFallback) {
      detail = {
        title: jsonLdFallback.title,
        body: jsonLdFallback.description,
        companyName: jsonLdFallback.hiringOrganization?.name,
        employmentTypes: jsonLdFallback.baseSalary
          ? [
              {
                from: jsonLdFallback.baseSalary.value?.minValue,
                to: jsonLdFallback.baseSalary.value?.maxValue,
                currency: jsonLdFallback.baseSalary.currency,
                unit: jsonLdFallback.baseSalary.unitText,
              },
            ]
          : [],
      };
    }
  }

  const merged = mergeOffer(listOffer, detail);
  if (site) merged.url = buildOfferUrl(site, merged.slug) || merged.url;
  const bodyText = htmlToText(merged.bodyHtml);
  const skillMatch = matchSkills(merged.requiredSkills, settings.skills);

  return {
    companyName: merged.companyName,
    companyUrl: merged.companyUrl,
    companySize: merged.companySize,
    offer: toSlimOffer(merged, bodyText, skillMatch),
  };
}

async function saveResults(results, options) {
  const { batchLabel, tabId, site } = options;
  const downloadSettings = await getDownloadSettings();

  if (results.length === 0) {
    throw new Error('Żadna oferta nie została pobrana - sprawdź błędy powyżej');
  }

  const exportMeta = { batchLabel, source: site?.source || 'jobs' };
  const jsonString = buildExportJsonString(results, exportMeta);
  const jsonName = buildExportFilename(batchLabel, site);
  const companyCount = new Set(results.map((r) => r.companyName)).size;

  if (downloadSettings.downloadMode === 'custom') {
    return exportJsonToCustomDir(jsonName, jsonString, downloadSettings);
  }

  const blob = new Blob([jsonString], { type: 'application/json;charset=utf-8' });
  return exportFile(jsonName, blob, downloadSettings, tabId, results.length, companyCount);
}

async function runQueue(offers, options = {}) {
  const {
    batch = false,
    batchLabel = 'jobs-export',
    jsonLdFallback = null,
    tabId = null,
    siteId = null,
    pageUrl = null,
  } = options;

  const site = getSiteById(siteId) || (pageUrl ? detectSite(pageUrl) : null);
  const settings = await getUserSettings();
  const results = [];
  const queue = [...offers];
  let active = 0;
  let index = 0;

  if (queue.length === 0) {
    scrapeState = {
      running: false,
      total: 0,
      completed: 0,
      failed: 0,
      recent: [],
      batchLabel,
      siteId,
      lastDownload: null,
      downloadError: 'Brak ofert do zapisania',
      pendingInPopup: false,
    };
    updateProgress();
    return { ok: false, error: scrapeState.downloadError };
  }

  scrapeState = {
    running: true,
    saving: false,
    total: offers.length,
    completed: 0,
    failed: 0,
    recent: [],
    batchLabel,
    siteId: site?.id || siteId,
    lastDownload: null,
    downloadError: null,
    pendingInPopup: false,
  };
  updateProgress();

  return new Promise((resolve) => {
    const finish = async () => {
      scrapeState.saving = true;
      scrapeState.downloadError = null;
      updateProgress();

      try {
        const info = await saveResults(results, {
          batchLabel: batch ? batchLabel : null,
          tabId,
          site,
        });
        scrapeState.lastDownload = {
          ...info,
          files: 1,
          offerCount: results.length,
          companyCount: new Set(results.map((r) => r.companyName)).size,
        };
        scrapeState.pendingInPopup = info.pendingInPopup !== false;
      } catch (err) {
        scrapeState.downloadError = err.message;
        scrapeState.pendingInPopup = false;
        console.error('Download error:', err);
      }

      scrapeState.running = false;
      scrapeState.saving = false;
      updateProgress();
      resolve({ ok: !scrapeState.downloadError, count: results.length, failed: scrapeState.failed });
    };

    const next = () => {
      while (active < MAX_CONCURRENT && index < queue.length) {
        const listOffer = queue[index++];
        active += 1;

        (async () => {
          try {
            await sleep(FETCH_DELAY_MS);
            const result = await processOffer(listOffer, settings, jsonLdFallback, site);
            results.push(result);

            scrapeState.completed += 1;
            scrapeState.recent = [
              { title: result.offer.title, ok: true },
              ...scrapeState.recent,
            ].slice(0, 5);
            updateProgress();
          } catch (err) {
            scrapeState.failed += 1;
            scrapeState.recent = [
              {
                title: listOffer.title || listOffer.slug || listOffer.id,
                ok: false,
                error: err.message,
              },
              ...scrapeState.recent,
            ].slice(0, 5);
            updateProgress();
          } finally {
            active -= 1;
            if (index >= queue.length && active === 0) {
              finish();
            } else {
              next();
            }
          }
        })();
      }
    };

    next();
  });
}

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (message.type === 'GET_STATUS') {
    sendResponse({ state: scrapeState });
    return false;
  }

  if (message.type === 'GET_OLX_STATE') {
    const tabId = sender.tab?.id;
    if (!tabId) {
      sendResponse({ state: null });
      return false;
    }

    chrome.scripting
      .executeScript({
        target: { tabId },
        world: 'MAIN',
        func: () => {
          const raw = window.__PRERENDERED_STATE__;
          if (raw == null) return null;
          if (typeof raw === 'object') return raw;
          try {
            return JSON.parse(raw);
          } catch {
            return null;
          }
        },
      })
      .then((results) => {
        sendResponse({ state: results?.[0]?.result || null });
      })
      .catch(() => {
        sendResponse({ state: null });
      });

    return true;
  }

  if (message.type === 'SCRAPE_LIST') {
    if (scrapeState.running) {
      sendResponse({ ok: false, error: 'Scraping już trwa' });
      return false;
    }

    const offers = message.offers || [];
    const pageUrl = message.pageUrl || '';
    const site = getSiteById(message.siteId) || detectSite(pageUrl);
    const batchLabel = buildBatchLabel(pageUrl, site);
    const tabId = message.tabId || sender.tab?.id || null;

    sendResponse({ ok: true, started: true, total: offers.length });
    runQueue(offers, { batch: true, batchLabel, tabId, siteId: site?.id, pageUrl }).catch((err) => {
      scrapeState.running = false;
      scrapeState.downloadError = err.message;
      updateProgress();
    });
    return false;
  }

  if (message.type === 'SCRAPE_ONE') {
    if (scrapeState.running) {
      sendResponse({ ok: false, error: 'Scraping już trwa' });
      return false;
    }

    const offer = message.offer || { slug: message.slug };
    const pageUrl = message.pageUrl || '';
    const site = getSiteById(message.siteId) || detectSite(pageUrl);
    const tabId = message.tabId || sender.tab?.id || null;

    sendResponse({ ok: true, started: true, total: 1 });
    runQueue([offer], {
      batch: false,
      jsonLdFallback: message.jsonLd || null,
      tabId,
      siteId: site?.id,
      pageUrl,
    }).catch((err) => {
      scrapeState.running = false;
      scrapeState.downloadError = err.message;
      updateProgress();
    });
    return false;
  }

  return false;
});
