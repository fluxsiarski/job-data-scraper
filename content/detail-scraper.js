const BUTTON_ID = 'job-board-scraper-save-btn';

function getPageInfo(pageUrl) {
  const site = detectSite(pageUrl || location.href);
  if (!site) return { pageType: 'unknown', siteId: null, count: 0 };

  const path = new URL(pageUrl || location.href).pathname;
  if (site.detailPattern.test(path)) {
    return { pageType: 'detail', siteId: site.id, count: 1 };
  }

  return { pageType: 'unknown', siteId: site.id, count: 0 };
}

function createSaveButton() {
  if (document.getElementById(BUTTON_ID)) return;

  const btn = document.createElement('button');
  btn.id = BUTTON_ID;
  btn.textContent = 'Zapisz ofertę';
  Object.assign(btn.style, {
    position: 'fixed',
    bottom: '24px',
    right: '24px',
    zIndex: '99999',
    padding: '12px 18px',
    fontSize: '14px',
    fontWeight: '600',
    border: 'none',
    borderRadius: '8px',
    background: '#524de1',
    color: '#fff',
    cursor: 'pointer',
    boxShadow: '0 4px 12px rgba(0,0,0,0.25)',
  });

  btn.addEventListener('click', () => saveCurrentOffer(btn));
  document.body.appendChild(btn);
}

function setButtonState(btn, text, disabled) {
  btn.textContent = text;
  btn.disabled = disabled;
  btn.style.opacity = disabled ? '0.7' : '1';
}

function buildOfferHint(site) {
  const url = window.location.href;

  if (site?.platform === 'olx') {
    const olxJob = parseOlxJobFromDetailPage(document);
    if (olxJob) return olxJob;

    const card = document.querySelector('[data-testid="l-card"], [data-cy="l-card"]');
    const numericId = card?.getAttribute('id');
    return {
      platform: 'olx',
      id: numericId ? Number(numericId) || numericId : null,
      slug: numericId ? String(numericId) : null,
      title: document.title,
      url,
    };
  }

  const slug = getSlugFromUrl(url, site);
  const jsonLd = parseJsonLdOffer(document);
  return {
    slug,
    title: jsonLd?.title || document.title,
    companyName: jsonLd?.hiringOrganization?.name,
    requiredSkills: [],
    niceToHaveSkills: [],
  };
}

async function buildOfferHintAsync(site) {
  if (site?.platform === 'olx') {
    const olxJob = await parseOlxJobFromDetailPageAsync(document);
    if (olxJob) return olxJob;
  }

  return buildOfferHint(site);
}

async function saveCurrentOffer(btn) {
  const site = detectSite(window.location.href);
  const offer = await buildOfferHintAsync(site);
  if (!offer?.slug && !offer?.id) {
    if (btn) setButtonState(btn, 'Nie można odczytać oferty', false);
    return false;
  }

  setButtonState(btn, 'Zapisuję...', true);

  const jsonLd = site?.platform !== 'olx' ? parseJsonLdOffer(document) : null;

  try {
    const response = await chrome.runtime.sendMessage({
      type: 'SCRAPE_ONE',
      offer,
      slug: offer.slug,
      jsonLd,
      siteId: site?.id,
      pageUrl: window.location.href,
    });

    if (!response?.ok) {
      setButtonState(btn, 'Błąd zapisu', false);
      setTimeout(() => setButtonState(btn, 'Zapisz ofertę', false), 2500);
      return false;
    }

    await waitForScrapeComplete();

    const status = await chrome.runtime.sendMessage({ type: 'GET_STATUS' });
    if (status?.state?.downloadError || status?.state?.failed > 0) {
      setButtonState(btn, 'Błąd zapisu', false);
      setTimeout(() => setButtonState(btn, 'Zapisz ofertę', false), 2500);
      return false;
    }

    setButtonState(btn, 'Zapisano', false);
    setTimeout(() => setButtonState(btn, 'Zapisz ofertę', false), 2500);
    return true;
  } catch {
    setButtonState(btn, 'Błąd zapisu', false);
    setTimeout(() => setButtonState(btn, 'Zapisz ofertę', false), 2500);
    return false;
  }
}

function waitForScrapeComplete() {
  return new Promise((resolve) => {
    const check = async () => {
      const res = await chrome.runtime.sendMessage({ type: 'GET_STATUS' });
      if (!res?.state?.running && !res?.state?.saving) {
        resolve();
        return;
      }
      setTimeout(check, 400);
    };
    check();
  });
}

async function maybeAutoSave() {
  const settings = await chrome.storage.sync.get({ autoSave: false });
  if (!settings.autoSave) return;

  const site = detectSite(window.location.href);
  const offer = await buildOfferHintAsync(site);
  const key = `autosaved_${offer.slug || offer.id}`;
  if (!key.replace('autosaved_', '')) return;

  const stored = await chrome.storage.local.get(key);
  if (stored[key]) return;

  const btn = document.getElementById(BUTTON_ID);
  const ok = await saveCurrentOffer(btn || createSaveButtonAndGet());
  if (ok) await chrome.storage.local.set({ [key]: Date.now() });
}

function createSaveButtonAndGet() {
  createSaveButton();
  return document.getElementById(BUTTON_ID);
}

chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  if (message.type === 'GET_PAGE_TYPE') {
    sendResponse(getPageInfo(location.href));
    return false;
  }

  if (message.type === 'TRIGGER_SAVE') {
    const btn = document.getElementById(BUTTON_ID) || createSaveButtonAndGet();
    saveCurrentOffer(btn).then((ok) => sendResponse({ ok: !!ok }));
    return true;
  }

  return false;
});

createSaveButton();
maybeAutoSave();
