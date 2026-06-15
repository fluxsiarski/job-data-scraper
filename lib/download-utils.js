const DIR_DB_NAME = 'job-board-scraper';
const DIR_STORE = 'handles';
const DIR_KEY = 'exportDir';

const DEFAULT_DOWNLOAD_SETTINGS = {
  downloadMode: 'subfolder',
  downloadSubfolder: 'job-scraps',
};

function openDirDb() {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DIR_DB_NAME, 1);
    req.onupgradeneeded = () => {
      if (!req.result.objectStoreNames.contains(DIR_STORE)) {
        req.result.createObjectStore(DIR_STORE);
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function saveExportDirectoryHandle(handle) {
  const db = await openDirDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(DIR_STORE, 'readwrite');
    tx.objectStore(DIR_STORE).put(handle, DIR_KEY);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

async function getExportDirectoryHandle() {
  const db = await openDirDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(DIR_STORE, 'readonly');
    const req = tx.objectStore(DIR_STORE).get(DIR_KEY);
    req.onsuccess = () => resolve(req.result || null);
    req.onerror = () => reject(req.error);
  });
}

async function clearExportDirectoryHandle() {
  const db = await openDirDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(DIR_STORE, 'readwrite');
    tx.objectStore(DIR_STORE).delete(DIR_KEY);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

async function getDownloadSettings() {
  return new Promise((resolve) => {
    chrome.storage.sync.get(DEFAULT_DOWNLOAD_SETTINGS, resolve);
  });
}

function sanitizeSubfolder(name) {
  return String(name || 'job-scraps')
    .replace(/[\\/:*?"<>|]/g, '')
    .replace(/^\.+/, '')
    .trim() || 'job-scraps';
}

function blobToBase64(blob) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result.split(',')[1]);
    reader.onerror = reject;
    reader.readAsDataURL(blob);
  });
}

async function ensureDirPermission(dirHandle) {
  let perm = await dirHandle.queryPermission({ mode: 'readwrite' });
  if (perm === 'granted') return true;
  perm = await dirHandle.requestPermission({ mode: 'readwrite' });
  return perm === 'granted';
}

async function writeFileToCustomDir(filename, content, mimeType) {
  const dirHandle = await getExportDirectoryHandle();
  if (!dirHandle) {
    throw new Error('Nie wybrano folderu zapisu — ustaw go w opcjach wtyczki');
  }

  const permitted = await ensureDirPermission(dirHandle);
  if (!permitted) {
    throw new Error('Brak uprawnień do folderu — otwórz opcje wtyczki i ponów wybór folderu');
  }

  const fileHandle = await dirHandle.getFileHandle(filename, { create: true });
  const writable = await fileHandle.createWritable();
  await writable.write(new Blob([content], { type: mimeType }));
  await writable.close();
}

async function storePendingExport(filename, blob, meta = {}) {
  const dataBase64 = await blobToBase64(blob);
  await chrome.storage.local.set({
    pendingExport: {
      filename,
      dataBase64,
      mimeType: 'application/json',
      createdAt: Date.now(),
    },
    downloadPageMeta: {
      offerCount: meta.offerCount || 0,
      companyCount: meta.companyCount || 0,
      createdAt: Date.now(),
    },
  });
}

async function openDownloadPage() {
  const url = chrome.runtime.getURL('download/download.html');
  const tabs = await chrome.tabs.query({ url });
  if (tabs.length > 0) {
    await chrome.tabs.update(tabs[0].id, { active: true });
    await chrome.tabs.reload(tabs[0].id);
  } else {
    await chrome.tabs.create({ url, active: true });
  }
}

async function exportFile(filename, blob, settings, _tabId, offerCount, companyCount) {
  const displayName = filename.split('/').pop();
  await storePendingExport(displayName, blob, { offerCount, companyCount });

  if (settings.downloadMode === 'custom') {
    throw new Error('Tryb własnego folderu wymaga exportJsonToCustomDir');
  }

  await openDownloadPage();

  return {
    method: 'download-page',
    path: displayName,
    files: 1,
    pendingInPopup: true,
  };
}

async function exportJsonToCustomDir(filename, jsonString) {
  await writeFileToCustomDir(filename, jsonString, 'application/json;charset=utf-8');
  return { method: 'custom', path: filename, files: 1, pendingInPopup: false };
}
