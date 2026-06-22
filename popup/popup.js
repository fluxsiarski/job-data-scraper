const pageStatus = document.getElementById('page-status');
const listActions = document.getElementById('list-actions');
const detailActions = document.getElementById('detail-actions');
const scrapePageBtn = document.getElementById('scrape-page-btn');
const scrapeAllPagesBtn = document.getElementById('scrape-all-pages-btn');
const saveOneBtn = document.getElementById('save-one-btn');
const offerCount = document.getElementById('offer-count');
const errorMsg = document.getElementById('error-msg');
const scraperHint = document.getElementById('scraper-hint');
const tabButtons = document.querySelectorAll('.tab');
const panelScraper = document.getElementById('panel-scraper');
const panelJobs = document.getElementById('panel-jobs');
const panelTools = document.getElementById('panel-tools');
const jobsEmpty = document.getElementById('jobs-empty');
const jobsList = document.getElementById('jobs-list');
const exportsSection = document.getElementById('exports-section');
const exportsList = document.getElementById('exports-list');
const downloadAllBtn = document.getElementById('download-all-btn');
const exportsStatus = document.getElementById('exports-status');
const openAllPortalsBtn = document.getElementById('open-all-portals-btn');
const portalList = document.getElementById('portal-list');
const toolsStatus = document.getElementById('tools-status');

let currentTab = null;
let pollInterval = null;
let keepAlivePort = null;
let activeTabId = 'scraper';

const SITE_LABELS = {
  justjoin: 'JustJoin.IT',
  rocketjobs: 'RocketJobs',
  olx: 'OLX Praca',
  pracuj: 'Pracuj.pl',
  talentdays: 'Talent Days',
  indeed: 'Indeed',
};

function startKeepAlive() {
  if (keepAlivePort) return;
  keepAlivePort = chrome.runtime.connect({ name: 'keepalive' });
  keepAlivePort.onDisconnect.addListener(() => {
    keepAlivePort = null;
  });
}

function stopKeepAlive() {
  if (keepAlivePort) {
    keepAlivePort.disconnect();
    keepAlivePort = null;
  }
}

function stopPolling() {
  if (pollInterval) {
    clearInterval(pollInterval);
    pollInterval = null;
  }
  stopKeepAlive();
}

function showError(msg) {
  errorMsg.textContent = msg;
  errorMsg.classList.remove('hidden');
}

function hideError() {
  errorMsg.classList.add('hidden');
}

function openOptions(e) {
  e.preventDefault();
  chrome.runtime.openOptionsPage();
}

document.getElementById('options-link').addEventListener('click', openOptions);
document.getElementById('options-link-footer').addEventListener('click', openOptions);

function switchPopupTab(tabId) {
  activeTabId = tabId;
  tabButtons.forEach((btn) => {
    const isActive = btn.dataset.tab === tabId;
    btn.classList.toggle('active', isActive);
    btn.setAttribute('aria-selected', isActive ? 'true' : 'false');
  });
  panelScraper.classList.toggle('hidden', tabId !== 'scraper');
  panelJobs.classList.toggle('hidden', tabId !== 'jobs');
  panelTools.classList.toggle('hidden', tabId !== 'tools');
}

tabButtons.forEach((btn) => {
  btn.addEventListener('click', () => switchPopupTab(btn.dataset.tab));
});

function showToolsStatus(msg, fail = false) {
  toolsStatus.textContent = msg;
  toolsStatus.classList.toggle('fail', fail);
  toolsStatus.classList.remove('hidden');
}

function hideToolsStatus() {
  toolsStatus.classList.add('hidden');
}

function showExportsStatus(msg, fail = false) {
  exportsStatus.textContent = msg;
  exportsStatus.classList.toggle('fail', fail);
  exportsStatus.classList.remove('hidden');
}

function renderPortalList() {
  const portals = typeof getSupportedPortals === 'function' ? getSupportedPortals() : [];
  portalList.innerHTML = '';

  for (const portal of portals) {
    const li = document.createElement('li');
    const info = document.createElement('div');
    const host = (() => {
      try {
        return new URL(portal.listUrl).host;
      } catch {
        return portal.source;
      }
    })();

    info.innerHTML = `<span class="portal-name">${portal.label}</span><span class="portal-host">${host}</span>`;

    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'portal-open-btn';
    btn.textContent = 'Otwórz';
    btn.addEventListener('click', async () => {
      hideToolsStatus();
      btn.disabled = true;
      try {
        await chrome.tabs.create({ url: portal.listUrl, active: true });
        showToolsStatus(`Otwarto ${portal.label}`);
      } catch {
        showToolsStatus(`Nie udało się otworzyć ${portal.label}`, true);
      } finally {
        btn.disabled = false;
      }
    });

    li.appendChild(info);
    li.appendChild(btn);
    portalList.appendChild(li);
  }
}

openAllPortalsBtn.addEventListener('click', async () => {
  const portals = typeof getSupportedPortals === 'function' ? getSupportedPortals() : [];
  if (!portals.length) return;

  hideToolsStatus();
  openAllPortalsBtn.disabled = true;
  openAllPortalsBtn.textContent = 'Otwieram...';

  try {
    for (const portal of portals) {
      await chrome.tabs.create({ url: portal.listUrl, active: false });
    }
    showToolsStatus(`Otwarto ${portals.length} kart — ustaw filtry na każdej stronie`);
  } catch {
    showToolsStatus('Nie udało się otworzyć wszystkich stron', true);
  } finally {
    openAllPortalsBtn.disabled = false;
    openAllPortalsBtn.textContent = 'Otwórz wszystkie strony z pracą';
  }
});

async function getActiveTab() {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  return tab;
}

async function sendToTab(type, extra = {}) {
  if (!currentTab?.id) return null;
  try {
    return await chrome.tabs.sendMessage(currentTab.id, { type, ...extra });
  } catch {
    return null;
  }
}

function jobStatusLabel(job) {
  if (job.phase === 'collecting') {
    return job.collectLabel || `Zbieram oferty (${job.collectedCount || 0})...`;
  }
  if (job.saving) return 'Tworzę JSON...';
  if (job.running) {
    if (job.total === 0) return job.collectLabel || 'Przygotowuję...';
    const base = `${job.completed}/${job.total}`;
    return job.etaLabel ? `${base} · ${job.etaLabel}` : base;
  }
  if (job.downloadError) return `Błąd: ${job.downloadError}`;
  if (job.autoDownloaded) return 'Gotowe · zapisano w Pobranych';
  return `Gotowe · ${job.lastDownload?.path || 'JSON w pamięci'}`;
}

function renderJobsList(jobs) {
  if (!jobs?.length) {
    jobsEmpty.classList.remove('hidden');
    jobsList.classList.add('hidden');
    jobsList.innerHTML = '';
    return;
  }

  jobsEmpty.classList.add('hidden');
  jobsList.classList.remove('hidden');
  jobsList.innerHTML = '';

  for (const job of jobs) {
    const li = document.createElement('li');
    li.className = 'job-item';
    if (job.running || job.saving) li.classList.add('active');
    if (job.downloadError) li.classList.add('failed');

    const header = document.createElement('div');
    header.className = 'job-header';
    header.innerHTML = `
      <span class="job-site">${job.siteLabel || job.siteId}</span>
      <span class="job-status">${jobStatusLabel(job)}</span>
    `;

    const barWrap = document.createElement('div');
    barWrap.className = 'job-progress';
    const fill = document.createElement('div');
    fill.className = 'job-progress-fill';
    fill.style.width = `${job.progressPct || 0}%`;
    barWrap.appendChild(fill);

    li.appendChild(header);
    if (job.running || job.saving || job.progressPct > 0) {
      li.appendChild(barWrap);
    }

    if (job.throttledRateLimitWarning) {
      const warn = document.createElement('p');
      warn.className = 'job-warn';
      warn.textContent = job.throttledRateLimitWarning;
      li.appendChild(warn);
    }

    if (job.recent?.length) {
      const log = document.createElement('ul');
      log.className = 'job-recent';
      for (const item of job.recent.slice(0, 3)) {
        const entry = document.createElement('li');
        entry.className = item.ok ? 'ok' : 'fail';
        entry.textContent = item.title + (item.error ? ` (${item.error})` : '');
        log.appendChild(entry);
      }
      li.appendChild(log);
    }

    if (job.phase === 'collecting' && job.collectPageLog?.length) {
      const collectInfo = document.createElement('p');
      collectInfo.className = 'job-collect-log';
      collectInfo.textContent = job.collectPageLog
        .map((entry) => `Str. ${entry.page}: ${entry.count} (+${entry.added} nowych)`)
        .join(' · ');
      li.appendChild(collectInfo);
    }

    jobsList.appendChild(li);
  }
}

function renderExportsList(exports) {
  if (!exports?.length) {
    exportsSection.classList.add('hidden');
    exportsList.innerHTML = '';
    return;
  }

  exportsSection.classList.remove('hidden');
  exportsList.innerHTML = '';

  for (const exp of exports) {
    const li = document.createElement('li');
    li.className = 'export-item';

    const info = document.createElement('div');
    info.className = 'export-info';
    const meta = [
      exp.siteLabel || exp.siteId,
      exp.offerCount != null ? `${exp.offerCount} ofert` : null,
    ].filter(Boolean).join(' · ');
    info.innerHTML = `
      <span class="export-name">${exp.filename}</span>
      <span class="export-meta">${meta}${exp.downloaded ? ' · pobrano' : ''}</span>
    `;

    const btnWrap = document.createElement('div');
    btnWrap.className = 'export-actions';

    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'export-download-btn';
    btn.textContent = exp.downloaded ? 'Pobierz ponownie' : 'Pobierz';
    btn.addEventListener('click', async () => {
      btn.disabled = true;
      try {
        const res = await chrome.runtime.sendMessage({
          type: 'DOWNLOAD_EXPORT',
          exportId: exp.id,
        });
        if (res?.ok) {
          showExportsStatus(`Pobrano: ${exp.filename}`);
          refreshStatus();
        } else {
          showExportsStatus(res?.error || 'Błąd pobierania', true);
        }
      } catch (err) {
        showExportsStatus(err.message, true);
      } finally {
        btn.disabled = false;
      }
    });

    const dismissBtn = document.createElement('button');
    dismissBtn.type = 'button';
    dismissBtn.className = 'export-dismiss-btn';
    dismissBtn.title = 'Usuń z listy';
    dismissBtn.textContent = '×';
    dismissBtn.addEventListener('click', async () => {
      dismissBtn.disabled = true;
      try {
        await chrome.runtime.sendMessage({ type: 'DISMISS_EXPORT', exportId: exp.id });
        refreshStatus();
      } catch (err) {
        showExportsStatus(err.message, true);
      } finally {
        dismissBtn.disabled = false;
      }
    });

    btnWrap.appendChild(btn);
    btnWrap.appendChild(dismissBtn);
    li.appendChild(info);
    li.appendChild(btnWrap);
    exportsList.appendChild(li);
  }

  const pendingCount = exports.filter((e) => !e.downloaded).length;
  downloadAllBtn.textContent = pendingCount > 0
    ? `Pobierz wszystkie (${pendingCount})`
    : 'Pobierz wszystkie ponownie';
}

function hasActiveJobs(jobs) {
  return (jobs || []).some((j) => j.running || j.saving);
}

function updateStatusUI(snapshot) {
  const jobs = snapshot?.jobs || [];
  const exports = snapshot?.pendingExports || [];

  renderJobsList(jobs);
  renderExportsList(exports);

  if (hasActiveJobs(jobs)) {
    startPolling();
  } else {
    stopPolling();
  }
  scrapePageBtn.disabled = false;
  scrapeAllPagesBtn.disabled = false;
  saveOneBtn.disabled = false;
}

function startPolling() {
  startKeepAlive();
  if (pollInterval) return;
  pollInterval = setInterval(refreshStatus, 800);
}

async function refreshStatus() {
  const snapshot = await chrome.runtime.sendMessage({ type: 'GET_STATUS' });
  if (snapshot) updateStatusUI(snapshot);
}

downloadAllBtn.addEventListener('click', async () => {
  downloadAllBtn.disabled = true;
  try {
    const res = await chrome.runtime.sendMessage({
      type: 'DOWNLOAD_ALL_EXPORTS',
      onlyNotDownloaded: true,
    });
    if (res?.count > 0) {
      showExportsStatus(`Pobrano ${res.count} plików${res.failed ? ` (${res.failed} błędów)` : ''}`);
    } else if (res?.ok) {
      showExportsStatus('Wszystkie pliki były już pobrane');
    } else {
      showExportsStatus('Błąd pobierania', true);
    }
    await refreshStatus();
  } catch (err) {
    showExportsStatus(err.message, true);
  } finally {
    downloadAllBtn.disabled = false;
  }
});

async function init() {
  currentTab = await getActiveTab();
  hideError();

  const url = currentTab?.url || '';
  const site = typeof detectSite === 'function' ? detectSite(url) : null;

  if (!site) {
    pageStatus.textContent = 'Otwórz JustJoin.IT, RocketJobs, OLX, Pracuj.pl, Talent Days lub Indeed';
    return;
  }

  let res = await sendToTab('GET_PAGE_TYPE');

  if (!res && site) {
    const isDetail = site.detailPattern.test(new URL(url).pathname);
    res = {
      pageType: isDetail ? 'detail' : 'list',
      siteId: site.id,
      count: isDetail ? 1 : 0,
    };
  }

  const siteLabel = SITE_LABELS[res?.siteId] || SITE_LABELS[site.id] || 'portalu';

  if (res?.pageType === 'detail') {
    pageStatus.textContent = `Oferta — ${siteLabel}`;
    detailActions.classList.remove('hidden');
    return;
  }

  if (res?.pageType === 'list') {
    const count = res?.count ?? 0;
    pageStatus.textContent = `Lista ofert — ${siteLabel}`;
    listActions.classList.remove('hidden');
    scrapePageBtn.textContent = `Zescrapuj tę stronę (${count})`;
    if (typeof siteSupportsCollectAll === 'function' && siteSupportsCollectAll(site)) {
      scrapeAllPagesBtn.classList.remove('hidden');
      scrapeAllPagesBtn.textContent = 'Zescrapuj wszystkie strony';
    } else {
      scrapeAllPagesBtn.classList.add('hidden');
    }
    offerCount.textContent = count > 0
      ? site.platform === 'rsc'
        ? `${count} ofert widocznych — przy scrapingu przewijam listę do końca`
        : `${count} ofert na tej stronie (wg. aktualnych filtrów)`
      : 'Nie znaleziono ofert — odśwież stronę';
    return;
  }

  pageStatus.textContent = 'Nieobsługiwana strona';
}

async function startScrape(messageType) {
  hideError();
  scraperHint.classList.add('hidden');

  let payload = {
    type: messageType,
    pageUrl: currentTab.url,
    tabId: currentTab.id,
  };

  if (messageType === 'SCRAPE_LIST') {
    const site = typeof detectSite === 'function' ? detectSite(currentTab.url) : null;
    const prevLabel = scrapePageBtn.textContent;
    if (site?.platform === 'rsc') {
      scrapePageBtn.disabled = true;
      scrapePageBtn.textContent = 'Przewijam listę...';
    }
    let listRes;
    try {
      listRes = await sendToTab('GET_LIST_OFFERS');
    } finally {
      scrapePageBtn.disabled = false;
      scrapePageBtn.textContent = prevLabel;
    }
    if (!listRes?.offers?.length) {
      showError('Nie udało się odczytać ofert. Odśwież stronę i spróbuj ponownie.');
      return;
    }
    payload = { ...payload, offers: listRes.offers, siteId: listRes.siteId };
  } else {
    const site = typeof detectSite === 'function' ? detectSite(currentTab.url) : null;
    payload.siteId = site?.id;
  }

  const result = await chrome.runtime.sendMessage(payload);
  if (!result?.ok) {
    showError(result?.error || 'Błąd podczas scrapingu');
    return;
  }

  scraperHint.classList.remove('hidden');
  switchPopupTab('jobs');
  startPolling();
  await refreshStatus();
}

scrapePageBtn.addEventListener('click', () => startScrape('SCRAPE_LIST'));
scrapeAllPagesBtn.addEventListener('click', () => startScrape('SCRAPE_LIST_ALL'));

saveOneBtn.addEventListener('click', async () => {
  hideError();
  scraperHint.classList.add('hidden');

  const result = await sendToTab('TRIGGER_SAVE');
  if (!result?.ok) {
    showError('Nie udało się zapisać oferty');
    return;
  }

  scraperHint.classList.remove('hidden');
  switchPopupTab('jobs');
  startPolling();
  await refreshStatus();
});

refreshStatus().then(() => {
  chrome.runtime.sendMessage({ type: 'GET_STATUS' }).then((snapshot) => {
    if (hasActiveJobs(snapshot?.jobs)) {
      switchPopupTab('jobs');
    }
  });
});

renderPortalList();
init();
