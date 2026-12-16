import { useState } from 'react';
import { Plus, X } from 'lucide-react';
import { useT } from '../../i18n/index.jsx';
import api from '../../api/index.js';
import { groupCareerByCompany, formatPeriod } from '../../lib/profile.mjs';
import { monthYearValue, parseMonthYear } from '../../lib/monthYear.mjs';
import { Surface, SurfaceHeader, SurfaceBody } from '../Surface.jsx';
import { Button } from '../ui/button.jsx';
import { useConfirm } from '../ui/confirm.jsx';
import CareerEntryFields from '../CareerEntryFields.jsx';
import CvImport from '../CvImport.jsx';

const emptyEntry = { role: '', department: '', company: '', description: '', start_date: '', end_date: '' };

function careerPayload({ role, department, company, description, start_date, end_date }) {
  const start = parseMonthYear(start_date);
  const end = parseMonthYear(end_date);
  return { role, department, company, description, start_year: start.year, start_month: start.month,
    end_year: end.year, end_month: end.month };
}

export default function CareerHistory({ active, profile, isOwnProfile, onImported, onSaved, onRemoved, showToast }) {
  const { t } = useT();
  const [confirm, confirmDialog] = useConfirm();
  const [newCareer, setNewCareer] = useState(emptyEntry);
  const [showAddCareer, setShowAddCareer] = useState(false);
  const [editingCareerId, setEditingCareerId] = useState(null);
  const [editCareerDraft, setEditCareerDraft] = useState(null);
  const [careerBusy, setCareerBusy] = useState(false);

  async function handleAddCareer() {
    if (!newCareer.role.trim() || !newCareer.department.trim() || careerBusy) return;
    const payload = careerPayload(newCareer);
    setCareerBusy(true);
    try {
      const { data } = await api.post('/users/me/career', payload);
      onSaved(data);
      setNewCareer(emptyEntry);
      setShowAddCareer(false);
      showToast(t('profile.toast.careerAdded'));
    } catch {
      showToast(t('profile.toast.careerSaveError'));
    } finally {
      setCareerBusy(false);
    }
  }

  async function handleDeleteCareer(id) {
    if (careerBusy || !(await confirm(t('profile.career.confirmRemove')))) return;
    setCareerBusy(true);
    try {
      await api.delete(`/users/me/career/${id}`);
      onRemoved(id);
      showToast(t('profile.toast.entryRemoved'));
    } catch {
      showToast(t('profile.toast.careerSaveError'));
    } finally {
      setCareerBusy(false);
    }
  }

  function startEditCareer(entry) {
    setEditingCareerId(entry.id);
    setEditCareerDraft({
      role: entry.role || '',
      department: entry.department || '',
      company: entry.company || '',
      description: entry.description || '',
      start_date: monthYearValue(entry.start_year, entry.start_month),
      end_date: monthYearValue(entry.end_year, entry.end_month),
    });
  }

  function cancelEditCareer() {
    setEditingCareerId(null);
    setEditCareerDraft(null);
  }

  async function handleSaveEditedCareer() {
    if (!editingCareerId || !editCareerDraft || careerBusy) return;
    if (!editCareerDraft.role.trim() || !editCareerDraft.department.trim()) return;
    const payload = careerPayload(editCareerDraft);
    setCareerBusy(true);
    try {
      const { data } = await api.put(`/users/me/career/${editingCareerId}`, payload);
      onSaved(data);
      cancelEditCareer();
      showToast(t('profile.toast.entryUpdated'));
    } catch {
      showToast(t('profile.toast.careerSaveError'));
    } finally {
      setCareerBusy(false);
    }
  }

  if (!active) return null;
  return (
    <>
      {confirmDialog}
      <Surface className="profile-section">
        <SurfaceHeader
          title={t('profile.career.title')}
          action={
            isOwnProfile ? (
              <div className="flex items-center gap-2">
              <CvImport profile={profile} onApplied={onImported} />
              <Button
                type="button"
                variant={showAddCareer ? 'outline' : 'default'}
                size="icon"
                aria-label={showAddCareer ? t('profile.btn.cancel') : t('profile.career.addEntry')}
                title={showAddCareer ? t('profile.btn.cancel') : t('profile.career.addEntry')}
                aria-expanded={showAddCareer}
                onClick={() => setShowAddCareer(!showAddCareer)}
              >
                {showAddCareer ? <X className="size-5" /> : <Plus className="size-5" />}
              </Button>
              </div>
            ) : null
          }
        />
        <SurfaceBody className="pt-5">

        {isOwnProfile && showAddCareer && (
          <div className="career-entry-form mb-5">
            <CareerEntryFields value={newCareer} onChange={setNewCareer} />
              <Button size="sm" disabled={careerBusy} onClick={handleAddCareer}>{t('profile.career.add')}</Button>
          </div>
        )}

        {profile.career?.length > 0 ? (
          <div className="space-y-5">
            {groupCareerByCompany(profile.career).map((group, gIdx) => (
              <div key={`group-${gIdx}-${group.company || 'no-co'}`} className="space-y-2">
                {group.company && group.entries.length > 1 && (
                  <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                    {group.company}
                  </p>
                )}
                <div className={group.entries.length > 1 ? 'space-y-3 pl-4' : 'space-y-3'}>
            {group.entries.map(entry => (
              editingCareerId === entry.id && editCareerDraft ? (
                <div key={entry.id} className="career-entry-form">
                  <CareerEntryFields value={editCareerDraft} onChange={setEditCareerDraft} />
                  <div className="flex gap-2">
                    <Button size="sm" disabled={careerBusy} onClick={handleSaveEditedCareer}>{t('profile.btn.save')}</Button>
                    <Button size="sm" variant="ghost" onClick={cancelEditCareer}>{t('profile.btn.cancel')}</Button>
                  </div>
                </div>
              ) : (
                <div key={entry.id} className="profile-career-entry flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <p className="font-medium text-sm text-foreground">{entry.role}</p>
                    <p className="text-xs text-muted-foreground">
                      {entry.department}
                      {/* Hide the company name on individual rows when it's
                          already shown as the group header above. */}
                      {entry.company && group.entries.length === 1 && ` · ${entry.company}`}
                      {(entry.start_year || entry.end_year) && ` · ${formatPeriod(entry.start_year, entry.start_month, entry.end_year, entry.end_month, t('profile.career.present'), t('profile.career.monthsShort').split(','))}`}
                    </p>
                    {entry.description && (
                      <p className="text-xs text-secondary-foreground mt-1">{entry.description}</p>
                    )}
                  </div>
                  {isOwnProfile && (
                    <div className="profile-career-actions flex shrink-0 items-center gap-2">
                      <Button variant="ghost" size="sm" disabled={careerBusy} onClick={() => startEditCareer(entry)}>{t('profile.career.edit')}</Button>
                      <Button variant="danger" size="sm" disabled={careerBusy} onClick={() => handleDeleteCareer(entry.id)}>
                        {t('profile.career.remove')}
                      </Button>
                    </div>
                  )}
                </div>
              )
            ))}
                </div>
              </div>
            ))}
          </div>
        ) : (
          <p className="text-sm text-muted-foreground">{isOwnProfile ? t('profile.career.emptyOwn') : t('profile.career.emptyOther')}</p>
        )}
        </SurfaceBody>
      </Surface>
    </>
  );
}
