const DIR_DB_NAME = 'job-board-scraper';
const DIR_STORE = 'handles';
const DIR_KEY = 'exportDir';

const DEFAULT_DOWNLOAD_SETTINGS = {
  downloadMode: 'subfolder',
  downloadSubfolder: 'job-scraps',
  keepExportsAfterDownload: false,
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

async function blobToBase64(blob) {
  const buffer = await blob.arrayBuffer();
  const bytes = new Uint8Array(buffer);
  const chunkSize = 8192;
  let binary = '';
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode.apply(null, bytes.subarray(i, i + chunkSize));
  }
  return btoa(binary);
}

function base64ToBlob(base64, mimeType) {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return new Blob([bytes], { type: mimeType });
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

async function getPendingExportsMap() {
  const { pendingExports } = await chrome.storage.local.get('pendingExports');
  return pendingExports && typeof pendingExports === 'object' ? pendingExports : {};
}

async function storePendingExport(exportId, filename, dataBase64, meta = {}) {
  const pendingExports = await getPendingExportsMap();
  pendingExports[exportId] = {
    id: exportId,
    filename,
    dataBase64,
    mimeType: 'application/json',
    createdAt: Date.now(),
    downloaded: false,
    ...meta,
  };
  await chrome.storage.local.set({ pendingExports });
}

async function markExportDownloaded(exportId) {
  const pendingExports = await getPendingExportsMap();
  if (pendingExports[exportId]) {
    pendingExports[exportId].downloaded = true;
    await chrome.storage.local.set({ pendingExports });
  }
}

async function removePendingExport(exportId) {
  const pendingExports = await getPendingExportsMap();
  if (pendingExports[exportId]) {
    delete pendingExports[exportId];
    await chrome.storage.local.set({ pendingExports });
  }
}

async function dismissPendingExport(exportId) {
  await removePendingExport(exportId);
  return { ok: true, exportId };
}

async function shouldKeepExportsAfterDownload() {
  const settings = await getDownloadSettings();
  return settings.keepExportsAfterDownload === true;
}

async function afterSuccessfulDownload(exportId) {
  if (await shouldKeepExportsAfterDownload()) {
    await markExportDownloaded(exportId);
  } else {
    await removePendingExport(exportId);
  }
}

async function listPendingExports() {
  const pendingExports = await getPendingExportsMap();
  return Object.values(pendingExports).sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
}

function buildDownloadFilename(displayName, settings) {
  const saveAs = settings.downloadMode === 'ask';
  if (saveAs) return { filename: displayName, saveAs: true };
  return {
    filename: `${sanitizeSubfolder(settings.downloadSubfolder)}/${displayName}`,
    saveAs: false,
  };
}

function downloadBlobUrl(url, filename, saveAs) {
  return new Promise((resolve, reject) => {
    chrome.downloads.download(
      { url, filename, saveAs, conflictAction: 'uniquify' },
      (downloadId) => {
        if (chrome.runtime.lastError) {
          reject(new Error(chrome.runtime.lastError.message));
          return;
        }
        resolve(downloadId);
      }
    );
  });
}

function buildDataDownloadUrl(dataBase64, mimeType = 'application/json') {
  return `data:${mimeType};base64,${dataBase64}`;
}

async function triggerBackgroundDownload(exportId, displayName, dataBase64, settings, mimeType = 'application/json') {
  const url = buildDataDownloadUrl(dataBase64, mimeType);
  const { filename, saveAs } = buildDownloadFilename(displayName, settings);
  await downloadBlobUrl(url, filename, saveAs);
  await afterSuccessfulDownload(exportId);
  return { ok: true, filename, removed: !(await shouldKeepExportsAfterDownload()) };
}

async function downloadPendingExport(exportId) {
  const pendingExports = await getPendingExportsMap();
  const entry = pendingExports[exportId];
  if (!entry?.dataBase64) {
    throw new Error('Brak pliku do pobrania');
  }

  const settings = await getDownloadSettings();
  const result = await triggerBackgroundDownload(
    exportId,
    entry.filename,
    entry.dataBase64,
    settings,
    entry.mimeType || 'application/json'
  );
  return { ok: true, ...result, exportId };
}

async function downloadAllPendingExports(onlyNotDownloaded = false) {
  const exports = await listPendingExports();
  const settings = await getDownloadSettings();
  const targets = onlyNotDownloaded ? exports.filter((e) => !e.downloaded) : exports;

  if (!targets.length) {
    return { ok: true, count: 0, failed: 0 };
  }

  let count = 0;
  let failed = 0;

  for (const entry of targets) {
    try {
      await triggerBackgroundDownload(
        entry.id,
        entry.filename,
        entry.dataBase64,
        settings,
        entry.mimeType || 'application/json'
      );
      count += 1;
      await sleep(300);
    } catch (err) {
      console.warn('Download failed:', entry.filename, err.message);
      failed += 1;
    }
  }

  return { ok: count > 0 && failed === 0, count, failed };
}

function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

async function exportFile(exportId, filename, blob, settings, offerCount, companyCount, meta = {}) {
  const displayName = filename.split('/').pop();
  const dataBase64 = await blobToBase64(blob);
  await storePendingExport(exportId, displayName, dataBase64, {
    offerCount,
    companyCount,
    ...meta,
  });

  let autoDownloaded = false;
  let autoDownloadError = null;

  try {
    await triggerBackgroundDownload(exportId, displayName, dataBase64, settings);
    autoDownloaded = true;
  } catch (err) {
    autoDownloadError = err.message;
    console.warn('Auto-download failed, file kept in storage:', err.message);
  }

  return {
    method: autoDownloaded ? 'auto-download' : 'pending',
    exportId,
    path: displayName,
    files: 1,
    pendingInPopup: !autoDownloaded || Boolean(autoDownloadError),
    autoDownloaded,
    autoDownloadError,
  };
}

async function exportJsonToCustomDir(filename, jsonString, meta = {}) {
  await writeFileToCustomDir(filename, jsonString, 'application/json;charset=utf-8');
  return {
    method: 'custom',
    path: filename,
    files: 1,
    pendingInPopup: false,
    autoDownloaded: true,
    ...meta,
  };
}
