function mergePracujOffer(listOffer, detailOffer) {
  const list = listOffer || {};
  const detail = detailOffer || {};

  const locations = detail.locations?.length ? detail.locations : list.locations || [];
  const requiredSkills = pickSkills(detail.requiredSkills, list.requiredSkills);
  const niceToHaveSkills = pickSkills(detail.niceToHaveSkills, list.niceToHaveSkills);

  return {
    platform: 'pracuj',
    guid: detail.guid || list.guid || detail.slug || list.slug,
    slug: detail.slug || list.slug,
    title: detail.title || list.title || 'Brak tytułu',
    companyName: detail.companyName || list.companyName || 'Brak danych',
    companyUrl: detail.companyUrl || list.companyUrl || null,
    companySize: null,
    city: detail.city || list.city || locations[0] || null,
    district: null,
    workplaceType: detail.workplaceType || list.workplaceType || null,
    workingTime: detail.workingTime || list.workingTime || null,
    experienceLevel: detail.experienceLevel || list.experienceLevel || null,
    contractType: detail.contractType || list.contractType || null,
    employmentTypes: detail.employmentTypes?.length ? detail.employmentTypes : list.employmentTypes || [],
    employmentTypesText:
      detail.employmentTypesText || detail.salary || list.employmentTypesText || list.salary || 'Nie podano',
    requiredSkills,
    niceToHaveSkills,
    languages: [],
    bodyHtml: detail.body || list.body || '',
    applyUrl: detail.applyUrl || list.applyUrl || null,
    publishedAt: detail.publishedAt || list.publishedAt || null,
    expiredAt: detail.expiredAt || list.expiredAt || null,
    remoteInterview: null,
    multilocation: locations.map((city) => ({ city })),
    category: detail.category || list.category || null,
    url: detail.url || list.url || null,
    scrapedAt: new Date().toISOString(),
  };
}

function toSlimPracujOffer(merged, bodyText, skillMatch) {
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
    workMode: merged.workplaceType || '-',
    workTime: merged.workingTime || '-',
    seniority: merged.experienceLevel || '-',
    contractType: merged.contractType || null,
    salary: merged.employmentTypesText || formatSalary(merged.employmentTypes),
    requiredSkills: merged.requiredSkills || [],
    niceToHaveSkills: merged.niceToHaveSkills || [],
    languages: [],
    category: merged.category || null,
    publishedAt: merged.publishedAt?.split?.('T')?.[0] || merged.publishedAt || null,
    expiresAt: merged.expiredAt?.split?.('T')?.[0] || merged.expiredAt || null,
    remoteInterview: null,
    description: bodyText || null,
    match,
  };
}
