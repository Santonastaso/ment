import { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '../../context/AuthContext.jsx';
import { useT } from '../../i18n/index.jsx';
import api, { invokeUserFunction } from '../../api/index.js';
import { Button } from '@/components/ui/button';
import { Download, Info, Trash2 } from 'lucide-react';
import { Field } from '../ui/field.jsx';
import { exportToCsv } from '../../lib/exportCsv.mjs';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '../ui/dialog.jsx';

function CalendarConnections() {
  const { t } = useT();
  const [accounts, setAccounts] = useState([]);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let active = true;
    setFailed(false);
    invokeUserFunction('calendar-provider', { action: 'status' }).then(({ data, error }) => {
      if (!active) return;
      if (error || !data?.connections) setFailed(true);
      else setAccounts(data.connections);
    }).catch(() => { if (active) setFailed(true); });
    return () => { active = false; };
  }, [attempt]);

  async function disconnect(provider) {
    setBusy(true);
    try {
      const { data, error } = await invokeUserFunction('calendar-provider', { action: 'disconnect', provider });
      if (error || !data?.disconnected) throw new Error();
      setAccounts(items => items.filter(item => item.provider !== provider));
    } catch { setFailed(true); }
    finally { setBusy(false); }
  }

  if (!accounts.length && !failed) return null;
  return <section className="settings-panel settings-data-section">
    <h3 className="settings-heading">{t('components.ics.accounts')}</h3>
    {failed && <div role="alert">{t('components.ics.connectFailed')} <Button onClick={() => setAttempt(n => n + 1)}>{t('explorer.retry')}</Button></div>}
    {!!accounts.length && <p className="settings-hint">{t('components.ics.disconnectHint')}</p>}
    {accounts.map(account => <Button key={account.provider} variant="outline" className="mt-2"
      disabled={busy} onClick={() => disconnect(account.provider)}>
      {t('components.ics.disconnect', { provider: account.provider === 'google' ? 'Google' : 'Microsoft' })}
    </Button>)}
  </section>;
}

export default function ProfileData({ active, profile, setProfile, showToast, setToast, setProfileInfo }) {
  const { t } = useT();
  const { signOut } = useAuth();
  const navigate = useNavigate();
  const [exporting, setExporting] = useState(false);
  const [aiSaving, setAiSaving] = useState(false);
  const [cvWithdrawing, setCvWithdrawing] = useState(false);
  const [cvWithdrawalError, setCvWithdrawalError] = useState('');
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [deleteWord, setDeleteWord] = useState('');
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState('');
  // GDPR access and portability: everything stored about the member, as one
  // CSV file, built by the database for the signed-in user only.
  async function handleExportData() {
    setExporting(true);
    try {
      const res = await api.get('/users/me/export');
      const url = URL.createObjectURL(new Blob([exportToCsv(res.data)], { type: 'text/csv;charset=utf-8' }));
      const link = Object.assign(document.createElement('a'), { href: url, download: `ment-data-${new Date().toISOString().slice(0, 10)}.csv` });
      document.body.appendChild(link);
      link.click();
      // Give the browser time to claim both the anchor and the blob. Removing
      // either immediately can cancel the download in Chromium and mobile WebKit.
      window.setTimeout(() => {
        link.remove();
        URL.revokeObjectURL(url);
      }, 1000);
    } catch {
      showToast(t('profile.data.error'));
    } finally {
      setExporting(false);
    }
  }

  // GDPR objection: keeps the member out of AI matching, CV reading and
  // reflection tagging. The directory still lists them.
  async function setAiOptOut(optOut) {
    setAiSaving(true);
    try {
      const res = await api.put('/users/me', { ai_opt_out: optOut });
      setProfile(prev => ({ ...prev, ...res.data }));
      showToast(t(optOut ? 'profile.ai.offSaved' : 'profile.ai.onSaved'));
    } catch {
      showToast(t('components.sessionRequest.errorGeneric'));
    } finally {
      setAiSaving(false);
    }
  }

  async function withdrawCvConsent() {
    setCvWithdrawing(true);
    setCvWithdrawalError('');
    setToast('');
    try {
      await api.post('/users/me/consents/cv/withdraw');
      showToast(t('profile.ai.cvWithdrawn'));
    } catch (error) {
      setCvWithdrawalError(error?.response?.data?.error === 'cv_upload_cleanup_pending'
        ? 'profile.ai.cvCleanupPending'
        : 'components.sessionRequest.errorGeneric');
    } finally {
      setCvWithdrawing(false);
    }
  }

  // GDPR erasure. The server removes the data and closes the login; the
  // session here is then ended, since it can no longer be used.
  async function handleDeleteAccount() {
    setDeleting(true);
    setDeleteError('');
    try {
      await api.post('/users/me/delete');
      await signOut();
      navigate('/login', { replace: true });
    } catch {
      setDeleteError(t('profile.delete.error'));
      setDeleting(false);
    }
  }

  if (!active) return null;
  return (
    <>
      <div className="settings-stack">
          <CalendarConnections />
          <section className="settings-panel settings-data-section">
            <div className="flex items-center gap-1">
              <h3 className="settings-heading">{t('profile.data.title')}</h3>
              <Button type="button" variant="ghost" size="icon-sm" onClick={() => setProfileInfo('data')} aria-label={t('profile.data.help')} title={t('profile.data.help')}><Info aria-hidden="true" /></Button>
            </div>
            <Button type="button" variant="outline" className="mt-3" data-testid="export-my-data" onClick={handleExportData} disabled={exporting}>
              <Download />{exporting ? t('profile.data.preparing') : t('profile.data.download')}
            </Button>
          </section>
          <section className="settings-panel settings-data-section">
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-1">
                <h3 className="settings-heading">{t('profile.ai.title')}</h3>
                <Button type="button" variant="ghost" size="icon-sm" onClick={() => setProfileInfo('ai')} aria-label={t(profile.ai_opt_out ? 'profile.ai.offHelp' : 'profile.ai.onHelp')} title={t(profile.ai_opt_out ? 'profile.ai.offHelp' : 'profile.ai.onHelp')}><Info aria-hidden="true" /></Button>
              </div>
              <button
                type="button"
                role="switch"
                className="availability-switch shrink-0"
                data-testid="toggle-ai"
                aria-checked={!profile.ai_opt_out}
                aria-label={t('profile.ai.title')}
                disabled={aiSaving}
                onClick={() => setAiOptOut(!profile.ai_opt_out)}
              />
            </div>
            <Button type="button" variant="outline" size="sm" className="mt-2" data-testid="withdraw-cv-consent"
              onClick={withdrawCvConsent} disabled={cvWithdrawing}>
              {t('profile.ai.cvWithdraw')}
            </Button>
            {cvWithdrawalError && <p role="alert" className="mt-2 text-xs text-destructive">{t(cvWithdrawalError)}</p>}
          </section>
          <section className="settings-panel settings-data-section">
            <div className="flex items-center gap-1">
              <h3 className="settings-heading">{t('profile.delete.title')}</h3>
              <Button type="button" variant="ghost" size="icon-sm" onClick={() => setProfileInfo('delete')} aria-label={t('profile.delete.help')} title={t('profile.delete.help')}><Info aria-hidden="true" /></Button>
            </div>
            <Button type="button" variant="outline" className="mt-3 text-destructive hover:text-destructive" data-testid="delete-account" onClick={() => { setDeleteWord(''); setDeleteError(''); setDeleteOpen(true); }}>
              <Trash2 />{t('profile.delete.button')}
            </Button>
          </section>
      </div>
      <Dialog open={deleteOpen} onOpenChange={open => { if (!deleting) setDeleteOpen(open); }}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{t('profile.delete.confirmTitle')}</DialogTitle>
            <DialogDescription>{t('profile.delete.confirmBody')}</DialogDescription>
          </DialogHeader>
          <Field
            label={t('profile.delete.typeWord', { word: t('profile.delete.word') })}
            value={deleteWord}
            onChange={e => setDeleteWord(e.target.value)}
            autoComplete="off"
            data-testid="delete-account-word"
          />
          {deleteError && <p role="alert" className="text-sm text-destructive">{deleteError}</p>}
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setDeleteOpen(false)} disabled={deleting}>{t('common.cancel')}</Button>
            <Button type="button" variant="danger" data-testid="delete-account-confirm" onClick={handleDeleteAccount}
              disabled={deleting || deleteWord.trim().toLocaleUpperCase() !== t('profile.delete.word').toLocaleUpperCase()}>
              {deleting ? t('profile.delete.deleting') : t('profile.delete.confirm')}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
