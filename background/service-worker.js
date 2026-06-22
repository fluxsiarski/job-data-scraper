importScripts(
  '../lib/html-to-text.js',
  '../lib/skill-match.js',
  '../lib/parse-offer.js',
  '../lib/site-config.js',
  '../lib/parse-olx.js',
  '../lib/parse-offer-olx.js',
  '../lib/parse-pracuj.js',
  '../lib/parse-offer-pracuj.js',
  '../lib/parse-talentdays.js',
  '../lib/parse-offer-talentdays.js',
  '../lib/parse-indeed.js',
  '../lib/parse-offer-indeed.js',
  '../lib/format-export.js',
  '../lib/download-utils.js',
  '../lib/collect-offers.js'
);

const FETCH_DELAY_MS = 400;
const MAX_CONCURRENT = 3;
const THROTTLED_RATE_LIMIT_PAUSE_MS = 90000;
const KEEPALIVE_ALARM = 'scrape-keepalive';

const THROTTLED_PLATFORMS = {
  pracuj: { delayMs: 2500, label: 'Pracuj.pl' },
  talentdays: { delayMs: 2500, label: 'Talent Days' },
  indeed: { delayMs: 3000, label: 'Indeed' },
};

const SITE_LABELS = {
  justjoin: 'JustJoin.IT',
  rocketjobs: 'RocketJobs',
  olx: 'OLX Praca',
  pracuj: 'Pracuj.pl',
  talentdays: 'Talent Days',
  indeed: 'Indeed',
};

/** @type {Map<string, object>} */
const jobs = new Map();

class ThrottledFetchError extends Error {
  constructor(message = 'Rate limit — Cloudflare') {
    super(message);
    this.name = 'ThrottledFetchError';
  }
}

function isBlockedHtml(html, platform) {
  if (!html) return false;
  const common =
    html.includes('Just a moment') ||
    html.includes('Error 1015') ||
    html.includes('You are being rate limited') ||
    html.includes('cf-browser-verification');
  if (platform === 'indeed') {
    return common || html.includes('Security Check') || html.includes('challenge-platform');
  }
  return common;
}

function getFetchSettings(site) {
  const cfg = THROTTLED_PLATFORMS[site?.platform];
  return {
    isThrottled: !!cfg,
    throttleLabel: cfg?.label || null,
    maxConcurrent: cfg ? 1 : MAX_CONCURRENT,
  };
}

function getFetchDelay(site) {
  const cfg = THROTTLED_PLATFORMS[site?.platform];
  if (!cfg) return FETCH_DELAY_MS;
  const jitter = Math.floor(Math.random() * 1000) - 500;
  return cfg.delayMs + jitter;
}

function estimateThrottledMinutes(offerCount, site) {
  const cfg = THROTTLED_PLATFORMS[site?.platform];
  if (!cfg) return 0;
  return Math.max(1, Math.ceil((offerCount * cfg.delayMs) / 60000));
}

function estimateRemainingSeconds(job, site) {
  const remaining = Math.max(0, job.total - job.completed);
  if (remaining === 0) return 0;
  const cfg = THROTTLED_PLATFORMS[site?.platform];
  const delayMs = cfg ? cfg.delayMs : FETCH_DELAY_MS;
  return Math.ceil((remaining * delayMs) / 1000);
}

function formatEta(seconds) {
  if (seconds <= 0) return 'końcówka...';
  if (seconds < 60) return `~${seconds} s`;
  const min = Math.ceil(seconds / 60);
  return `~${min} min`;
}

function listHasEnoughDetail(listOffer) {
  const hasTitle = listOffer.title && listOffer.title !== 'Brak tytułu';
  const hasCompany = listOffer.companyName && listOffer.companyName !== 'Brak danych';
  const body = (listOffer.body || '').trim();
  return hasTitle && hasCompany && body.length >= 40;
}

function createJobId(siteId) {
  return `${siteId || 'job'}-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
}

function createJob(options) {
  const site = options.site;
  const fetchSettings = getFetchSettings(site);
  return {
    id: options.jobId,
    siteId: site?.id || options.siteId,
    siteLabel: SITE_LABELS[site?.id] || site?.label || options.siteId || 'Portal',
    tabId: options.tabId,
    pageUrl: options.pageUrl || '',
    batchLabel: options.batchLabel || 'jobs-export',
    running: true,
    saving: false,
    total: options.total || 0,
    completed: 0,
    failed: 0,
    recent: [],
    throttleNote: fetchSettings.isThrottled
      ? `wolne pobieranie (~${estimateThrottledMinutes(options.total, site)} min)`
      : null,
    throttledRateLimitWarning: null,
    throttledRateLimitHit: false,
    rateLimitPauseUsed: false,
    startedAt: Date.now(),
    finishedAt: null,
    downloadError: null,
    lastDownload: null,
    exportId: null,
    autoDownloaded: false,
    phase: 'scraping',
    collectPage: null,
    collectTotalPages: null,
    collectLabel: null,
    collectedCount: 0,
    collectPageLog: [],
  };
}

function hasActiveJobs() {
  for (const job of jobs.values()) {
    if (job.running || job.saving) return true;
  }
  return false;
}

function syncKeepAliveAlarm() {
  if (hasActiveJobs()) {
    chrome.alarms.create(KEEPALIVE_ALARM, { periodInMinutes: 0.5 });
  } else {
    chrome.alarms.clear(KEEPALIVE_ALARM);
  }
}

function jobToSnapshot(job) {
  const site = getSiteById(job.siteId);
  return {
    id: job.id,
    siteId: job.siteId,
    siteLabel: job.siteLabel,
    running: job.running,
    saving: job.saving,
    total: job.total,
    completed: job.completed,
    failed: job.failed,
    recent: job.recent,
    throttleNote: job.throttleNote,
    throttledRateLimitWarning: job.throttledRateLimitWarning,
    startedAt: job.startedAt,
    finishedAt: job.finishedAt,
    downloadError: job.downloadError,
    lastDownload: job.lastDownload,
    exportId: job.exportId,
    autoDownloaded: job.autoDownloaded,
    phase: job.phase,
    collectPage: job.collectPage,
    collectTotalPages: job.collectTotalPages,
    collectLabel: job.collectLabel,
    collectedCount: job.collectedCount,
    collectPageLog: job.collectPageLog || [],
    etaSeconds: job.phase === 'collecting' ? 0 : (job.running ? estimateRemainingSeconds(job, site) : 0),
    etaLabel: job.phase === 'collecting'
      ? job.collectLabel
      : (job.running ? formatEta(estimateRemainingSeconds(job, site)) : null),
    progressPct: job.phase === 'collecting'
      ? (job.collectTotalPages ? Math.round((job.collectPage / job.collectTotalPages) * 100) : 0)
      : (job.total > 0 ? Math.round((job.completed / job.total) * 100) : 0),
  };
}

async function getStatusSnapshot() {
  const jobList = [...jobs.values()]
    .sort((a, b) => (b.startedAt || 0) - (a.startedAt || 0))
    .map(jobToSnapshot);
  const pendingExports = await listPendingExports();
  const activeJob = jobList.find((j) => j.running || j.saving) || jobList[0] || null;

  return {
    jobs: jobList,
    pendingExports: pendingExports.map((e) => ({
      id: e.id,
      filename: e.filename,
      siteLabel: e.siteLabel,
      siteId: e.siteId,
      offerCount: e.offerCount,
      companyCount: e.companyCount,
      downloaded: e.downloaded,
      createdAt: e.createdAt,
    })),
    state: activeJob
      ? {
          ...activeJob,
          batchLabel: jobs.get(activeJob.id)?.batchLabel,
          pendingInPopup: Boolean(activeJob.exportId),
        }
      : {
          running: false,
          saving: false,
          total: 0,
          completed: 0,
          failed: 0,
          recent: [],
        },
  };
}

async function notifyJobComplete(job) {
  if (!chrome.notifications?.create) return;
  const title = job.downloadError ? 'Scraping — błąd' : 'Scraping zakończony';
  const message = job.downloadError
    ? `${job.siteLabel}: ${job.downloadError}`
    : `${job.siteLabel}: ${job.lastDownload?.path || 'JSON gotowy'}${job.autoDownloaded ? ' (zapisano w Pobranych)' : ''}`;

  try {
    await chrome.notifications.create(`job-${job.id}`, {
      type: 'basic',
      iconUrl: 'icons/icon128.png',
      title,
      message,
    });
  } catch (err) {
    console.warn('Notification failed:', err.message);
  }
}

async function getUserSettings() {
  const [skills, download] = await Promise.all([
    new Promise((resolve) => {
      chrome.storage.sync.get({ skills: '', autoSave: false }, resolve);
    }),
    getDownloadSettings(),
  ]);
  return { ...skills, ...download };
}

function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

function waitTabLoaded(tabId, timeoutMs = 35000) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      chrome.tabs.onUpdated.removeListener(listener);
      reject(new Error('Timeout ładowania strony'));
    }, timeoutMs);

    function listener(updatedTabId, info) {
      if (updatedTabId === tabId && info.status === 'complete') {
        clearTimeout(timer);
        chrome.tabs.onUpdated.removeListener(listener);
        setTimeout(resolve, 2500);
      }
    }
    chrome.tabs.onUpdated.addListener(listener);
  });
}

async function fetchListOffersFromTab(tabId) {
  let lastRes = null;
  for (let attempt = 0; attempt < 6; attempt += 1) {
    try {
      const res = await chrome.tabs.sendMessage(tabId, {
        type: 'GET_LIST_OFFERS',
        includePagination: true,
      });
      lastRes = res;
      if (res?.offers?.length) return res;
    } catch (err) {
      if (attempt >= 5) throw new Error('Nie udało się odczytać listy — odśwież stronę');
    }
    await sleep(700);
  }
  return lastRes;
}

async function navigateTab(tabId, url) {
  await chrome.tabs.update(tabId, { url });
  await waitTabLoaded(tabId);
}

async function collectAllOffers(tabId, site, pageUrl, job) {
  const maxPages = COLLECT_MAX_PAGES[site.platform] || 30;

  if (site.platform === 'talentdays') {
    job.phase = 'collecting';
    job.collectLabel = 'Pobieram listę (API)...';
    const res = await chrome.tabs.sendMessage(tabId, {
      type: 'COLLECT_ALL_OFFERS',
      maxBatches: maxPages,
    });
    if (!res?.offers?.length) throw new Error(res?.error || 'Nie znaleziono ofert');
    job.collectedCount = res.offers.length;
    return res.offers;
  }

  let allOffers = [];
  const startUrl = normalizeCollectStartUrl(site, pageUrl);
  let currentUrl = startUrl;
  job.collectPageLog = [];

  await navigateTab(tabId, startUrl);

  for (let page = 1; page <= maxPages; page += 1) {
    if (page > 1) await navigateTab(tabId, currentUrl);

    job.phase = 'collecting';
    job.collectPage = page;

    const res = await fetchListOffersFromTab(tabId);

    if (!res?.offers?.length) {
      if (page === 1) throw new Error('Brak ofert na liście');
      break;
    }

    const beforeCount = allOffers.length;
    allOffers = mergeOfferLists(allOffers, res.offers);
    const addedOnPage = allOffers.length - beforeCount;

    if (page > 1 && addedOnPage === 0) break;
    const pageNum = res.pagination?.currentPage || page;
    job.collectPageLog.push({
      page: pageNum,
      count: res.offers.length,
      added: allOffers.length - beforeCount,
      total: allOffers.length,
    });
    job.collectedCount = allOffers.length;
    job.collectPage = pageNum;
    job.collectLabel = formatCollectLabel(job);

    if (res.pagination?.totalPages) {
      job.collectTotalPages = Math.max(job.collectTotalPages || 0, res.pagination.totalPages);
    }
    if (allOffers.length >= COLLECT_MAX_OFFERS) break;
    if (!res.pagination?.hasNext) break;

    currentUrl = res.pagination.nextUrl;
    await sleep(500);
  }

  if (!allOffers.length) throw new Error('Nie znaleziono ofert');
  return allOffers;
}

async function fetchRscOfferDetail(slug, site) {
  const response = await fetch(`${site.apiBase}/${encodeURIComponent(slug)}`);
  if (!response.ok) throw new Error(`API ${response.status} for ${slug}`);
  return response.json();
}

async function fetchOlxOfferDetail(id) {
  const response = await fetch(`https://www.olx.pl/api/v1/offers/${id}/`);
  if (!response.ok) throw new Error(`OLX API ${response.status} for ${id}`);
  const json = await response.json();
  return json?.data || json;
}

async function fetchHtmlViaTab(offerUrl, tabId) {
  if (!tabId) throw new Error('Brak aktywnej karty — odśwież stronę z listą ofert');

  try {
    const results = await chrome.scripting.executeScript({
      target: { tabId },
      world: 'MAIN',
      func: async (url) => {
        const response = await fetch(url, {
          credentials: 'include',
          headers: {
            Accept: 'text/html,application/xhtml+xml',
            'Accept-Language': 'pl-PL,pl;q=0.9',
          },
        });
        if (!response.ok) throw new Error(String(response.status));
        return response.text();
      },
      args: [offerUrl],
    });
    return results?.[0]?.result || null;
  } catch (err) {
    const status = String(err?.message || '');
    if (status.includes('429') || status.includes('503')) throw new ThrottledFetchError();
    throw err;
  }
}

async function fetchThrottledOfferDetail(offerUrl, tabId, site) {
  const html = await fetchHtmlViaTab(offerUrl, tabId);
  if (isBlockedHtml(html, site?.platform)) throw new ThrottledFetchError();
  if (!html) return null;

  if (site?.platform === 'pracuj') return parsePracujDetailFromHtml(html);
  if (site?.platform === 'talentdays') return parseTalentdaysDetailFromHtml(html);
  if (site?.platform === 'indeed') return parseIndeedDetailFromHtml(html);
  return null;
}

async function processOffer(listOffer, settings, jsonLdFallback, site, tabId, job) {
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

  if (site?.platform === 'pracuj' || listOffer.platform === 'pracuj') {
    let detail = null;
    const skipDetailFetch = listHasEnoughDetail(listOffer) || job.throttledRateLimitHit;
    if (!skipDetailFetch && listOffer.url) {
      try {
        detail = await fetchThrottledOfferDetail(listOffer.url, tabId, site);
      } catch (err) {
        if (err instanceof ThrottledFetchError) throw err;
        console.warn('Pracuj fetch failed:', err.message);
      }
    }
    const merged = mergePracujOffer(listOffer, detail);
    const bodyText = htmlToText(merged.bodyHtml);
    const skillMatch = matchSkills(merged.requiredSkills, settings.skills);
    return {
      companyName: merged.companyName,
      companyUrl: merged.companyUrl,
      companySize: merged.companySize,
      offer: toSlimPracujOffer(merged, bodyText, skillMatch),
    };
  }

  if (site?.platform === 'talentdays' || listOffer.platform === 'talentdays') {
    let detail = null;
    const skipDetailFetch = listHasEnoughDetail(listOffer) || job.throttledRateLimitHit;
    if (!skipDetailFetch && listOffer.url) {
      try {
        detail = await fetchThrottledOfferDetail(listOffer.url, tabId, site);
      } catch (err) {
        if (err instanceof ThrottledFetchError) throw err;
        console.warn('Talentdays fetch failed:', err.message);
      }
    }
    const merged = mergeTalentdaysOffer(listOffer, detail);
    const bodyText = htmlToText(merged.bodyHtml);
    const skillMatch = matchSkills(merged.requiredSkills, settings.skills);
    return {
      companyName: merged.companyName,
      companyUrl: merged.companyUrl,
      companySize: merged.companySize,
      offer: toSlimTalentdaysOffer(merged, bodyText, skillMatch),
    };
  }

  if (site?.platform === 'indeed' || listOffer.platform === 'indeed') {
    let detail = null;
    if (!job.throttledRateLimitHit && listOffer.url) {
      try {
        detail = await fetchThrottledOfferDetail(listOffer.url, tabId, site);
      } catch (err) {
        if (err instanceof ThrottledFetchError) throw err;
        console.warn('Indeed fetch failed:', err.message);
      }
    }
    const merged = mergeIndeedOffer(listOffer, detail);
    const bodyText = htmlToText(merged.bodyHtml);
    const skillMatch = matchSkills(merged.requiredSkills, settings.skills);
    return {
      companyName: merged.companyName,
      companyUrl: merged.companyUrl,
      companySize: merged.companySize,
      offer: toSlimIndeedOffer(merged, bodyText, skillMatch),
    };
  }

  let detail = null;
  try {
    if (listOffer.slug) detail = await fetchRscOfferDetail(listOffer.slug, site);
  } catch (err) {
    console.warn('API fetch failed, using fallback:', err.message);
    if (jsonLdFallback) {
      detail = {
        title: jsonLdFallback.title,
        body: jsonLdFallback.description,
        companyName: jsonLdFallback.hiringOrganization?.name,
        employmentTypes: jsonLdFallback.baseSalary
          ? [{
              from: jsonLdFallback.baseSalary.value?.minValue,
              to: jsonLdFallback.baseSalary.value?.maxValue,
              currency: jsonLdFallback.baseSalary.currency,
              unit: jsonLdFallback.baseSalary.unitText,
            }]
          : [],
      };
    }
  }

  const merged = mergeOffer(listOffer, detail);
  merged.url = buildOfferUrl(site, merged.slug) || listOffer.url || merged.url;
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
  const { job, batchLabel, site } = options;
  const downloadSettings = await getDownloadSettings();

  if (results.length === 0) {
    throw new Error('Żadna oferta nie została pobrana — sprawdź błędy');
  }

  const exportMeta = { batchLabel, source: site?.source || 'jobs' };
  const jsonString = buildExportJsonString(results, exportMeta);
  const jsonName = buildExportFilename(batchLabel, site);
  const companyCount = new Set(results.map((r) => r.companyName)).size;

  if (downloadSettings.downloadMode === 'custom') {
    return exportJsonToCustomDir(jsonName, jsonString, {
      exportId: job.id,
      siteId: site?.id,
      siteLabel: job.siteLabel,
    });
  }

  const blob = new Blob([jsonString], { type: 'application/json;charset=utf-8' });
  return exportFile(job.id, jsonName, blob, downloadSettings, results.length, companyCount, {
    siteId: site?.id,
    siteLabel: job.siteLabel,
    jobId: job.id,
  });
}

async function runQueue(offers, options = {}) {
  const {
    batch = false,
    batchLabel = 'jobs-export',
    jsonLdFallback = null,
    tabId = null,
    siteId = null,
    pageUrl = null,
    jobId = createJobId(siteId),
    existingJob = null,
  } = options;

  const site = getSiteById(siteId) || (pageUrl ? detectSite(pageUrl) : null);
  const settings = await getUserSettings();
  const fetchSettings = getFetchSettings(site);

  if (!offers.length) {
    return { ok: false, error: 'Brak ofert do zapisania', jobId };
  }

  let job;
  if (existingJob) {
    job = existingJob;
    job.total = offers.length;
    job.phase = 'scraping';
    job.collectLabel = null;
    job.throttleNote = fetchSettings.isThrottled
      ? `wolne pobieranie (~${estimateThrottledMinutes(offers.length, site)} min)`
      : null;
  } else {
    job = createJob({
      jobId,
      site,
      siteId: site?.id || siteId,
      tabId,
      pageUrl,
      batchLabel,
      total: offers.length,
    });
    jobs.set(jobId, job);
    syncKeepAliveAlarm();
  }

  const results = [];
  const queue = [...offers];
  let active = 0;
  let index = 0;

  return new Promise((resolve) => {
    const finish = async () => {
      job.saving = true;
      job.downloadError = null;

      try {
        const info = await saveResults(results, {
          job,
          batchLabel: batch ? batchLabel : null,
          site,
        });
        job.lastDownload = {
          ...info,
          files: 1,
          offerCount: results.length,
          companyCount: new Set(results.map((r) => r.companyName)).size,
        };
        job.exportId = info.exportId || job.id;
        job.autoDownloaded = Boolean(info.autoDownloaded);
      } catch (err) {
        job.downloadError = err.message;
        console.error('Download error:', err);
      }

      job.running = false;
      job.saving = false;
      job.finishedAt = Date.now();
      syncKeepAliveAlarm();
      await notifyJobComplete(job);
      resolve({
        ok: !job.downloadError,
        jobId,
        count: results.length,
        failed: job.failed,
      });
    };

    const next = () => {
      while (active < fetchSettings.maxConcurrent && index < queue.length) {
        const listOffer = queue[index++];
        active += 1;

        (async () => {
          let retryAfterPause = false;
          try {
            await sleep(getFetchDelay(site));
            const result = await processOffer(listOffer, settings, jsonLdFallback, site, tabId, job);
            results.push(result);
            job.completed += 1;
            job.recent = [{ title: result.offer.title, ok: true }, ...job.recent].slice(0, 5);
          } catch (err) {
            if (err instanceof ThrottledFetchError) {
              if (!job.rateLimitPauseUsed) {
                job.rateLimitPauseUsed = true;
                index -= 1;
                job.recent = [{ title: 'Rate limit — pauza 90 s...', ok: false }, ...job.recent].slice(0, 5);
                await sleep(THROTTLED_RATE_LIMIT_PAUSE_MS);
                job.throttledRateLimitHit = false;
                retryAfterPause = true;
                return;
              }

              job.throttledRateLimitHit = true;
              job.throttledRateLimitWarning = 'Rate limit — zapisuję dane z listy';
              job.recent = [{ title: job.throttledRateLimitWarning, ok: false }, ...job.recent].slice(0, 5);

              try {
                const result = await processOffer(listOffer, settings, jsonLdFallback, site, tabId, job);
                results.push(result);
                job.completed += 1;
                job.recent = [{ title: result.offer.title, ok: true }, ...job.recent].slice(0, 5);
              } catch (innerErr) {
                job.failed += 1;
                job.recent = [{
                  title: listOffer.title || listOffer.slug || listOffer.id,
                  ok: false,
                  error: innerErr.message,
                }, ...job.recent].slice(0, 5);
              }
            } else {
              job.failed += 1;
              job.recent = [{
                title: listOffer.title || listOffer.slug || listOffer.id,
                ok: false,
                error: err.message,
              }, ...job.recent].slice(0, 5);
            }
          } finally {
            active -= 1;
            if (retryAfterPause || index < queue.length || active > 0) {
              next();
            } else {
              finish();
            }
          }
        })();
      }
    };

    next();
  });
}

chrome.alarms.onAlarm.addListener((alarm) => {
  if (alarm.name === KEEPALIVE_ALARM && !hasActiveJobs()) {
    chrome.alarms.clear(KEEPALIVE_ALARM);
  }
});

chrome.runtime.onConnect.addListener((port) => {
  if (port.name !== 'keepalive') return;
  port.onDisconnect.addListener(() => {});
});

chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  if (message.type === 'GET_STATUS') {
    getStatusSnapshot().then((snapshot) => sendResponse(snapshot));
    return true;
  }

  if (message.type === 'DOWNLOAD_EXPORT') {
    downloadPendingExport(message.exportId)
      .then((result) => sendResponse(result))
      .catch((err) => sendResponse({ ok: false, error: err.message }));
    return true;
  }

  if (message.type === 'DOWNLOAD_ALL_EXPORTS') {
    downloadAllPendingExports(message.onlyNotDownloaded !== false)
      .then((result) => sendResponse(result))
      .catch((err) => sendResponse({ ok: false, error: err.message }));
    return true;
  }

  if (message.type === 'DISMISS_EXPORT') {
    dismissPendingExport(message.exportId)
      .then((result) => sendResponse(result))
      .catch((err) => sendResponse({ ok: false, error: err.message }));
    return true;
  }

  if (message.type === 'GET_OLX_STATE') {
    const tabId = _sender.tab?.id;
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
          try { return JSON.parse(raw); } catch { return null; }
        },
      })
      .then((results) => sendResponse({ state: results?.[0]?.result || null }))
      .catch(() => sendResponse({ state: null }));
    return true;
  }

  if (message.type === 'GET_PRACUJ_STATE') {
    const tabId = _sender.tab?.id;
    if (!tabId) {
      sendResponse({ state: null });
      return false;
    }
    chrome.scripting
      .executeScript({
        target: { tabId },
        world: 'MAIN',
        func: () => {
          const el = document.getElementById('__NEXT_DATA__');
          if (!el?.textContent) return null;
          try { return JSON.parse(el.textContent); } catch { return null; }
        },
      })
      .then((results) => sendResponse({ state: results?.[0]?.result || null }))
      .catch(() => sendResponse({ state: null }));
    return true;
  }

  if (message.type === 'GET_INDEED_STATE') {
    const tabId = _sender.tab?.id;
    if (!tabId) {
      sendResponse({ state: null });
      return false;
    }
    chrome.scripting
      .executeScript({
        target: { tabId },
        world: 'MAIN',
        func: () => ({
          mosaic: window.mosaic?.providerData?.['mosaic-provider-jobcards'] || null,
          initial: window._initialData || null,
          blocked: document.title.includes('Security Check') || document.title.includes('Just a moment'),
        }),
      })
      .then((results) => sendResponse({ state: results?.[0]?.result || null }))
      .catch(() => sendResponse({ state: null }));
    return true;
  }

  if (message.type === 'SCRAPE_LIST') {
    const offers = message.offers || [];
    const pageUrl = message.pageUrl || '';
    const site = getSiteById(message.siteId) || detectSite(pageUrl);
    const batchLabel = buildBatchLabel(pageUrl, site);
    const tabId = message.tabId || _sender.tab?.id || null;
    const jobId = createJobId(site?.id);

    sendResponse({ ok: true, started: true, total: offers.length, jobId });
    runQueue(offers, { batch: true, batchLabel, tabId, siteId: site?.id, pageUrl, jobId }).catch((err) => {
      const job = jobs.get(jobId);
      if (job) {
        job.running = false;
        job.downloadError = err.message;
        job.finishedAt = Date.now();
      }
      syncKeepAliveAlarm();
    });
    return false;
  }

  if (message.type === 'SCRAPE_LIST_ALL') {
    const pageUrl = message.pageUrl || '';
    const site = getSiteById(message.siteId) || detectSite(pageUrl);
    const batchLabel = buildBatchLabel(pageUrl, site);
    const tabId = message.tabId || _sender.tab?.id || null;
    const jobId = createJobId(site?.id);

    if (!site || !siteSupportsCollectAll(site)) {
      sendResponse({ ok: false, error: 'Ten portal nie obsługuje scrapowania wszystkich stron' });
      return false;
    }

    sendResponse({ ok: true, started: true, jobId });

    (async () => {
      const job = createJob({
        jobId,
        site,
        siteId: site.id,
        tabId,
        pageUrl,
        batchLabel,
        total: 0,
      });
      job.phase = 'collecting';
      job.collectLabel = 'Zbieram oferty...';
      jobs.set(jobId, job);
      syncKeepAliveAlarm();

      try {
        const offers = await collectAllOffers(tabId, site, pageUrl, job);
        await runQueue(offers, {
          batch: true,
          batchLabel,
          tabId,
          siteId: site.id,
          pageUrl,
          jobId,
          existingJob: job,
        });
      } catch (err) {
        job.running = false;
        job.downloadError = err.message;
        job.finishedAt = Date.now();
        syncKeepAliveAlarm();
      }
    })();

    return false;
  }

  if (message.type === 'SCRAPE_ONE') {
    const offer = message.offer || { slug: message.slug };
    const pageUrl = message.pageUrl || '';
    const site = getSiteById(message.siteId) || detectSite(pageUrl);
    const tabId = message.tabId || _sender.tab?.id || null;
    const jobId = createJobId(site?.id);

    sendResponse({ ok: true, started: true, total: 1, jobId });
    runQueue([offer], {
      batch: false,
      jsonLdFallback: message.jsonLd || null,
      tabId,
      siteId: site?.id,
      pageUrl,
      jobId,
    }).catch((err) => {
      const job = jobs.get(jobId);
      if (job) {
        job.running = false;
        job.downloadError = err.message;
        job.finishedAt = Date.now();
      }
      syncKeepAliveAlarm();
    });
    return false;
  }

  return false;
});
