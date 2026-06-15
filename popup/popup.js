const pageStatus = document.getElementById('page-status');
const listActions = document.getElementById('list-actions');
const detailActions = document.getElementById('detail-actions');
const scrapeAllBtn = document.getElementById('scrape-all-btn');
const saveOneBtn = document.getElementById('save-one-btn');
const offerCount = document.getElementById('offer-count');
const progressSection = document.getElementById('progress-section');
const progressFill = document.getElementById('progress-fill');
const progressText = document.getElementById('progress-text');
const recentLog = document.getElementById('recent-log');
const errorMsg = document.getElementById('error-msg');
const downloadResult = document.getElementById('download-result');
const downloadBtn = document.getElementById('download-btn');
const downloadHint = document.getElementById('download-hint');

let currentTab = null;
let pollInterval = null;
let keepAlivePort = null;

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

downloadBtn.addEventListener('click', async () => {
  const url = chrome.runtime.getURL('download/download.html');
  const tabs = await chrome.tabs.query({ url });
  if (tabs.length > 0) {
    await chrome.tabs.update(tabs[0].id, { active: true });
  } else {
    await chrome.tabs.create({ url, active: true });
  }
});

async function checkPendingExportOnLoad() {
  const { pendingExport } = await chrome.storage.local.get('pendingExport');
  if (pendingExport) {
    downloadBtn.classList.remove('hidden');
    downloadHint.classList.remove('hidden');
    downloadBtn.textContent = 'Otwórz stronę pobierania';
    downloadHint.textContent = `Plik gotowy: ${pendingExport.filename}`;
  }
}
function formatDownloadMessage(state) {
  if (state.downloadError) {
    return { text: `Błąd zapisu: ${state.downloadError}`, fail: true };
  }

  if (state.pendingInPopup || state.lastDownload?.method === 'download-page') {
    return {
      text: 'Otworzono kartę pobierania - kliknij „Pobierz JSON” na nowej karcie',
      fail: false,
      showButton: true,
    };
  }

  if (!state.lastDownload) return null;

  const d = state.lastDownload;
  if (d.method === 'custom') {
    return {
      text: `Zapisano ${d.files} plików do wybranego folderu`,
      fail: false,
    };
  }

  if (d.method === 'injected' || d.method === 'chrome') {
    return {
      text: `Zapisano: ${d.path} - sprawdź Pobrane (Cmd+J)`,
      fail: false,
    };
  }

  if (d.path) {
    return {
      text: `Zapisano: ${d.path} (${d.files || 1} plików)`,
      fail: false,
    };
  }

  return null;
}

function updateProgressUI(state) {
  if (!state.running && !state.saving && state.completed === 0 && !state.downloadError && !state.lastDownload && !state.pendingInPopup) {
    progressSection.classList.add('hidden');
    return;
  }

  progressSection.classList.remove('hidden');
  const pct = state.total > 0 ? Math.round((state.completed / state.total) * 100) : 0;
  progressFill.style.width = `${pct}%`;

  if (state.saving) {
    progressText.textContent = 'Tworzę plik JSON...';
  } else if (state.running) {
    progressText.textContent = `Scrapuję ${state.completed}/${state.total}...`;
  } else {
    progressText.textContent = `Gotowe: ${state.completed} zescrapowanych, ${state.failed} błędów`;
  }

  recentLog.innerHTML = '';
  for (const item of state.recent || []) {
    const li = document.createElement('li');
    li.className = item.ok ? 'ok' : 'fail';
    li.textContent = item.title + (item.error ? ` (${item.error})` : '');
    recentLog.appendChild(li);
  }

  const downloadMsg = formatDownloadMessage(state);
  if (downloadMsg) {
    downloadResult.textContent = downloadMsg.text;
    downloadResult.classList.toggle('fail', downloadMsg.fail);
    downloadResult.classList.remove('hidden');
    if (downloadMsg.fail) showError(downloadMsg.text);
  }

  if (state.pendingInPopup || downloadMsg?.showButton) {
    checkPendingExportOnLoad();
  }

  if (!state.running && !state.saving) {
    scrapeAllBtn.disabled = false;
    saveOneBtn.disabled = false;
    if (pollInterval) {
      clearInterval(pollInterval);
      pollInterval = null;
    }
    stopKeepAlive();
  }
}

function startPolling() {
  startKeepAlive();
  if (pollInterval) clearInterval(pollInterval);
  pollInterval = setInterval(async () => {
    const res = await chrome.runtime.sendMessage({ type: 'GET_STATUS' });
    if (res?.state) updateProgressUI(res.state);
  }, 500);
}

const SITE_LABELS = {
  justjoin: 'JustJoin.IT',
  rocketjobs: 'RocketJobs',
  olx: 'OLX Praca',
};

function isSupportedJobUrl(url) {
  return (
    url.includes('justjoin.it') ||
    url.includes('rocketjobs.pl') ||
    url.includes('olx.pl/praca') ||
    url.includes('olx.pl/oferta/praca')
  );
}

async function init() {
  currentTab = await getActiveTab();
  hideError();

  const url = currentTab?.url || '';

  if (!isSupportedJobUrl(url)) {
    pageStatus.textContent = 'Otwórz JustJoin.IT, RocketJobs lub OLX Praca';
    return;
  }

  const res = await sendToTab('GET_PAGE_TYPE');
  const siteLabel = SITE_LABELS[res?.siteId] || 'portalu';

  if (res?.pageType === 'detail') {
    pageStatus.textContent = `Oferta - ${siteLabel}`;
    detailActions.classList.remove('hidden');
    return;
  }

  if (res?.pageType === 'list') {
    const count = res?.count ?? 0;
    pageStatus.textContent = `Lista ofert - ${siteLabel}`;
    listActions.classList.remove('hidden');
    scrapeAllBtn.textContent = `Zescrapuj wszystkie (${count})`;
    offerCount.textContent = count > 0
      ? `${count} ofert na tej stronie (wg. aktualnych filtrów)`
      : 'Nie znaleziono ofert - odśwież stronę';
    return;
  }

  pageStatus.textContent = 'Nieobsługiwana strona';
}

scrapeAllBtn.addEventListener('click', async () => {
  hideError();
  downloadResult.classList.add('hidden');
  downloadBtn.classList.add('hidden');
  downloadHint.classList.add('hidden');
  scrapeAllBtn.disabled = true;
  startPolling();

  const listRes = await sendToTab('GET_LIST_OFFERS');
  if (!listRes?.offers?.length) {
    showError('Nie udało się odczytać ofert. Odśwież stronę i spróbuj ponownie.');
    scrapeAllBtn.disabled = false;
    stopKeepAlive();
    return;
  }

  const result = await chrome.runtime.sendMessage({
    type: 'SCRAPE_LIST',
    offers: listRes.offers,
    pageUrl: currentTab.url,
    tabId: currentTab.id,
    siteId: listRes.siteId,
  });

  if (!result?.ok) {
    showError(result?.error || 'Błąd podczas scrapingu');
    scrapeAllBtn.disabled = false;
    if (pollInterval) {
      clearInterval(pollInterval);
      pollInterval = null;
    }
  }
});

saveOneBtn.addEventListener('click', async () => {
  hideError();
  downloadResult.classList.add('hidden');
  downloadBtn.classList.add('hidden');
  downloadHint.classList.add('hidden');
  saveOneBtn.disabled = true;
  startPolling();

  const result = await sendToTab('TRIGGER_SAVE');

  if (!result?.ok) {
    const pageInfo = await sendToTab('GET_PAGE_TYPE');
    const bgResult = await chrome.runtime.sendMessage({
      type: 'SCRAPE_ONE',
      offer: {},
      tabId: currentTab.id,
      siteId: pageInfo?.siteId,
      pageUrl: currentTab.url,
    });
    if (!bgResult?.ok) {
      showError('Nie udało się zapisać oferty');
      saveOneBtn.disabled = false;
      if (pollInterval) {
        clearInterval(pollInterval);
        pollInterval = null;
      }
    }
  }
});

chrome.runtime.sendMessage({ type: 'GET_STATUS' }).then((res) => {
  if (res?.state) updateProgressUI(res.state);
});

checkPendingExportOnLoad();
init();
