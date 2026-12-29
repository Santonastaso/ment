import { useEffect, useRef, useState } from 'react';
import api from '../../api/index.js';
import { Surface, SurfaceBody, SurfaceHeader } from '../Surface.jsx';
import { Badge } from '../ui/badge.jsx';
import { Button } from '../ui/button.jsx';
import { formatAdminDate } from './adminPm.js';

export default function AdminFeedback({ active, t }) {
  const generation = useRef(0);
  const [feedback, setFeedback] = useState([]);
  const [feedbackLoading, setFeedbackLoading] = useState(false);
  const [feedbackFilter, setFeedbackFilter] = useState('');
  const [saving, setSaving] = useState(new Set());
  const [loadFailed, setLoadFailed] = useState(false);
  const [saveFailed, setSaveFailed] = useState(false);

  const [revision, reload] = useState(0);
  useEffect(() => {
    if (active) loadFeedback(feedbackFilter);
    return () => { generation.current++; };
  }, [active, feedbackFilter, revision]);

  async function loadFeedback(status = feedbackFilter) {
    const request = ++generation.current;
    setLoadFailed(false);
    setFeedbackLoading(true);
    try {
      const params = status ? `?status=${encodeURIComponent(status)}` : '';
      const res = await api.get(`/admin/feedback${params}`);
      if (request === generation.current) setFeedback(Array.isArray(res.data) ? res.data : []);
    } catch {
      if (request === generation.current) setLoadFailed(true);
    } finally {
      if (request === generation.current) setFeedbackLoading(false);
    }
  }

  async function updateFeedbackStatus(id, nextStatus) {
    setSaving(ids => new Set(ids).add(id));
    setSaveFailed(false);
    try {
      await api.put(`/admin/feedback/${id}`, { status: nextStatus });
      // Re-read the current filter, even if it changed while saving.
      reload(value => value + 1);
    } catch {
      setSaveFailed(true);
    } finally {
      setSaving(ids => {
        const next = new Set(ids);
        next.delete(id);
        return next;
      });
    }
  }

  if (!active) return null;
  return (
    <Surface className="profile-section">
      <SurfaceHeader
        title={t('admin.feedback.title')}
        description={
          !loadFailed && !feedbackLoading && feedback.length
            ? (feedback.length === 1
                ? t('admin.feedback.descriptionOne', { count: feedback.length })
                : t('admin.feedback.descriptionMany', { count: feedback.length }))
            : t('admin.feedback.descriptionEmpty')
        }
        action={
          <div className="flex flex-wrap items-center gap-2">
            <select aria-label={t('admin.feedback.allStatuses')}
              className="input filter-control w-44 text-sm"
              value={feedbackFilter}
              onChange={e => setFeedbackFilter(e.target.value)}
            >
              <option value="">{t('admin.feedback.allStatuses')}</option>
              <option value="new">{t('admin.feedback.statusNew')}</option>
              <option value="reviewing">{t('admin.feedback.statusReviewing')}</option>
              <option value="resolved">{t('admin.feedback.statusResolved')}</option>
            </select>
            <Button type="button" variant="outline" size="sm" className="filter-control" onClick={() => loadFeedback(feedbackFilter)} disabled={feedbackLoading}>
              {feedbackLoading ? t('admin.common.refreshing') : t('admin.common.refresh')}
            </Button>
          </div>
        }
      />
      <SurfaceBody className="pt-5">
        <p className="mb-4 rounded-[var(--item-radius)] border border-border bg-muted/30 px-3 py-2 text-sm text-muted-foreground">{t('admin.pm.feedbackInbox')}</p>
        {saveFailed && <p role="alert">{t('admin.feedback.saveFailed')}</p>}
        {loadFailed ? (
          <p role="alert">{t('admin.feedback.loadFailed')}</p>
        ) : feedbackLoading ? (
          <p className="text-sm text-muted-foreground">{t('admin.common.loading')}</p>
        ) : feedback.length ? (
          <ul className="space-y-3">
            {feedback.map(item => (
              <li
                key={item.id}
                data-testid="feedback-item"
                className="rounded-[var(--panel-radius)] border border-border bg-card/40 p-4"
              >
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2 text-xs">
                      <span className="font-medium uppercase tracking-wide text-foreground">{item.category}</span>
                      <span className="text-muted-foreground">·</span>
                      <span className="text-muted-foreground">{item.user?.name || t('admin.feedback.unknownUser')}</span>
                      {item.user?.department && (
                        <>
                          <span className="text-muted-foreground">·</span>
                          <span className="text-muted-foreground">{item.user.department}</span>
                        </>
                      )}
                      <span className="text-muted-foreground">·</span>
                      <span className="text-muted-foreground">{formatAdminDate(item.created_at)}</span>
                      <Badge variant="secondary">{t(`admin.pm.delivery.${item.delivery?.status || 'demo'}`)}</Badge>
                    </div>
                    <p className="mt-2 whitespace-pre-wrap text-sm text-foreground">{item.message}</p>
                  </div>
                  <select aria-label={t('admin.feedback.itemStatus', { id: item.id })}
                    className="input filter-control w-44 text-sm"
                    value={item.status}
                    disabled={saving.has(item.id)}
                    onChange={e => updateFeedbackStatus(item.id, e.target.value)}
                  >
                    <option value="new">{t('admin.feedback.statusNew')}</option>
                    <option value="reviewing">{t('admin.feedback.statusReviewing')}</option>
                    <option value="resolved">{t('admin.feedback.statusResolved')}</option>
                  </select>
                </div>
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-sm text-muted-foreground">{t('admin.feedback.empty')}</p>
        )}
      </SurfaceBody>
    </Surface>
  );
}
