const subtitle = document.getElementById('subtitle');
const filenameBox = document.getElementById('filename-box');
const statsEl = document.getElementById('stats');
const downloadBtn = document.getElementById('download-btn');
const statusEl = document.getElementById('status');

function base64ToBlob(base64, mimeType) {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return new Blob([bytes], { type: mimeType });
}

function setStatus(msg, type = '') {
  statusEl.textContent = msg;
  statusEl.className = type;
}

function sanitizeSubfolder(name) {
  return String(name || 'job-scraps')
    .replace(/[\\/:*?"<>|]/g, '')
    .trim() || 'job-scraps';
}

async function loadExport() {
  const [{ pendingExport, downloadPageMeta }, settings] = await Promise.all([
    chrome.storage.local.get(['pendingExport', 'downloadPageMeta']),
    chrome.storage.sync.get({
      downloadMode: 'subfolder',
      downloadSubfolder: 'job-scraps',
    }),
  ]);

  if (!pendingExport?.dataBase64) {
    subtitle.textContent = 'Brak przygotowanego pliku';
    setStatus('Zescrapuj oferty ponownie z wtyczki.', 'err');
    return null;
  }

  subtitle.textContent = 'Kliknij przycisk poniżej, aby zapisać plik na dysku:';
  filenameBox.textContent = pendingExport.filename;
  filenameBox.classList.remove('hidden');

  const count = downloadPageMeta?.offerCount || '?';
  const companies = downloadPageMeta?.companyCount || '?';
  statsEl.textContent = `Firm: ${companies} · ofert: ${count} · format: jeden JSON pogrupowany po firmach`;
  statsEl.classList.remove('hidden');

  downloadBtn.disabled = false;
  downloadBtn.focus();

  return { pendingExport, settings };
}

async function triggerDownload() {
  const data = await loadExport();
  if (!data) return;

  const { pendingExport, settings } = data;
  downloadBtn.disabled = true;
  downloadBtn.textContent = 'Pobieram...';
  setStatus('');

  const blob = base64ToBlob(pendingExport.dataBase64, pendingExport.mimeType || 'application/json');
  const url = URL.createObjectURL(blob);

  const saveAs = settings.downloadMode === 'ask';
  const filename = saveAs
    ? pendingExport.filename
    : `${sanitizeSubfolder(settings.downloadSubfolder)}/${pendingExport.filename}`;

  const tryAnchor = () => {
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = pendingExport.filename;
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
    setStatus(`Pobrano: ${pendingExport.filename} - sprawdź folder Pobrane (Cmd+J)`, 'ok');
    downloadBtn.textContent = '⬇ Pobierz JSON';
    downloadBtn.disabled = false;
  };

  try {
    const downloadId = await new Promise((resolve, reject) => {
      chrome.downloads.download(
        { url, filename, saveAs, conflictAction: 'uniquify' },
        (id) => {
          if (chrome.runtime.lastError) {
            reject(new Error(chrome.runtime.lastError.message));
            return;
          }
          resolve(id);
        }
      );
    });

    await new Promise((resolve, reject) => {
      const timeout = setTimeout(() => {
        chrome.downloads.onChanged.removeListener(listener);
        resolve();
      }, 30000);

      function listener(delta) {
        if (delta.id !== downloadId) return;
        if (delta.state?.current === 'complete') {
          chrome.downloads.onChanged.removeListener(listener);
          clearTimeout(timeout);
          resolve();
        }
        if (delta.state?.current === 'interrupted' || delta.error) {
          chrome.downloads.onChanged.removeListener(listener);
          clearTimeout(timeout);
          reject(new Error('Pobieranie przerwane'));
        }
      }
      chrome.downloads.onChanged.addListener(listener);
    });

    chrome.downloads.search({ id: downloadId }, (items) => {
      const path = items?.[0]?.filename || filename;
      setStatus(`Zapisano: ${path}`, 'ok');
    });

    downloadBtn.textContent = '✅ Pobrano - kliknij ponownie jeśli potrzeba';
    downloadBtn.disabled = false;
  } catch (err) {
    console.warn('chrome.downloads failed, using anchor:', err);
    tryAnchor();
  } finally {
    setTimeout(() => URL.revokeObjectURL(url), 30000);
  }
}

downloadBtn.addEventListener('click', triggerDownload);

loadExport();
