import React, { useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight, ArrowDown, Minus, Plus, Globe2, ChevronDown, Check } from 'lucide-react';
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
        <a href="#privacy">{t('common.privacy')}</a>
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
      <Link className="landing-pilot" to="/request-access">{t('landing.nav.pilot')}</Link>
    </header>
  );
}

function Hero({ t }) {
  const title = t('landing.hero.title');
  const emphasis = t('landing.hero.emphasis');
  return (
    <section className="landing-wrap landing-hero">
      <div>
        <h1>{title.endsWith(emphasis) ? <>{title.slice(0, -emphasis.length)}<span>{emphasis}</span></> : title}</h1>
        <p>{t('landing.hero.subtitle')}</p>
        <div className="landing-actions">
          <Link className="landing-access" to="/login">{t('landing.nav.signIn')} <ArrowRight size={19} aria-hidden="true" /></Link>
          <a href="#how">{t('landing.how.title')} <ArrowDown size={17} aria-hidden="true" /></a>
        </div>
      </div>
      <img src="/campus-conversation.webp" width="1254" height="1254" fetchPriority="high" alt="" />
    </section>
  );
}

const examples = [
  { name: 'Sam Okafor', initials: 'SO', question: 'landing.interview.question', reason: 'landing.interview.reason', note: 'landing.interview.note' },
  { name: 'Mia White', initials: 'MW', question: 'landing.move.question', reason: 'landing.move.reason', note: 'landing.move.note' },
  { name: 'Luca Rossi', initials: 'LR', question: 'landing.course.question', reason: 'landing.course.reason', note: 'landing.course.note' },
];

function HowItWorks({ t }) {
  const [example, select] = useState(examples[0]);
  const preview = useRef(null);

  function showExample(item) {
    select(item);
    if (window.matchMedia('(max-width: 760px)').matches) {
      requestAnimationFrame(() => preview.current?.scrollIntoView({ block: 'nearest' }));
    }
  }
  return (
    <section id="how" className="landing-band">
      <div className="landing-wrap landing-split">
        <div>
          <h2>{t('landing.how.title')}</h2>
          <p>{t('landing.how.body')}</p>
          <div className="landing-questions">
            {examples.map(item => (
              <button data-control-radius-exempt key={item.name} type="button" aria-pressed={example === item}
                aria-controls="match" onClick={() => showExample(item)}>
                {t(item.question)}
                <ArrowRight size={18} aria-hidden="true" />
              </button>
            ))}
          </div>
        </div>
        <div className="landing-example" ref={preview}>
          <p className="landing-caption">{t('landing.example')}</p>
          <div id="match" aria-live="polite" aria-atomic="true">
            <div key={example.name}>
              <h3><span aria-hidden="true">{example.initials}</span>{example.name}</h3>
              <p>{t(example.reason)}</p>
              <p className="landing-caption">{t('landing.draft')}</p>
              <blockquote>{t(example.note)}</blockquote>
            </div>
          </div>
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
          {Array.from({ length: 8 }, (_, index) => <span key={index} className={open && index < limit ? 'is-on' : ''} />)}
        </div>
      </div>
      <p className="landing-demo-hint">{t('landing.control.demo.hint')}</p>
    </div>
  );
}

export default function LandingPage() {
  const { t } = useT();
  return (
    <div className="landing-shell">
      <NavBar t={t} />
      <main>
        <Hero t={t} />
        <HowItWorks t={t} />
        <section id="alumni" className="landing-wrap landing-split">
          <div>
            <h2>{t('landing.alumni')}</h2>
            <p>{t('landing.alumni.body')}</p>
          </div>
          <AlumniControls t={t} />
        </section>
        <section id="privacy" className="landing-band">
          <div className="landing-wrap landing-split">
            <div>
              <h2>{t('landing.control.title')}</h2>
              <p>{t('landing.control.body')}</p>
            </div>
            <ul>
              <li><Check size={18} aria-hidden="true" />{t('landing.control.point1')}</li>
              <li><Check size={18} aria-hidden="true" />{t('landing.control.point2')}</li>
              <li><Check size={18} aria-hidden="true" />{t('landing.control.point3')}</li>
            </ul>
          </div>
        </section>
        <section className="landing-wrap landing-final">
          <h2>{t('landing.finalCta.title')}</h2>
          <p>{t('landing.finalCta.body')}</p>
          <AccessLink t={t} />
        </section>
      </main>
      <footer className="landing-wrap">
        <span>{t('landing.footer.copyright')}</span>
        <Link to="/terms">{t('common.terms')}</Link>
        <Link to="/privacy">{t('common.privacy')}</Link>
      </footer>
    </div>
  );
}
