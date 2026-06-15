const DIR_DB_NAME = 'jjit-scraper';
const DIR_STORE = 'handles';
const DIR_KEY = 'exportDir';
const MAX_DATA_URL_BYTES = 1_500_000;

const DEFAULT_DOWNLOAD_SETTINGS = {
  downloadMode: 'subfolder',
  downloadSubfolder: 'job-scraps',
  askWhereToSave: false,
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

function buildDownloadPath(filename, subfolder) {
  const folder = sanitizeSubfolder(subfolder);
  return `${folder}/${filename}`;
}

function blobToBase64(blob) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const dataUrl = reader.result;
      resolve(dataUrl.split(',')[1]);
    };
    reader.onerror = reject;
    reader.readAsDataURL(blob);
  });
}

function contentToBlob(content, mimeType) {
  return new Blob([content], { type: mimeType });
}

function waitForDownload(downloadId) {
  return new Promise((resolve, reject) => {
    const timeout = setTimeout(() => {
      chrome.downloads.onChanged.removeListener(listener);
      reject(new Error('Timeout pobierania - sprawdź chrome://downloads'));
    }, 120000);

    function listener(delta) {
      if (delta.id !== downloadId) return;

      if (delta.state?.current === 'complete') {
        chrome.downloads.onChanged.removeListener(listener);
        clearTimeout(timeout);
        resolve(downloadId);
      }

      if (delta.state?.current === 'interrupted') {
        chrome.downloads.onChanged.removeListener(listener);
        clearTimeout(timeout);
        reject(new Error('Pobieranie przerwane - sprawdź ustawienia Chrome'));
      }

      if (delta.error) {
        chrome.downloads.onChanged.removeListener(listener);
        clearTimeout(timeout);
        reject(new Error(delta.error.current || 'Download failed'));
      }
    }

    chrome.downloads.onChanged.addListener(listener);

    chrome.downloads.search({ id: downloadId }, (items) => {
      if (items?.[0]?.state === 'complete') {
        chrome.downloads.onChanged.removeListener(listener);
        clearTimeout(timeout);
        resolve(downloadId);
      }
    });
  });
}

async function getDownloadPath(downloadId) {
  return new Promise((resolve) => {
    chrome.downloads.search({ id: downloadId }, (items) => {
      if (!items?.length) {
        resolve(null);
        return;
      }
      resolve(items[0].filename || null);
    });
  });
}

async function chromeDownload(filename, blob, saveAs) {
  const url = URL.createObjectURL(blob);
  let downloadId;

  try {
    downloadId = await new Promise((resolve, reject) => {
      chrome.downloads.download(
        { url, filename, saveAs: !!saveAs, conflictAction: 'uniquify' },
        (id) => {
          if (chrome.runtime.lastError) {
            reject(new Error(chrome.runtime.lastError.message));
            return;
          }
          if (!id) {
            reject(new Error('Nie udało się rozpocząć pobierania'));
            return;
          }
          resolve(id);
        }
      );
    });

    await waitForDownload(downloadId);
    const savedPath = await getDownloadPath(downloadId);
    return { method: 'chrome', path: savedPath || filename };
  } finally {
    setTimeout(() => URL.revokeObjectURL(url), 15000);
  }
}

async function triggerContentScriptDownload(tabId, filename, blob, mimeType) {
  if (!tabId) {
    throw new Error('Brak aktywnej karty - odśwież stronę justjoin.it i spróbuj ponownie');
  }

  const data = await blobToBase64(blob);
  const response = await chrome.tabs.sendMessage(tabId, {
    type: 'TRIGGER_DOWNLOAD',
    filename,
    data,
    mimeType,
  });

  if (!response?.ok) {
    throw new Error(response?.error || 'Content script nie odpowiedział - odśwież stronę');
  }

  return { method: 'content-script', path: filename };
}

async function ensureDirPermission(dirHandle) {
  const current = await dirHandle.queryPermission({ mode: 'readwrite' });
  return current === 'granted';
}

async function writeFileToCustomDir(filename, content, mimeType) {
  const dirHandle = await getExportDirectoryHandle();
  if (!dirHandle) {
    throw new Error('Nie wybrano folderu zapisu - ustaw go w opcjach wtyczki');
  }

  const permitted = await ensureDirPermission(dirHandle);
  if (!permitted) {
    throw new Error('Brak uprawnień do folderu - otwórz opcje wtyczki i ponów wybór folderu');
  }

  const fileHandle = await dirHandle.getFileHandle(filename, { create: true });
  const writable = await fileHandle.createWritable();
  await writable.write(new Blob([content], { type: mimeType }));
  await writable.close();
}

async function writeBlobToCustomDir(filename, blob) {
  const dirHandle = await getExportDirectoryHandle();
  if (!dirHandle) throw new Error('Nie wybrano folderu zapisu');

  const permitted = await ensureDirPermission(dirHandle);
  if (!permitted) throw new Error('Brak uprawnień do folderu');

  const fileHandle = await dirHandle.getFileHandle(filename, { create: true });
  const writable = await fileHandle.createWritable();
  await writable.write(blob);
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

async function openDownloadPage(offerCount, companyCount) {
  const url = chrome.runtime.getURL('download/download.html');
  const tabs = await chrome.tabs.query({ url });
  if (tabs.length > 0) {
    await chrome.tabs.update(tabs[0].id, { active: true });
    await chrome.tabs.reload(tabs[0].id);
  } else {
    await chrome.tabs.create({ url, active: true });
  }
}

async function clearPendingExport() {
  await chrome.storage.local.remove('pendingExport');
}

async function getPendingExport() {
  const { pendingExport } = await chrome.storage.local.get('pendingExport');
  return pendingExport || null;
}

async function exportFile(filename, blob, settings, tabId, offerCount, companyCount) {
  const displayName = filename.split('/').pop();
  await storePendingExport(displayName, blob, { offerCount, companyCount });

  if (settings.downloadMode === 'custom') {
    throw new Error('custom mode should use exportJsonToCustomDir');
  }

  await openDownloadPage(offerCount, companyCount);

  return {
    method: 'download-page',
    path: displayName,
    files: 1,
    pendingInPopup: true,
  };
}

async function exportJsonToCustomDir(filename, jsonString, settings) {
  await writeFileToCustomDir(filename, jsonString, 'application/json;charset=utf-8');
  return { method: 'custom', path: filename, files: 1, pendingInPopup: false };
}
