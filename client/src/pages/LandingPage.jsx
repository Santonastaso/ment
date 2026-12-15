import React, { useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { Check, Minus, Plus, Globe2, ChevronDown, X } from 'lucide-react';
import { useT } from '../i18n/index.jsx';
import './landing.css';

const people = [
  { name: 'Sam Okafor', face: 'sam', topic: 'landing.interview.topic', question: 'landing.interview.question', reason: 'landing.interview.reason', note: 'landing.interview.note' },
  { name: 'Mia White', face: 'mia', topic: 'landing.finance.topic', question: 'landing.finance.question', reason: 'landing.finance.reason', note: 'landing.finance.note' },
  { name: 'Luca Rossi', face: 'luca', topic: 'landing.python.topic', question: 'landing.python.question', reason: 'landing.python.reason', note: 'landing.python.note' },
  { name: 'Noor Haddad', face: 'noor', topic: 'landing.job.topic', question: 'landing.job.question', reason: 'landing.job.reason', note: 'landing.job.note' },
];

const slots = ['landing.slot1', 'landing.slot2', 'landing.slot3'];

function MentorStrip({ t, selected, onSelect }) {
  const start = useRef(null);
  const strip = useRef(null);

  function select(index, focus) {
    const next = (index + people.length) % people.length;
    if (focus) strip.current.children[next].focus({ preventScroll: true });
    onSelect(next);
  }

  function swipe(event) {
    if (!start.current) return;
    const dx = event.clientX - start.current.x;
    const dy = event.clientY - start.current.y;
    start.current = null;
    if (Math.abs(dx) > Math.max(40, 1.5 * Math.abs(dy))) {
      select(selected + Math.sign(-dx), false);
    }
  }

  return (
    <div className="mentor-strip" role="group" aria-label={t('landing.skills')} ref={strip}
      onPointerDown={event => {
        if (event.pointerType === 'touch') {
          // Capturing a swipe on the strip prevents a second click on a portrait.
          start.current = { x: event.clientX, y: event.clientY };
        }
      }}
      onPointerMove={event => {
        if (start.current && Math.abs(event.clientX - start.current.x) > 16) {
          event.currentTarget.setPointerCapture(event.pointerId);
        }
      }}
      onPointerCancel={() => { start.current = null; }}
      onPointerUp={swipe}
      onKeyDown={event => {
        if (!['ArrowRight', 'ArrowLeft'].includes(event.key)) return;
        event.preventDefault();
        select(selected + (event.key === 'ArrowRight' ? 1 : -1), true);
      }}>
      {people.map((person, index) => (
        <button type="button" data-control-radius-exempt className={'mentor ' + person.face} key={person.face}
          aria-pressed={selected === index} aria-controls="exchange"
          aria-label={t(person.topic) + ', ' + person.name} onClick={() => select(index, false)}>
          <span className="mentor-photo" />
          <span className="mentor-label">{t(person.topic)}</span>
          <span className="mentor-name">{person.name}</span>
        </button>
      ))}
    </div>
  );
}

function SessionDemo({ t }) {
  const [selected, setSelected] = useState(0);
  const [drafts, setDrafts] = useState({});
  const focusHeading = useRef(false);
  const person = people[selected];
  const name = person.name.split(' ')[0];
  const { note = t(person.note), time, step = 0 } = drafts[selected] || {};

  function update(fields) {
    setDrafts(previous => ({
      ...previous, [selected]: { ...previous[selected], ...fields },
    }));
  }

  function move(next) {
    update(next === 0 && step === 3 ? { note: undefined, time: null, step: 0 } : { step: next });
    focusHeading.current = true;
  }

  const headings = [t(person.question), t('landing.draft', { name }), t('landing.times'), t('landing.ready', { name })];
  const actions = [headings[1], headings[2], t('landing.preview'), t('landing.reset')];

  return (
    <main className="session-demo">
      <MentorStrip t={t} selected={selected} onSelect={setSelected} />
      <div id="exchange">
        <div className="demo-content" key={person.face + step}>
          <h1 tabIndex={-1} aria-live="polite" ref={node => {
            if (node && focusHeading.current) {
              focusHeading.current = false;
              node.focus();
            }
          }}>{headings[step]}</h1>
          {step === 0 && <p>{t(person.reason)}</p>}
          {step === 1 && (
            <textarea aria-label={headings[1]} rows={5} maxLength={500} value={note}
              onChange={event => update({ note: event.target.value })} />
          )}
          {step === 2 && (
            <>
              <p>{t('landing.duration', { name })}</p>
              <div className="demo-times">
                {slots.map(key => (
                  <button type="button" key={key} aria-pressed={time === key}
                    onClick={() => update({ time: key })}>{t(key)}</button>
                ))}
              </div>
            </>
          )}
          {step === 3 && (
            <>
              <strong>{t(time)}, 20 min</strong>
              <p className="preview-note">{note}</p>
            </>
          )}
        </div>
        <div className="demo-actions">
          <button type="button" className="studio-action" disabled={(step === 1 && !note.trim()) || (step === 2 && !time)}
            onClick={() => move((step + 1) % 4)}>{actions[step]}</button>
          {step > 0 && <button type="button" onClick={() => move(step - 1)}>{t('landing.back')}</button>}
        </div>
        <small>{t('landing.sandbox')}</small>
      </div>
    </main>
  );
}

function AlumniControls({ t }) {
  const [open, setOpen] = useState(true);
  const [limit, setLimit] = useState(2);
  return (
    <div className="landing-demo">
      <p className="landing-caption">{t('landing.control.demo.caption')}</p>
      <div className="landing-demo-card">
        <div className="landing-demo-row">
          <p aria-live="polite">{open ? t('landing.control.demo.available') : t('landing.control.demo.paused')}</p>
          <button
            type="button"
            role="switch"
            className="availability-switch"
            aria-checked={open}
            aria-label={open ? t('landing.control.demo.pause') : t('landing.control.demo.resume')}
            onClick={() => setOpen(value => !value)}
          />
        </div>
        <div className={`landing-demo-row ${open ? '' : 'is-muted'}`}>
          <p>{t('landing.control.demo.limit')}</p>
          <div className="landing-demo-stepper">
            <button type="button" aria-label={t('landing.control.demo.decrease')} disabled={!open || limit <= 1} onClick={() => setLimit(value => value - 1)}><Minus aria-hidden="true" /></button>
            <output aria-live="polite">{limit}</output>
            <button type="button" aria-label={t('landing.control.demo.increase')} disabled={!open || limit >= 8} onClick={() => setLimit(value => value + 1)}><Plus aria-hidden="true" /></button>
          </div>
        </div>
        <div className="landing-demo-slots" aria-hidden="true">
          {Array.from({ length: 8 }, (_, index) => (
            <span key={index} className={open && index < limit ? 'is-on' : ''}>
              {open && index < limit && <Check />}
            </span>
          ))}
        </div>
      </div>
      <p className="landing-demo-hint">{t('landing.control.demo.hint')}</p>
    </div>
  );
}

function Info({ title, children, t }) {
  const dialog = useRef(null);
  return (
    <>
      <button type="button" aria-haspopup="dialog" onClick={() => dialog.current.showModal()}>{title}</button>
      <dialog ref={dialog} aria-label={title} onClick={event => {
        if (event.target === dialog.current) dialog.current.close();
      }}>
        <div className="studio-info">
          <button type="button" aria-label={t('landing.close')} onClick={() => dialog.current.close()}><X /></button>
          <h2>{title}</h2>
          {children}
        </div>
      </dialog>
    </>
  );
}

export default function LandingPage() {
  const { t, lang, setLang } = useT();
  return (
    <div className="studio">
      <header>
        <Link to="/" className="studio-brand">ment<span>.</span></Link>
        <p>{t('landing.hero.title')}</p>
        <label className="studio-language">
          <Globe2 size={17} aria-hidden="true" />
          {lang.toUpperCase()}
          <ChevronDown size={14} aria-hidden="true" />
          <select aria-label={t('landing.language')} value={lang} onChange={event => setLang(event.target.value)}>
            <option value="en" lang="en">English</option>
            <option value="fr" lang="fr">Français</option>
            <option value="it" lang="it">Italiano</option>
          </select>
        </label>
        <Link className="studio-login" to="/login">{t('landing.nav.signIn')}</Link>
      </header>
      <SessionDemo t={t} />
      <footer>
        <Info t={t} title={t('landing.alumni')}>
          <p>{t('landing.alumni.body')}</p>
          <AlumniControls t={t} />
        </Info>
        <Info t={t} title={t('landing.finalCta.title')}>
          <p>{t('landing.finalCta.body')}</p>
          <Link to="/request-access" className="studio-action">{t('landing.nav.pilot')}</Link>
        </Info>
        <Info t={t} title={t('landing.control.title')}>
          <p>{t('landing.control.body')} {t('landing.control.point1')}</p>
          <p>{t('landing.control.point2')} {t('landing.control.point3')}</p>
          <Link to="/privacy">{t('common.privacy')}</Link>
        </Info>
        <Link to="/terms">{t('common.terms')}</Link>
        <Link to="/privacy">{t('common.privacy')}</Link>
      </footer>
    </div>
  );
}
