import { Check } from 'lucide-react';
import { avatarTint } from '../../lib/avatarTint.js';
import { initials } from '../conversations/presentation.js';
import { Button, ButtonLink } from '../ui/button.jsx';

export default function MatchCard({ match, selected, onSelect, copy, style, profileHref, onViewProfile, seenBefore = false }) {
  const person = match.person;
  const jobTitle = person.job_title || person.current_role;
  const titleAt = jobTitle && person.current_company ? copy.roleAt.replace('{role}', jobTitle).replace('{company}', person.current_company) : jobTitle;
  const role = [titleAt, person.department, person.location].filter(Boolean).join(' · ');

  // The subtitle already names the role and department, and the server falls
  // back to exactly those when it has no matched expertise — so drop anything
  // that would just repeat it and show only what adds information.
  const shown = new Set([jobTitle, person.department].filter(Boolean).map(value => value.toLowerCase()));
  const expertise = (match.expertise || []).filter(item => item && !shown.has(String(item).toLowerCase()));

  // Academic background is the part the subtitle doesn't carry.
  const background = [person.program, person.cohort_year].filter(Boolean).join(' · ') || '';

  return (
    <article role="radio" aria-checked={selected} style={style} className={`person-row discovery-match-card ${selected ? 'is-selected' : ''}`}>
      <span className="discovery-avatar person-row-avatar" style={{ backgroundColor: avatarTint(person.name) }}>
        {initials(person.name)}
        {selected && <span className="discovery-selected-mark"><Check /></span>}
      </span>

      <span className="person-row-identity">
        <span className="person-row-name">{person.name}{seenBefore && <span className="discovery-seen-badge">{copy.shownBefore}</span>}</span>
        {role && <span className="person-row-role">{role}</span>}
      </span>

      <span className="person-row-actions">
        <ButtonLink size="sm" className="person-row-link" to={profileHref(person.id)}
          onClick={(event) => {
            // A plain click stays in the app and remembers the chat; a
            // modifier click still opens the profile in a new tab.
            if (event.metaKey || event.ctrlKey || event.shiftKey || event.button !== 0) return;
            event.preventDefault();
            onViewProfile(person.id);
          }}
        >{copy.viewProfile}</ButtonLink>
        <Button variant="default" size="sm" className={selected ? 'is-chosen' : undefined}
          type="button"
          aria-label={`${copy.choose} ${person.name}`}
          onClick={() => onSelect(match)}
        >
          {selected ? copy.selected : copy.choose}
        </Button>
      </span>

      {match.reasons?.length > 0 && (
        <p className="person-row-detail">{match.reasons.join(' ')}</p>
      )}

      {(expertise.length > 0 || background) && (
        <span className="person-row-meta">
          {expertise.map(item => <span className="person-row-chip" key={item}>{item}</span>)}
          {background && <span className="person-row-note">{background}</span>}
        </span>
      )}
    </article>
  );
}
