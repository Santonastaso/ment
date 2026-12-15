import React, { useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { Check, ArrowRight, ArrowDown, Minus, Plus, Globe2, ChevronDown, ArrowLeft, CalendarCheck, RotateCcw } from 'lucide-react';
import { useT } from '../i18n/index.jsx';
import './landing.css';

function AccessLink({ t }) {
  return (
    <Link to="/request-access" className="landing-access">
      {t('landing.nav.pilot')} <ArrowRight size={19} aria-hidden="true" />
    </Link>
  );
}

function NavBar({ t }) {
  const { lang, setLang } = useT();
  return (
    <header className="landing-wrap landing-nav">
      <Link to="/" className="landing-wordmark">ment<span>.</span></Link>
      <nav>
        <a href="#how">{t('landing.how.title')}</a>
        <a href="#alumni">{t('landing.alumni')}</a>
        <a href="#schools">{t('landing.schools')}</a>
      </nav>
      <label className="landing-language">
        <Globe2 size={17} aria-hidden="true" />
        {lang.toUpperCase()}
        <ChevronDown size={14} aria-hidden="true" />
        <select aria-label={t('landing.language')} value={lang} onChange={event => setLang(event.target.value)}>
          <option value="en" lang="en">English</option>
          <option value="fr" lang="fr">Français</option>
          <option value="it" lang="it">Italiano</option>
        </select>
      </label>
      <Link className="landing-pilot" to="/login">{t('landing.nav.signIn')}</Link>
    </header>
  );
}

const people = [
  { name: 'Sam Okafor', face: 'sam', topic: 'landing.interview.topic', question: 'landing.interview.question', reason: 'landing.interview.reason', note: 'landing.interview.note' },
  { name: 'Mia White', face: 'mia', topic: 'landing.move.topic', question: 'landing.move.question', reason: 'landing.move.reason', note: 'landing.move.note' },
  { name: 'Luca Rossi', face: 'luca', topic: 'landing.course.topic', question: 'landing.course.question', reason: 'landing.course.reason', note: 'landing.course.note' },
  { name: 'Noor Haddad', face: 'noor', topic: 'landing.job.topic', question: 'landing.job.question', reason: 'landing.job.reason', note: 'landing.job.note' },
];

function Face({ person }) {
  return <span aria-hidden="true" className={'ment-face ' + person.face} />;
}

function Hero({ t, person, choose }) {
  function follow(event) {
    if (event.pointerType !== 'mouse') return;
    const box = event.currentTarget.getBoundingClientRect();
    const x = (event.clientX - box.left) / box.width - .5;
    const y = (event.clientY - box.top) / box.height - .5;
    event.currentTarget.style.setProperty('--dx', x * 22 + 'px');
    event.currentTarget.style.setProperty('--dy', y * 18 + 'px');
  }

  return (
    <section className="landing-hero" onPointerMove={follow}
      onPointerLeave={event => {
        event.currentTarget.style.removeProperty('--dx');
        event.currentTarget.style.removeProperty('--dy');
      }}>
      <div className="hero-type">
        <h1>{t('landing.hero.title')} <em key={person.face}>{t(person.topic)}</em></h1>
        <p>{t('landing.hero.subtitle')}</p>
        <a className="landing-access" href="#how">{t('landing.try')} <ArrowDown size={19} aria-hidden="true" /></a>
      </div>
      <div className="ment-portraits">
        <svg className="ment-thread" aria-hidden="true" viewBox="0 0 1200 640" preserveAspectRatio="none">
          <path pathLength="1" d="M-20 82Q140 130 112 265C80 382 10 312 73 301S265 343 211 494Q180 591 369 598C697 613 1010 553 1085 420S1202 247 1166 231S1095 302 1270 346" />
        </svg>
        {people.map(item => (
          <a href="#match" key={item.face} className={'ment-print ' + item.face}
            aria-label={item.name + ' · ' + t(item.question)} onClick={() => choose(item)}>
            <Face person={item} />
            <span>{item.name.split(' ')[0]}</span>
            <ArrowRight size={17} aria-hidden="true" />
          </a>
        ))}
      </div>
    </section>
  );
}

const stages = ['landing.example', 'landing.draft', 'landing.times', 'landing.ready'];
const slots = ['landing.slot1', 'landing.slot2', 'landing.slot3'];

function Exchange({ t, person }) {
  const [step, setStep] = useState(0);
  const [note, setNote] = useState(() => t(person.note));
  const [slot, setSlot] = useState(null);
  const heading = useRef(null);
  const card = useRef(null);
  const name = person.name.split(' ')[0];

  function move(next) {
    setStep(next);
    requestAnimationFrame(() => {
      heading.current?.focus({ preventScroll: true });
      card.current?.scrollIntoView({ block: 'nearest' });
    });
  }

  return (
    <div className="ment-exchange" ref={card}>
      <div className="ment-track" aria-hidden="true">
        {stages.map((key, index) => <span key={key} data-on={index <= step} />)}
      </div>
      <div className="ment-step" key={step}>
        <h3 tabIndex={-1} ref={heading}>{t(stages[step], { name })}</h3>
        <div className="ment-person"><Face person={person} />{person.name}</div>
        {step === 0 && <p>{t(person.reason)}</p>}
        {step === 1 && (
          <textarea aria-label={t('landing.draft', { name })} rows={4} maxLength={500}
            value={note} onChange={event => setNote(event.target.value)} />
        )}
        {step === 2 && (
          <div className="ment-slots">
            {slots.map(key => (
              <button type="button" key={key} aria-pressed={key === slot} onClick={() => setSlot(key)}>
                {t(key)}
              </button>
            ))}
          </div>
        )}
        {step === 3 && (
          <div className="ment-ticket">
            <CalendarCheck aria-hidden="true" />
            <strong>{t(slot)} · 20 min</strong>
            <p>{note}</p>
          </div>
        )}
      </div>
      <div className="ment-controls">
        {step > 0 && step < 3 && <button type="button" aria-label={t('landing.back')} onClick={() => move(step - 1)}><ArrowLeft size={20} /></button>}
        {step < 3 ? (
          <button type="button" className="landing-access" disabled={(step === 1 && !note.trim()) || (step === 2 && !slot)}
            onClick={() => move(step + 1)}>
            {step === 0 ? t('landing.draft', { name }) : step === 1 ? t('landing.times') : t('landing.preview')}
            <ArrowRight size={18} aria-hidden="true" />
          </button>
        ) : (
          <button type="button" className="landing-access" onClick={() => { setNote(t(person.note)); setSlot(null); move(0); }}>
            <RotateCcw size={17} aria-hidden="true" />{t('landing.reset')}
          </button>
        )}
      </div>
      <small>{t('landing.sandbox')}</small>
    </div>
  );
}

function HowItWorks({ t, person, choose }) {
  return (
    <section id="how" className="landing-band">
      <div className="landing-wrap landing-split">
        <div>
          <h2>{t('landing.how.title')}</h2>
          <p>{t('landing.how.body')}</p>
          <div className="landing-questions">
            {people.map(item => (
              <button data-control-radius-exempt key={item.face} type="button" aria-pressed={person === item}
                aria-controls="match" onClick={() => {
                  choose(item);
                  if (window.matchMedia('(max-width: 760px)').matches) {
                    document.getElementById('match').scrollIntoView({ block: 'start' });
                  }
                }}>
                {t(item.question)}
                <ArrowRight size={18} aria-hidden="true" />
              </button>
            ))}
          </div>
        </div>
        <div id="match" tabIndex={-1}>
          <Exchange key={person.face} t={t} person={person} />
        </div>
      </div>
    </section>
  );
}

// A working copy of the alumni availability controls from Profile, so a
// visitor can feel how little it takes. Nothing is saved.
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

export default function LandingPage() {
  const { t, lang } = useT();
  const [person, choose] = useState(people[0]);
  return (
    <div className="landing-shell">
      <NavBar t={t} />
      <main>
        <Hero t={t} person={person} choose={choose} />
        <HowItWorks key={lang} t={t} person={person} choose={choose} />
        <section id="alumni" className="landing-wrap landing-split">
          <div>
            <h2>{t('landing.alumni')}</h2>
            <p>{t('landing.alumni.body')}</p>
          </div>
          <AlumniControls t={t} />
        </section>
        <section id="schools" className="landing-school">
          <div className="landing-wrap landing-split">
            <img loading="lazy" src="/campus-conversation.webp" alt="" width="1254" height="1254" />
            <div>
              <h2>{t('landing.finalCta.title')}</h2>
              <p>{t('landing.finalCta.body')}</p>
              <AccessLink t={t} />
            </div>
          </div>
        </section>
        <details className="landing-wrap landing-privacy">
          <summary>{t('landing.control.title')}<Plus aria-hidden="true" /></summary>
          <p>{t('landing.control.body')} {t('landing.control.point1')} {t('landing.control.point2')} {t('landing.control.point3')}</p>
        </details>
      </main>
      <footer className="landing-wrap">
        <span>{t('landing.footer.copyright')}</span>
        <Link to="/terms">{t('common.terms')}</Link>
        <Link to="/privacy">{t('common.privacy')}</Link>
      </footer>
    </div>
  );
}
