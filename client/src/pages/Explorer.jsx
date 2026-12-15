import React, { useEffect, useId, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import SessionRequestModal from '../components/SessionRequestModal.jsx';
import DirectoryFilter from '../components/DirectoryFilter.jsx';
import { Check, ChevronDown, SlidersHorizontal } from 'lucide-react';
import { MobileDetail } from '../components/MobileDetail.jsx';
import { usePhoneLayout } from '../components/MobileNavigation.jsx';
import { PageShell } from '../components/PageShell.jsx';
import { DEFAULT_PAGE_SIZE, PAGE_SIZES, pageSizeFrom, serverPageCap } from '../lib/directory.mjs';
import PageHeader from '../components/PageHeader.jsx';
import { Surface, SurfaceBody } from '../components/Surface.jsx';
import { Button, ButtonLink, buttonVariants } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Avatar, AvatarFallback } from '@/components/ui/avatar';
import { Skeleton } from '@/components/ui/skeleton';
import api from '../api/index.js';
import { useT } from '../i18n/index.jsx';
import { sessionPath } from '../lib/conversationLinks.mjs';
import { languageOptions } from '../lib/languages.js';


// In-page controls keep all focus in the phone detail. No picker has to
// open a competing portal or OS popup above the filter page.
function PhoneDirectoryFilter({ label, value, onChange, options, renderValue, multiple, disabled }) {
  const name = useId();
  const selected = multiple ? (value.length ? renderValue?.(value) : '') : options.find(option => option.value === value)?.label;
  return (
    <details className="phone-directory-options">
      <summary data-slot="button" className={buttonVariants({ variant: 'ghost', size: 'lg', className: 'phone-directory-trigger' })}>
        <span>{label}</span>{selected && <small>{selected}</small>}<ChevronDown aria-hidden="true" />
      </summary>
      <fieldset disabled={disabled}>
        <legend className="sr-only">{label}</legend>
        {options.map(option => {
          const checked = multiple ? value.includes(option.value) : option.value === value;
          return <label key={option.value} className="directory-filter-option">
            <span>{option.label}</span>
            <input type={multiple ? 'checkbox' : 'radio'} name={name} checked={checked} onChange={event => {
              if (multiple) onChange(checked ? value.filter(item => item !== option.value) : [...value, option.value]);
              else {
                // Leave the option in view for keyboard and screen-reader users.
                if (event.target.checked) onChange(option.value);
              }
            }} />
            <Check className="phone-directory-indicator" aria-hidden="true" />
          </label>;
        })}
      </fieldset>
    </details>
  );
}

function ExplorerDirectoryFilter(props) {
  return <DirectoryFilter {...props} appearance="quiet" />;
}

export default function Explorer() {
  const { t, lang } = useT();
  const [searchParams, setSearchParams] = useSearchParams();
  const phone = usePhoneLayout();
  const filterTrigger = useRef(null);
  const results = useRef(null);
  const pendingFilters = useRef(null);

  // URL state supports direct links and browser navigation.
  const query = searchParams.get('q') || '';
  const persona = ['student', 'alumnus'].includes(searchParams.get('persona')) ? searchParams.get('persona') : '';
  const program = searchParams.get('program') || '';
  const cohort = searchParams.get('cohort') || '';
  const location = searchParams.get('location') || '';
  const language = searchParams.getAll('language');
  const languageKey = language.join(',');
  const sort = searchParams.get('sort') === 'name' ? 'name' : 'relevance';
  const page = Number.isSafeInteger(Number(searchParams.get('page'))) && Number(searchParams.get('page')) > 0 ? Number(searchParams.get('page')) : 1;
  const pageSize = pageSizeFrom(searchParams.get('size'));

  const [inputValue, setInputValue] = useState(query);
  const [showAdvancedFilters, setShowAdvancedFilters] = useState(false);
  const [draftFilters, setDraftFilters] = useState(null);
  const [dirError, setDirError] = useState(false);
  const [retry, setRetry] = useState(0);
  const [dirData, setDirData] = useState(null);
  const [dirLoading, setDirLoading] = useState(true);
  // Offsets and page counts follow the size the server really pages by. That
  // is the chosen size unless the server showed it serves less; the cap is
  // kept apart from any one response, so a small page never limits a larger
  // size chosen afterwards.
  const [serverCap, setServerCap] = useState(null);
  const size = serverCap ? Math.min(pageSize, serverCap) : pageSize;
  const requestKey = JSON.stringify([query, persona, program, cohort, location, language, sort, page, size]);
  const [requestingMentor, setRequestingMentor] = useState(null);

  function updateParams(mutate) {
    const next = new URLSearchParams(searchParams);
    next.delete('mode');
    mutate(next);
    setSearchParams(next);
  }

  function setParam(key, value) {
    updateParams(next => {
      if (value) next.set(key, value); else next.delete(key);
      if (key !== 'page') next.delete('page');
    });
  }

  function setLanguages(values) {
    updateParams(next => {
      next.delete('language');
      values.forEach(value => next.append('language', value));
      next.delete('page');
    });
  }

  // Keep the input in sync when ?q= changes externally (top-bar search).
  useEffect(() => { setInputValue(query); }, [query]);

  // Directory-style: filters + pagination, server-side.
  useEffect(() => {
    let cancelled = false;
    setDirLoading(true);
    setDirError(false);
    const params = new URLSearchParams({
      limit: String(size),
      offset: String((page - 1) * size),
    });
    if (query) params.set('q', query);
    if (persona) params.set('persona', persona);
    if (program) params.set('program', program);
    if (cohort) params.set('cohort', cohort);
    if (location) params.set('location', location);
    language.forEach(value => params.append('language', value));
    params.set('sort', sort);
    api.get(`/directory?${params.toString()}`)
      .then(res => {
        if (cancelled) return;
        // Served less than asked: these rows belong to a different paging, so
        // remember the cap and let the request run again at that size.
        const cap = serverPageCap(size, res.data);
        if (cap) { setServerCap(cap); return; }
        setDirData({ ...res.data, requestKey });
        const lastPage = Math.max(1, Math.ceil(res.data.total / size));
        if (page > lastPage) setSearchParams(previous => {
          const next = new URLSearchParams(previous);
          if (lastPage === 1) next.delete('page'); else next.set('page', String(lastPage));
          return next;
        }, { replace: true });
      })
      .catch(error => {
        if (!cancelled) setDirError(error?.response?.status === 429 ? 'rate_limited' : 'load');
      })
      .finally(() => {
        if (!cancelled) setDirLoading(false);
      });
    return () => { cancelled = true; };
  }, [query, persona, program, cohort, location, languageKey, sort, page, size, retry]);

  function submitSearch(e) {
    e?.preventDefault();
    updateParams(next => {
      if (inputValue.trim()) next.set('q', inputValue.trim()); else next.delete('q');
      next.delete('page');
    });
  }

  function changePage(next) {
    setParam('page', String(next));
    if (phone) results.current?.focus();
  }

  const facets = dirData?.facets || {};
  const total = dirData?.total ?? 0;
  const from = total === 0 ? 0 : (page - 1) * size + 1;
  const to = Math.min(page * size, total);
  const pageCount = Math.max(Math.ceil(total / size), 1);
  const updatingResults = !dirError && (dirLoading || Boolean(dirData && dirData.requestKey !== requestKey));
  const languageChoices = languageOptions(facets.languages, lang);
  const hasActiveFilters = Boolean(query || persona || program || cohort || location || language.length || sort !== 'relevance');
  const advancedFilterCount = [program, cohort, language.length, sort !== 'relevance'].filter(Boolean).length;

  const FilterField = phone ? PhoneDirectoryFilter : ExplorerDirectoryFilter;
  const appliedFields = { persona, location, program, cohort, sort, size: String(pageSize) };
  const fieldValue = (key, fallback = '') => phone && draftFilters ? draftFilters.get(key) || fallback : appliedFields[key] || fallback;
  const fieldLanguages = phone && draftFilters ? draftFilters.getAll('language') : language;
  function setDraftField(key, values) {
    setDraftFilters(current => {
      const next = new URLSearchParams(current);
      next.delete(key);
      next.delete('page');
      next.delete('mode');
      for (const value of values) if (value) next.append(key, value);
      return next;
    });
  }
  const updateField = (key, value) => phone ? setDraftField(key, [value]) : setParam(key, value);
  function completePhoneFilters(open) {
    if (open || !pendingFilters.current) return;
    const next = pendingFilters.current;
    pendingFilters.current = null;
    setSearchParams(next);
  }
  const mobileFilterCount = advancedFilterCount + Number(Boolean(persona)) + Number(Boolean(location));
  const appliedLabels = [
    query && [t('explorer.searchButton'), query],
    persona && [t('explorer.filterPersona'), t(persona === 'student' ? 'explorer.personaStudent' : 'explorer.personaAlumnus')],
    location && [t('explorer.filterLocation'), location],
    program && [t('explorer.filterProgram'), program],
    cohort && [t('explorer.filterCohort'), cohort],
    language.length > 0 && [t('explorer.filterLanguage'), language.map(code => languageChoices.find(option => option.code === code)?.label || code).join(', ')],
    sort !== 'relevance' && [t('explorer.sortLabel'), t('explorer.sortName')],
  ].filter(Boolean);
  const primaryFields = <>
                  <FilterField label={t('explorer.filterPersona')} value={fieldValue('persona')} onChange={value => updateField('persona', value)} options={[{ value: '', label: t('explorer.personaAny') }, { value: 'student', label: t('explorer.personaStudent') }, { value: 'alumnus', label: t('explorer.personaAlumnus') }]} />
                  <FilterField label={t('explorer.filterLocation')} value={fieldValue('location')} onChange={value => updateField('location', value)} options={[{ value: '', label: t('explorer.allLocations') }, ...(facets.locations || []).map(l => ({ value: l, label: l }))]} />
  </>;
  const advancedFields = <>
                  <FilterField label={t('explorer.filterProgram')} value={fieldValue('program')} onChange={value => updateField('program', value)} options={[{ value: '', label: t('explorer.allPrograms') }, ...(facets.programs || []).map(p => ({ value: p, label: p }))]} />
                  <FilterField label={t('explorer.filterCohort')} value={fieldValue('cohort')} onChange={value => updateField('cohort', value)} options={[{ value: '', label: t('explorer.allCohorts') }, ...(facets.cohortYears || []).map(y => ({ value: String(y), label: t('explorer.classOf', { year: y }) }))]} />
                  <FilterField label={t('explorer.filterLanguage')} multiple value={fieldLanguages} onChange={values => phone ? setDraftField('language', values) : setLanguages(values)} options={languageChoices.map(option => ({ value: option.code, label: option.label }))} renderValue={selected => selected?.length ? selected.map(code => languageChoices.find(option => option.code === code)?.label || code).join(', ') : t('explorer.filterLanguage')} />
                  <FilterField label={t('explorer.sortLabel')} value={fieldValue('sort', 'relevance')} onChange={value => updateField('sort', value)} options={[{ value: 'relevance', label: t('explorer.sortRelevance') }, { value: 'name', label: t('explorer.sortName') }]} />
  </>;

  const pageSizeField = <FilterField label={t('explorer.perPage')} value={phone ? String(pageSizeFrom(fieldValue('size'))) : String(pageSize)} disabled={updatingResults && !phone}
                          onChange={value => updateField('size', Number(value) === DEFAULT_PAGE_SIZE ? '' : value)}
                          options={PAGE_SIZES.map(count => ({ value: String(count), label: t('explorer.perPageOption', { count }) }))} />;
  const pagination = updatingResults && !dirData ? (
                  <div className="directory-pagination mt-6 flex min-h-14 flex-wrap items-center justify-between gap-3 border-t border-border pt-4 text-sm" aria-hidden="true">
                    <Skeleton className="h-4 w-32" />
                    <div className="flex items-center gap-2">
                      <Skeleton className="h-10 w-24 rounded-full" />
                      <Skeleton className="h-4 w-8" />
                      <Skeleton className="h-10 w-16 rounded-full" />
                    </div>
                  </div>
                ) : !dirError && total > 0 && (
                  <div className="directory-pagination mt-6 flex flex-wrap items-center justify-between gap-3 border-t border-border pt-4 text-sm text-muted-foreground">
                    {updatingResults ? <Skeleton className="h-4 w-28" /> : <span>{t('explorer.showing', { from, to, total })}</span>}
                    {(!phone || pageCount > 1) && <div className="flex flex-wrap items-center gap-2">
                      {!phone && <div className="directory-page-size">{pageSizeField}</div>}
                      <Button type="button" size="sm" variant="outline" disabled={updatingResults || page <= 1} onClick={() => changePage(page - 1)}>
                        {t('explorer.prev')}
                      </Button>
                      <span className="directory-page-number tabular-nums">{page}/{pageCount}</span>
                      <Button type="button" size="sm" variant="outline" disabled={updatingResults || page >= pageCount} onClick={() => changePage(page + 1)}>
                        {t('explorer.next')}
                      </Button>
                    </div>}
                  </div>
                );

  return (
    <PageShell className="gap-2">
      <PageHeader title={t('explorer.title')} />

              <div className="directory-rail directory-search-panel grid min-w-0 gap-0.5">
                  <form onSubmit={submitSearch} className="mb-1.5 grid w-full min-w-0 grid-cols-[minmax(0,1fr)_auto] items-center gap-2">
                    <Input className="h-10 min-h-10" aria-label={t('explorer.searchLabel')} placeholder={t('explorer.searchLabel')} value={inputValue} onChange={e => setInputValue(e.target.value)} />
                    <Button type="submit" variant="outline" size="sm">{t('explorer.searchButton')}</Button>
                  </form>
                <div className="directory-filter-primary">
                  {phone ? <Button ref={filterTrigger} type="button" variant="ghost" className="directory-mobile-filters"
                    aria-haspopup="dialog" onClick={() => { setDraftFilters(new URLSearchParams(searchParams)); setShowAdvancedFilters(true); }}>
                    <SlidersHorizontal aria-hidden="true" />{t('explorer.moreFilters')}
                    {mobileFilterCount > 0 && <span className="directory-active-filter-count">{mobileFilterCount}</span>}
                  </Button> : <>{primaryFields}
                    <Button type="button" size="sm" variant="ghost" className="directory-more-filters" aria-expanded={showAdvancedFilters} aria-controls={showAdvancedFilters ? 'directory-advanced-filters' : undefined} onClick={() => setShowAdvancedFilters(current => !current)}>
                      {t(showAdvancedFilters ? 'explorer.fewerFilters' : 'explorer.moreFilters')}{advancedFilterCount > 0 && <span className="directory-active-filter-count">{advancedFilterCount}</span>}
                    </Button>
                  </>}
                </div>
                {phone ? <MobileDetail open={showAdvancedFilters} onOpenChange={setShowAdvancedFilters} onOpenChangeComplete={completePhoneFilters} finalFocus={filterTrigger} title={t('explorer.moreFilters')}>
                  <div className="directory-mobile-fields">{primaryFields}{advancedFields}{pageSizeField}</div>
                  <div className="phone-filter-actions">
                    <Button type="button" variant="ghost" onClick={() => setDraftFilters(new URLSearchParams())}>{t('explorer.clearFilters')}</Button>
                    <Button type="button" onClick={() => { pendingFilters.current = draftFilters; setShowAdvancedFilters(false); }}>{t('explorer.applyFilters')}</Button>
                  </div>
                </MobileDetail> : showAdvancedFilters && <div id="directory-advanced-filters" className="directory-filter-advanced">{advancedFields}</div>}
                {hasActiveFilters && <div className="flex min-w-0 flex-wrap items-center justify-between gap-x-3 gap-y-1">
                  <div role="group" aria-label={t('explorer.appliedFilters')} className="min-w-0 flex-1 text-sm text-muted-foreground">
                    <p className="break-words">{appliedLabels.map(([label, value], index) =>
                      <React.Fragment key={label}>{index > 0 && <span aria-hidden="true"> · </span>}<span><strong className="font-medium text-foreground">{label}:</strong> {value}</span></React.Fragment>
                    )}</p>
                  </div>
                  <Button type="button" size="xs" variant="ghost" onClick={() => { setInputValue(''); setSearchParams({}); }}>{t('explorer.clearFilters')}</Button>
                </div>}
                <span role="status" className={updatingResults && dirData ? 'text-sm text-muted-foreground' : 'sr-only'}>
                  {updatingResults && dirData ? t('explorer.updating') : ''}
                </span>
                {!phone && pagination}
              </div>

              <div ref={results} tabIndex={-1} className="directory-results" data-loading={updatingResults && !!dirData} aria-busy={updatingResults} inert={updatingResults && !!dirData ? '' : undefined}>
              {updatingResults && !dirData ? (
                <div className="directory-rail page-frame page-frame-list grid" role="status" aria-label={t('common.loading')}>
                  {[1, 2, 3, 4, 5, 6].map(i => (
                    <article key={i} className="person-row person-row-skeleton" aria-hidden="true">
                      <Skeleton className="person-row-avatar size-10 rounded-full" />
                      <span className="person-row-identity"><Skeleton className="h-4 w-36 max-w-full" /><Skeleton className="h-3 w-56 max-w-full" /></span>
                      <span className="person-row-actions"><Skeleton className="h-8 w-24 rounded-full" /><Skeleton className="h-8 w-32 rounded-full" /></span>
                      <span className="person-row-meta"><Skeleton className="h-5 w-20 rounded-full" /><Skeleton className="h-5 w-24 rounded-full" /><Skeleton className="h-5 w-16 rounded-full" /></span>
                    </article>
                  ))}
                </div>
              ) : dirError ? (
                <Surface className="page-frame"><SurfaceBody className="space-y-3">
                  <p role="alert">{t(dirError === 'rate_limited' ? 'errors.rate_limited' : 'explorer.directoryError')}</p>
                  <Button onClick={() => setRetry(n => n + 1)}>{t('explorer.retry')}</Button>
                </SurfaceBody></Surface>
              ) : total === 0 ? (
                <Surface className="page-frame">
                  <SurfaceBody className="py-12 text-center">
                    <p className="font-medium text-foreground">{t(hasActiveFilters ? 'explorer.filteredEmptyTitle' : 'explorer.directoryEmptyTitle')}</p>
                    <p className="mt-1 text-sm text-muted-foreground">{t(hasActiveFilters ? 'explorer.filteredEmptyBody' : 'explorer.directoryEmptyBody')}</p>
                  </SurfaceBody>
                </Surface>
              ) : (
                <>
                  <div className="directory-rail page-frame page-frame-list grid">
                    {dirData.people.map(person => (
                      <PersonCard key={person.id} person={person} onRequest={() => setRequestingMentor(person)} />
                    ))}
                  </div>
                </>
              )}
              </div>

      {phone && pagination}
      {requestingMentor && (
        <SessionRequestModal
          mentor={requestingMentor}
          onClose={() => setRequestingMentor(null)}
          onSuccess={(session) => {
            setDirData((current) => current ? {
              ...current,
              people: current.people.map((person) => person.id === requestingMentor.id
                ? { ...person, relationship_status: session.status, session_id: session.id, session_token: session.route_token }
                : person),
            } : current);
            setRequestingMentor(null);
          }}
        />
      )}
    </PageShell>
  );
}

function PersonCard({ person, onRequest }) {
  const { t } = useT();
  const initials = (person.name || '?').split(' ').map(p => p[0]).slice(0, 2).join('').toUpperCase();
  const isAlumnus = person.role === 'alumnus';
  const skillNames = [...new Set((person.skills || []).map(item => (typeof item === 'string' ? item : item?.skill)?.trim()).filter(Boolean))];

  return (
    <article className="person-row">
      <Link to={`/profile/${person.id}`} className="directory-profile-link" aria-label={`${t('conversations.profile')}: ${person.name}`}>
        <Avatar className="size-10" aria-hidden="true">
          <AvatarFallback>{initials}</AvatarFallback>
        </Avatar>
        <span className="person-row-identity">
          <span className="person-row-name">{person.name}</span>
          <span className="person-row-role">
            {[
              isAlumnus ? t('explorer.personaAlumnusSingular') : t('explorer.personaStudentSingular'),
              person.current_role,
              person.program,
              person.cohort_year ? t('explorer.classOf', { year: person.cohort_year }) : null,
              person.location,
            ].filter(Boolean).join(' · ')}
          </span>
        </span>
      </Link>

      <span className="person-row-actions">
        {person.session_id ? (
          <ButtonLink size="sm" to={sessionPath({ id: person.session_id, route_token: person.session_token })}>
            {t('explorer.openChat')}
          </ButtonLink>
        ) : (
          <Button type="button" variant="default" size="sm" onClick={onRequest}>{t('explorer.requestSession')}</Button>
        )}
      </span>

      {skillNames.length > 0 && (
        <span className="person-row-meta">
          {skillNames.slice(0, 4).map(skill => (
            <span key={skill} className="person-row-chip">{skill}</span>
          ))}
          {skillNames.length > 4 && (
            <span className="person-row-note">+{skillNames.length - 4}</span>
          )}
        </span>
      )}
    </article>
  );
}
