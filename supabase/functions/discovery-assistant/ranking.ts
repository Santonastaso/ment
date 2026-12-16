export type Candidate = {
  id: string;
  name: string;
  role?: 'student' | 'alumnus';
  job_title?: string | null;
  department?: string | null;
  program?: string | null;
  cohort_year?: number | null;
  location?: string | null;
  seniority?: string | null;
  tenure_years?: number | null;
  bio?: string | null;
  linkedin_headline?: string | null;
  skills: string[];
  experience: string[];
  experience_facts: string[];
};

export const cleanText = (value: unknown, max = 2000) => String(value || '').trim().slice(0, max);

export type RankedMatch = {
  profile_id?: string;
  reasons?: string[];
  matched_expertise?: string[];
  confidence?: number;
};

// The prompt bans these words and the small model uses them anyway.
export function humanize(text: string) {
  return text.replace(/\b(explicitly|verified|currently)\s+/gi, '').replace(/\s{2,}/g, ' ').trim();
}

// A reason can only be as specific as the facts behind it. The ranking model is
// sent the candidate's whole teachable vocabulary; the card still shows only the
// few items the model actually matched on.
const EXPERTISE_POOL = 6;
const EXPERTISE_ON_CARD = 3;

// The ranking model needs facts, not presentation. "background" only restates
// program and department, "reasons" is always empty on the way in, and the
// prompt forbids leaning on cohort year -- so all three inflated every request
// for nothing.
// What the model sees of a person: their facts under a stand-in id, never their
// name or profile id. The alias is mapped back in code, so a name never needs
// to leave the network for the model to rank or describe someone.
export function candidateForModel(candidate: Candidate, redact: boolean, alias: string) {
  const { background: _background, reasons: _reasons, cohort_year: _cohortYear, name: _name, id: _id, ...lean } =
    publicCandidate(candidate, undefined, redact);
  return { id: alias, ...lean };
}

export function normalizeRanked(item: RankedMatch | null | undefined): RankedMatch {
  const toArray = (value: unknown): string[] => {
    if (Array.isArray(value)) return value.filter((entry): entry is string => typeof entry === 'string');
    return typeof value === 'string' && value.trim() ? [value] : [];
  };
  return {
    ...(item || {}),
    reasons: toArray(item?.reasons),
    matched_expertise: toArray(item?.matched_expertise),
  };
}

// The guard asks whether the model cited a fact the candidate actually supplied.
// Past role titles and employers are such facts, so they belong in that set --
// without them a correct citation of a previous role is discarded as ungrounded.
export function grounding(candidate: Candidate): Candidate {
  return { ...candidate, skills: [...(candidate.skills || []), ...(candidate.experience_facts || [])] };
}

// The employer of the most recent role, when it is still ongoing. Career
// lines arrive newest first as "Role at Company (2019)" -- a single year means
// no end year, i.e. current -- or "(2015-2019)" for a finished role.
function currentCompany(candidate: Candidate) {
  const latest = cleanText((candidate.experience || [])[0], 400);
  return latest.match(/^.* at (.+?) \(\d{4}\)(?:\s|$)/)?.[1]?.trim().slice(0, 80) || '';
}

export function publicCandidate(candidate: Candidate, ranked?: RankedMatch, redact = false) {
  const pool = [...new Set([...(candidate.skills || []), redact ? null : candidate.job_title, candidate.department].filter(Boolean))].slice(0, EXPERTISE_POOL);
  // Past roles and employers are citable evidence but are not "expertise", so
  // they widen what matched_expertise may copy without widening what is shown.
  const allowedExpertise = new Map([...pool, ...(redact ? [] : candidate.experience_facts || [])]
    .map((item) => [String(item).toLowerCase(), String(item)]));
  const matchedExpertise = Array.isArray(ranked?.matched_expertise)
    ? ranked.matched_expertise.map((item) => allowedExpertise.get(cleanText(item, 100).toLowerCase())).filter(Boolean).slice(0, EXPERTISE_ON_CARD)
    : [];
  return {
    id: candidate.id,
    role: candidate.role,
    name: redact ? 'Network member' : candidate.name,
    job_title: redact ? null : candidate.job_title,
    // Employer plus role identifies a person, so redacted candidates have none.
    current_company: redact ? null : (currentCompany(candidate) || null),
    department: candidate.department,
    program: candidate.program,
    cohort_year: candidate.cohort_year,
    linkedin_headline: redact ? null : candidate.linkedin_headline,
    // Filters, not expertise: the clarify step stops asking about location and
    // seniority, so the matcher has to be able to honour them when the user
    // does supply them. Kept for redacted candidates, at the same granularity
    // as department, which redaction already keeps.
    // Employer plus role identifies a person, so redacted candidates keep none.
    experience: redact ? [] : (candidate.experience || []),
    location: candidate.location,
    seniority: candidate.seniority,
    tenure_years: candidate.tenure_years,
    expertise: ranked ? (matchedExpertise.length ? matchedExpertise : pool.slice(0, EXPERTISE_ON_CARD)) : pool,
    background: [candidate.program, candidate.department].filter(Boolean).join(' · ')
      || (redact ? 'Professional experience' : candidate.job_title || 'Professional experience'),
    reasons: Array.isArray(ranked?.reasons)
      ? ranked.reasons.map((reason) => humanize(cleanText(reason, 180))).filter(Boolean).slice(0, 2)
      : [],
  };
}
