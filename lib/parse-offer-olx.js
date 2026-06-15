function mergeOlxOffer(listOffer, detailOffer) {
  const list = listOffer || {};
  const detail = detailOffer || {};

  const params = detail.params || list.params || [];
  const salaryParam = Array.isArray(params)
    ? params.find((p) => p.key === 'salary' || p.name === 'salary')
    : null;
  const salary = detail.salary || list.salary || salaryParam?.value || null;

  return {
    platform: 'olx',
    guid: String(detail.id || list.id || list.slug),
    slug: String(detail.id || list.id || list.slug),
    title: detail.title || list.title || 'Brak tytułu',
    companyName:
      detail.employer?.companyName ||
      detail.user?.company_name ||
      detail.user?.name ||
      list.companyName ||
      'Brak danych',
    companyUrl: detail.employer?.slug
      ? `https://${detail.employer.slug}.olx.pl`
      : list.companyUrl || null,
    companySize: null,
    city: detail.location?.cityName || detail.location?.city?.name || list.city || null,
    district: detail.location?.districtName || list.district || null,
    workplaceType: olxParamValue(params, 'workplace') || list.workplaceType || null,
    workingTime: olxParamValue(params, 'type') || olxParamValue(params, 'availability') || list.workingTime || null,
    experienceLevel: olxParamValue(params, 'experience') || list.experienceLevel || null,
    contractType: olxParamValue(params, 'agreement') || list.contractType || null,
    employmentTypes: [],
    employmentTypesText: olxSalaryText(salary, params) || list.salary || list.employmentTypesText || 'Nie podano',
    requiredSkills: list.requiredSkills || [],
    niceToHaveSkills: list.niceToHaveSkills || [],
    languages: [],
    bodyHtml: detail.description || list.body || '',
    applyUrl: detail.external_url || detail.externalUrl || detail.applyUrl || list.applyUrl || null,
    publishedAt: detail.created_time || detail.createdTime || list.publishedAt || null,
    expiredAt: detail.valid_to || detail.validToTime || list.expiredAt || null,
    remoteInterview: olxParamValue(params, 'remote_recruitment') === 'tak' || list.remoteInterview || null,
    multilocation: [],
    category: detail.category?.type || detail.category?.name || list.category || null,
    url: detail.url
      ? (detail.url.startsWith('http') ? detail.url : `https://www.olx.pl${detail.url}`)
      : list.url,
    params: (params || []).map((p) => ({
      key: p.key || p.name,
      label: p.value?.label || p.value?.key || p.value,
    })),
    scrapedAt: new Date().toISOString(),
  };
}

function toSlimOlxOffer(merged, bodyText, skillMatch) {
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
    district: merged.district || null,
    locations: merged.city ? [merged.city] : [],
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
    remoteInterview: merged.remoteInterview ?? null,
    params: merged.params || [],
    description: bodyText || null,
    match,
  };
}
