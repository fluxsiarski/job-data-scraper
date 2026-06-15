function formatOfferTxt(offer, bodyText, skillMatch) {
  const lines = [];

  lines.push(`=== ${offer.title} ===`);
  lines.push(`Firma: ${offer.companyName}`);
  if (offer.url) lines.push(`URL: ${offer.url}`);
  lines.push(
    `Miasto: ${offer.city || '-'} | ${formatLabel(offer.workplaceType)} | ${formatLabel(offer.workingTime)}`
  );
  lines.push(
    `Doświadczenie: ${formatLabel(offer.experienceLevel)} | Pensja: ${formatSalary(offer.employmentTypes)}`
  );
  lines.push(`Wymagane skills: ${(offer.requiredSkills || []).join(', ') || '-'}`);
  lines.push(`Nice-to-have: ${(offer.niceToHaveSkills || []).join(', ') || '-'}`);
  lines.push(`Języki: ${formatLanguages(offer.languages)}`);
  if (offer.expiredAt) lines.push(`Ważna do: ${offer.expiredAt.split('T')[0]}`);
  if (offer.publishedAt) lines.push(`Opublikowano: ${offer.publishedAt.split('T')[0]}`);
  lines.push('');

  if (skillMatch?.hasProfile && skillMatch.verdict) {
    lines.push('--- DOPASOWANIE ---');
    lines.push(`Masz: ${skillMatch.matched.join(', ') || '-'}`);
    lines.push(`Brakuje: ${skillMatch.missing.join(', ') || '-'}`);
    lines.push(`Ocena: ${skillMatch.verdict}`);
    lines.push('');
  } else if (skillMatch?.verdict) {
    lines.push('--- DOPASOWANIE ---');
    lines.push(skillMatch.verdict);
    lines.push('');
  }

  lines.push('--- OPIS ---');
  lines.push(bodyText || '(brak opisu)');
  lines.push('');

  if (offer.applyUrl) {
    lines.push('--- APLIKUJ ---');
    lines.push(offer.applyUrl);
  }

  lines.push('');
  lines.push(`Zescrapowano: ${offer.scrapedAt}`);

  return lines.join('\n');
}
