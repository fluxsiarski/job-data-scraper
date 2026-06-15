function pickSkills(primary, fallback) {
  const a = Array.isArray(primary) ? primary.filter(Boolean) : [];
  if (a.length > 0) return a;
  return Array.isArray(fallback) ? fallback.filter(Boolean) : [];
}

function mergeOffer(listOffer, detailOffer) {
  const list = listOffer || {};
  const detail = detailOffer || {};

  return {
    guid: detail.guid || list.guid || null,
    slug: detail.slug || list.slug || null,
    title: detail.title || list.title || 'Unknown',
    companyName: detail.companyName || list.companyName || 'Unknown',
    companyUrl: detail.companyUrl || list.companyUrl || null,
    companySize: detail.companySize || list.companySize || null,
    city: detail.city || list.city || null,
    street: detail.street || list.street || null,
    workplaceType: detail.workplaceType || list.workplaceType || null,
    workingTime: detail.workingTime || list.workingTime || null,
    experienceLevel: detail.experienceLevel || list.experienceLevel || null,
    employmentTypes: detail.employmentTypes?.length ? detail.employmentTypes : list.employmentTypes || [],
    requiredSkills: pickSkills(list.requiredSkills, detail.requiredSkills),
    niceToHaveSkills: pickSkills(list.niceToHaveSkills, detail.niceToHaveSkills),
    languages: detail.languages || list.languages || [],
    bodyHtml: detail.body || list.body || '',
    applyUrl: detail.applyUrl || list.applyUrl || null,
    publishedAt: detail.publishedAt || list.publishedAt || null,
    lastPublishedAt: detail.lastPublishedAt || list.lastPublishedAt || null,
    expiredAt: detail.expiredAt || list.expiredAt || null,
    remoteInterview: detail.remoteInterview ?? list.remoteInterview ?? null,
    multilocation: detail.multilocation || list.multilocation || [],
    category: detail.category || list.category || null,
    url: detail.slug
      ? `https://justjoin.it/job-offer/${detail.slug}`
      : list.slug
        ? `https://justjoin.it/job-offer/${list.slug}`
        : null,
    scrapedAt: new Date().toISOString(),
  };
}

function formatSalary(employmentTypes) {
  if (!employmentTypes?.length) return 'Nie podano';

  const parts = employmentTypes.map((et) => {
    const from = et.from ?? et.fromPln;
    const to = et.to ?? et.toPln;
    const currency = (et.currency || 'PLN').toUpperCase();
    const unit = et.unit === 'hour' ? 'h' : et.unit === 'year' ? 'rok' : 'mies.';
    const gross = et.gross ? 'brutto' : 'netto';
    const type = et.type || et.label || '';

    if (from == null && to == null) return `${type} - nie podano`.trim();
    if (from != null && to != null && from !== to) {
      return `${from}–${to} ${currency}/${unit} (${gross})`;
    }
    const val = from ?? to;
    return `${val} ${currency}/${unit} (${gross})`;
  });

  return parts.join('; ') || 'Nie podano';
}

function formatLabel(value) {
  if (!value) return '-';
  if (typeof value === 'string') return value;
  return value.label || value.value || '-';
}

function formatLanguages(languages) {
  if (!languages?.length) return '-';
  return languages
    .map((l) => `${(l.code || '').toUpperCase()} ${(l.level || '').toUpperCase()}`)
    .join(', ');
}

function slugifyFilename(text) {
  return String(text || 'offer')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-zA-Z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .toLowerCase()
    .slice(0, 60) || 'offer';
}

function buildFilename(offer) {
  const company = slugifyFilename(offer.companyName);
  const title = slugifyFilename(offer.title);
  const guidShort = (offer.guid || 'unknown').split('-')[0];
  return `${company}_${title}_${guidShort}`;
}
