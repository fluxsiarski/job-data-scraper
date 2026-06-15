function normalizeSkill(skill) {
  return String(skill || '')
    .toLowerCase()
    .replace(/[^a-z0-9+#.]/g, '')
    .trim();
}

function parseUserSkills(skillsText) {
  if (!skillsText) return [];
  return skillsText
    .split(/[,;\n]/)
    .map((s) => s.trim())
    .filter(Boolean);
}

function matchSkills(requiredSkills, userSkillsText) {
  const required = (requiredSkills || []).map((s) => String(s).trim()).filter(Boolean);
  const userSkills = parseUserSkills(userSkillsText);

  if (required.length === 0) {
    return {
      hasProfile: userSkills.length > 0,
      matched: [],
      missing: [],
      percent: null,
      verdict: userSkills.length > 0 ? 'Brak wymaganych skills w ogłoszeniu - sprawdź opis ręcznie.' : null,
    };
  }

  if (userSkills.length === 0) {
    return {
      hasProfile: false,
      matched: [],
      missing: required,
      percent: null,
      verdict: null,
    };
  }

  const normalizedUser = userSkills.map(normalizeSkill);
  const matched = [];
  const missing = [];

  for (const skill of required) {
    const norm = normalizeSkill(skill);
    const found = normalizedUser.some(
      (u) => u === norm || u.includes(norm) || norm.includes(u)
    );
    if (found) matched.push(skill);
    else missing.push(skill);
  }

  const percent = Math.round((matched.length / required.length) * 100);
  let verdict = '';
  if (percent >= 80) verdict = `${percent}% - dobra oferta do aplikacji`;
  else if (percent >= 50) verdict = `${percent}% - częściowe dopasowanie, rozważ aplikację`;
  else verdict = `${percent}% - słabe dopasowanie, lepiej nie aplikować`;

  return { hasProfile: true, matched, missing, percent, verdict };
}
