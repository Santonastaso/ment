const MONTH_NAMES = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

export function safeLinkedInHref(value) {
  try {
    const link = (value || '').trim();
    const url = new URL(/^(?:[\w-]+\.)*linkedin\.com\//i.test(link) ? `https://${link}` : link);
    return url.protocol === 'https:' && !url.username && !url.password && /(^|\.)linkedin\.com$/i.test(url.hostname) ? url.href : null;
  } catch {
    return null;
  }
}

export function conciseHeadline(profile) {
  const repeated = [profile.current_role, profile.department, profile.program, profile.location,
    profile.cohort_year ? `class of ${profile.cohort_year}` : '']
    .filter(Boolean).map(value => value.toLowerCase());
  return (profile.linkedin_headline || '').split(/[|·]/)
    .map(part => part.trim())
    .filter(part => {
      const normalized = part.replace(/^essec\s+/i, '').toLowerCase();
      return normalized && normalized !== 'demo profile' && !repeated.some(value => normalized === value || normalized.includes(value));
    }).join(' · ');
}

// Group an already-sorted (reverse-chronological) career list into runs
// of consecutive entries that share the same company, LinkedIn-style.
// Entries without a company stand alone (their group contains just them).
export function groupCareerByCompany(entries) {
  const groups = [];
  for (const entry of entries) {
    const company = (entry.company || '').trim();
    const last = groups[groups.length - 1];
    if (company && last && last.company && last.company.toLowerCase() === company.toLowerCase()) {
      last.entries.push(entry);
    } else {
      groups.push({ company, entries: [entry] });
    }
  }
  return groups;
}

// Render a "Jun 2018 – Jul 2022" / "2018 – present" period label, handling
// year-only legacy data gracefully.
export function formatPeriod(startY, startM, endY, endM, presentLabel = 'present', months = MONTH_NAMES) {
  const fmt = (y, m) => {
    if (!y) return '';
    if (m && m >= 1 && m <= 12) return `${months[m - 1]} ${y}`;
    return String(y);
  };
  const start = fmt(startY, startM);
  const end = endY ? fmt(endY, endM) : presentLabel;
  if (!start && (!endY)) return '';
  if (!start) return end;
  return `${start} – ${end}`;
}

export function attachSkillEvidence(profile, evidence) {
  const bySkill = new Map();
  for (const item of evidence || []) {
    if (!bySkill.has(item.skill_id)) bySkill.set(item.skill_id, []);
    bySkill.get(item.skill_id).push(item);
  }
  const enrich = skill => {
    const rows = bySkill.get(skill.id) || [];
    return { ...skill, evidence: rows, session_count: rows.length };
  };
  const skills = (profile.skills || []).map(enrich);
  return { ...profile, skills, skillProgress: profile.skillProgress?.map(enrich) ?? skills };
}
