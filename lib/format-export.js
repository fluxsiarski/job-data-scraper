function toSlimOffer(merged, bodyText, skillMatch) {
  const locations = merged.multilocation?.length
    ? [...new Set(merged.multilocation.map((m) => m.city).filter(Boolean))]
    : merged.city
      ? [merged.city]
      : [];

  let match = null;
  if (skillMatch?.hasProfile && skillMatch.percent != null) {
    match = {
      percent: skillMatch.percent,
      has: skillMatch.matched,
      missing: skillMatch.missing,
      verdict: skillMatch.verdict,
    };
  }

  return {
    title: merged.title,
    url: merged.url,
    applyUrl: merged.applyUrl || null,
    city: merged.city || null,
    locations,
    workMode: formatLabel(merged.workplaceType),
    workTime: formatLabel(merged.workingTime),
    seniority: formatLabel(merged.experienceLevel),
    salary: merged.employmentTypesText || formatSalary(merged.employmentTypes),
    requiredSkills: merged.requiredSkills || [],
    niceToHaveSkills: merged.niceToHaveSkills || [],
    languages: (merged.languages || []).map(
      (l) => `${(l.code || '').toUpperCase()} ${(l.level || '').toUpperCase()}`
    ),
    category: merged.category?.name || null,
    publishedAt: merged.publishedAt?.split('T')[0] || null,
    expiresAt: merged.expiredAt?.split('T')[0] || null,
    remoteInterview: merged.remoteInterview ?? null,
    description: bodyText || null,
    match,
  };
}

function buildGroupedExport(processedItems, meta = {}) {
  const companyMap = new Map();

  for (const item of processedItems) {
    const name = item.companyName || 'Brak danych';

    if (!companyMap.has(name)) {
      companyMap.set(name, {
        name,
        website: item.companyUrl || null,
        size: item.companySize || null,
        offers: [],
      });
    }

    const company = companyMap.get(name);
    if (!company.website && item.companyUrl) company.website = item.companyUrl;
    if (!company.size && item.companySize) company.size = item.companySize;
    company.offers.push(item.offer);
  }

  const companies = [...companyMap.values()]
    .map((c) => ({ ...c, offerCount: c.offers.length }))
    .sort((a, b) => a.name.localeCompare(b.name, 'pl'));

  const totalOffers = processedItems.length;

  return {
    meta: {
      exportedAt: new Date().toISOString(),
      source: meta.source || 'jobs',
      label: meta.batchLabel || null,
      totalOffers,
      totalCompanies: companies.length,
    },
    companies,
  };
}

function buildExportFilename(batchLabel, site) {
  const date = new Date().toISOString().split('T')[0];
  const base = batchLabel ? slugifyFilename(batchLabel) : `${site?.exportPrefix || 'jobs'}-export`;
  return `${base}-${date}.json`;
}

function buildExportJsonString(processedItems, meta) {
  return JSON.stringify(buildGroupedExport(processedItems, meta), null, 2);
}
