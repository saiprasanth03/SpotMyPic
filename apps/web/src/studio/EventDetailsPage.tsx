import React, { useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { ArrowLeft, ArrowDown, ArrowUp, Clock, Edit3, Plus, Trash2 } from 'lucide-react';
import { EVENT_STATUS_TRANSITIONS } from '@spotmypic/configuration';
import { STUDIO_PERMISSIONS } from '@spotmypic/permissions';
import type { EventAssignmentRole, EventStatus, SubEventStatus } from '@spotmypic/shared-types';
import { Badge, Button, Card, Input } from '@spotmypic/ui';
import { useAuth } from '../hooks/useAuth';
import { apiClient } from '../services/api';
import { EventCreationWizard } from './EventCreationWizard';
import { EventMediaTab } from './EventMediaTab';
import { EventQrTab } from './EventQrTab';
import { EVENT_STATUS_TONES, formatEventCategory } from './eventHelpers';

type EventTab =
  | 'overview'
  | 'media'
  | 'subEvents'
  | 'team'
  | 'qr'
  | 'gallery'
  | 'downloads'
  | 'retention'
  | 'branding'
  | 'future';

export function EventDetailsPage() {
  const { eventId } = useParams<{ eventId: string }>();
  const { t } = useTranslation();
  const { actor } = useAuth();
  const queryClient = useQueryClient();

  const [tab, setTab] = useState<EventTab>('overview');
  const [showEditWizard, setShowEditWizard] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const [statusReason, setStatusReason] = useState('');

  // Sub-event form state
  const [subTitle, setSubTitle] = useState('');
  const [subLocation, setSubLocation] = useState('');

  // Assignment form state
  const [assignUserId, setAssignUserId] = useState('');
  const [assignSubId, setAssignSubId] = useState('');
  const [assignRole, setAssignRole] = useState<EventAssignmentRole>('photographer');
  const [assignNotes, setAssignNotes] = useState('');

  const perms = new Set(actor?.permissions ?? []);
  const canUpdateEvent = perms.has(STUDIO_PERMISSIONS.EVENTS_UPDATE);
  const canArchiveEvent = perms.has(STUDIO_PERMISSIONS.EVENTS_ARCHIVE);
  const canReadSubs = perms.has(STUDIO_PERMISSIONS.SUBEVENTS_READ);
  const canCreateSubs = perms.has(STUDIO_PERMISSIONS.SUBEVENTS_CREATE);
  const canUpdateSubs = perms.has(STUDIO_PERMISSIONS.SUBEVENTS_UPDATE);
  const canAssignTeam = perms.has(STUDIO_PERMISSIONS.EVENTS_ASSIGN_MEMBERS);
  const canGenerateQr = perms.has(STUDIO_PERMISSIONS.QR_GENERATE);
  const canDownloadQr = perms.has(STUDIO_PERMISSIONS.QR_DOWNLOAD);
  const canRevokeQr = perms.has(STUDIO_PERMISSIONS.QR_REVOKE);
  const canReadMedia = perms.has(STUDIO_PERMISSIONS.MEDIA_READ);
  const canUploadPhoto = perms.has(STUDIO_PERMISSIONS.MEDIA_UPLOAD_PHOTO);
  const canUploadVideo = perms.has(STUDIO_PERMISSIONS.MEDIA_UPLOAD_VIDEO);
  const canDeleteMedia = perms.has(STUDIO_PERMISSIONS.MEDIA_DELETE_COPY);
  const canUnpublishMedia = perms.has(STUDIO_PERMISSIONS.MEDIA_UNPUBLISH);

  const eventQuery = useQuery({
    queryKey: ['studio-event', eventId],
    queryFn: () => apiClient.getEvent(eventId!),
    enabled: Boolean(eventId),
  });

  const subEventsQuery = useQuery({
    queryKey: ['studio-sub-events', eventId],
    queryFn: () => apiClient.listSubEvents(eventId!),
    enabled: Boolean(eventId) && canReadSubs,
  });

  const assignmentsQuery = useQuery({
    queryKey: ['studio-event-assignments', eventId],
    queryFn: () => apiClient.listEventAssignments(eventId!),
    enabled: Boolean(eventId),
  });

  const qrQuery = useQuery({
    queryKey: ['studio-event-qr', eventId],
    queryFn: () => apiClient.listEventQrLinks(eventId!),
    enabled: Boolean(eventId),
  });

  const [candidates, setCandidates] = useState<
    { userId: string; name: string; email: string; roleName: string }[]
  >([]);

  React.useEffect(() => {
    if (!eventId || !canAssignTeam) return;
    fetch(`/api/v1/studio/events/${encodeURIComponent(eventId)}/assignable-members`, {
      headers: {
        Authorization: `Bearer ${window.sessionStorage.getItem('smp_access_token') || ''}`,
      },
    })
      .then((r) => r.json())
      .then((j) => {
        if (j?.success && Array.isArray(j.data?.members)) {
          setCandidates(j.data.members);
        }
      })
      .catch(() => {});
  }, [eventId, canAssignTeam]);

  const refreshAll = () => {
    void queryClient.invalidateQueries({ queryKey: ['studio-event', eventId] });
    void queryClient.invalidateQueries({ queryKey: ['studio-sub-events', eventId] });
    void queryClient.invalidateQueries({ queryKey: ['studio-event-assignments', eventId] });
    void queryClient.invalidateQueries({ queryKey: ['studio-event-qr', eventId] });
    void queryClient.invalidateQueries({ queryKey: ['studio-events'] });
  };

  if (eventQuery.isLoading) {
    return <div className="py-12 text-center text-sm text-slate-500">{t('app.loading')}</div>;
  }

  if (eventQuery.isError || !eventQuery.data) {
    return (
      <Card className="p-8 text-center">
        <h2 className="text-lg font-semibold">Event inaccessible or not found</h2>
        <p className="mt-1 text-sm text-slate-500">
          {(eventQuery.error as Error | undefined)?.message || 'Unable to load event details.'}
        </p>
        <Link to="/studio/events" className="mt-4 inline-block text-sm text-amber-600 underline">
          {t('events.backToEvents')}
        </Link>
      </Card>
    );
  }

  const { event, statusHistory } = eventQuery.data;
  const subEvents = subEventsQuery.data?.subEvents ?? [];
  const assignments = assignmentsQuery.data?.assignments ?? [];
  const qrLinks = qrQuery.data?.links ?? [];

  const validTransitions = (EVENT_STATUS_TRANSITIONS[event.status] ?? []).filter((next) =>
    next === 'archived' ? canArchiveEvent : canUpdateEvent
  );

  const handleStatusTransition = async (nextStatus: EventStatus) => {
    setActionError(null);
    try {
      await apiClient.transitionEventStatus(event.id, {
        status: nextStatus,
        reason: statusReason.trim() || undefined,
      });
      setStatusReason('');
      refreshAll();
    } catch (err) {
      setActionError((err as Error).message || 'Failed to update status');
    }
  };

  const handleAddSubEvent = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!subTitle.trim()) return;
    setActionError(null);
    try {
      await apiClient.createSubEvent(event.id, {
        title: subTitle.trim(),
        location: subLocation.trim() || undefined,
        status: 'scheduled',
        inheritParentSettings: true,
      });
      setSubTitle('');
      setSubLocation('');
      refreshAll();
    } catch (err) {
      setActionError((err as Error).message || 'Failed to add sub-event');
    }
  };

  const handleMoveSub = async (idx: number, dir: -1 | 1) => {
    const nextIdx = idx + dir;
    if (nextIdx < 0 || nextIdx >= subEvents.length) return;
    const copy = [...subEvents];
    const [item] = copy.splice(idx, 1);
    copy.splice(nextIdx, 0, item!);
    await apiClient.reorderSubEvents(event.id, { orderedIds: copy.map((s) => s.id) });
    refreshAll();
  };

  const handleAssignSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!assignUserId) return;
    setActionError(null);
    try {
      await apiClient.createEventAssignment(event.id, {
        userId: assignUserId,
        subEventId: assignSubId || undefined,
        assignmentRole: assignRole,
        notes: assignNotes.trim() || undefined,
      });
      setAssignNotes('');
      refreshAll();
    } catch (err) {
      setActionError((err as Error).message || 'Failed to assign team member');
    }
  };

  const tabItems: { key: EventTab; label: string }[] = [
    { key: 'overview', label: t('events.tabs.overview') },
    ...(canReadMedia ? [{ key: 'media' as const, label: t('events.tabs.media') }] : []),
    { key: 'subEvents', label: `${t('events.tabs.subEvents')} (${subEvents.length})` },
    { key: 'team', label: `${t('events.tabs.team')} (${assignments.length})` },
    { key: 'qr', label: `${t('events.tabs.qr')} (${qrLinks.length})` },
    { key: 'gallery', label: t('events.tabs.gallery') },
    { key: 'downloads', label: t('events.tabs.downloads') },
    { key: 'retention', label: t('events.tabs.retention') },
    { key: 'branding', label: t('events.tabs.branding') },
    { key: 'future', label: t('events.tabs.future') },
  ];

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="space-y-1">
          <Link
            to="/studio/events"
            className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-500 hover:text-slate-900 dark:hover:text-slate-100"
          >
            <ArrowLeft className="h-3.5 w-3.5" /> {t('events.backToEvents')}
          </Link>
          <div className="flex flex-wrap items-center gap-2.5">
            <h1 className="text-2xl font-bold tracking-tight">{event.title}</h1>
            <Badge tone={EVENT_STATUS_TONES[event.status]}>{event.status.toUpperCase()}</Badge>
            <Badge tone="neutral">
              {formatEventCategory(event.eventType, event.customEventTypeLabel)}
            </Badge>
          </div>
          <p className="text-xs text-slate-500">
            {new Date(event.startAt).toLocaleString()} – {new Date(event.endAt).toLocaleString()} ·{' '}
            {[event.venueName, event.city].filter(Boolean).join(', ') || 'Venue TBD'}
          </p>
        </div>

        <div className="flex flex-wrap gap-2">
          {canUpdateEvent && (
            <Button type="button" variant="outline" onClick={() => setShowEditWizard(true)}>
              <Edit3 className="h-4 w-4" /> {t('events.editEvent')}
            </Button>
          )}
        </div>
      </div>

      {actionError && (
        <div className="rounded-lg bg-red-50 px-4 py-2 text-sm text-red-700 dark:bg-red-950/50 dark:text-red-300">
          {actionError}
        </div>
      )}

      {/* Navigation Tabs */}
      <div className="flex gap-1 overflow-x-auto border-b border-slate-200 dark:border-slate-800">
        {tabItems.map((item) => (
          <button
            key={item.key}
            type="button"
            onClick={() => setTab(item.key)}
            className={`shrink-0 border-b-2 px-3.5 py-2.5 text-xs font-semibold transition-colors ${
              tab === item.key
                ? 'border-amber-600 text-amber-600 dark:text-amber-400'
                : 'border-transparent text-slate-500 hover:text-slate-800 dark:hover:text-slate-200'
            }`}
          >
            {item.label}
          </button>
        ))}
      </div>

      {tab === 'overview' && (
        <div className="grid gap-6 lg:grid-cols-3">
          <div className="space-y-6 lg:col-span-2">
            <Card className="space-y-4 p-5">
              <h2 className="text-base font-semibold">Event Metadata & Contacts</h2>
              {event.description && <p className="text-sm text-slate-600 dark:text-slate-300">{event.description}</p>}
              <div className="grid gap-3 text-sm sm:grid-cols-2">
                <div>
                  <span className="text-xs text-slate-500">Slug</span>
                  <div className="font-mono text-xs">{event.slug}</div>
                </div>
                <div>
                  <span className="text-xs text-slate-500">Timezone</span>
                  <div>{event.timezone}</div>
                </div>
                <div>
                  <span className="text-xs text-slate-500">Venue Address</span>
                  <div>{event.venueAddress || '—'}</div>
                </div>
                <div>
                  <span className="text-xs text-slate-500">Expected Guests</span>
                  <div>{event.expectedGuestCount ?? '—'}</div>
                </div>
              </div>
              <div>
                <span className="text-xs font-medium text-slate-500">Hosts / Organizers</span>
                {event.hosts.length === 0 ? (
                  <p className="mt-1 text-xs text-slate-400">No host contacts listed.</p>
                ) : (
                  <ul className="mt-2 space-y-1.5 text-sm">
                    {event.hosts.map((h, i) => (
                      <li key={i} className="rounded-lg bg-slate-50 px-3 py-1.5 dark:bg-slate-800/60">
                        <span className="font-medium">{h.name}</span>
                        {h.roleLabel && <span className="ml-2 text-xs text-slate-500">({h.roleLabel})</span>}
                        {h.email && <span className="ml-2 text-xs text-slate-400">{h.email}</span>}
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            </Card>

            <Card className="space-y-3 p-5">
              <h2 className="text-base font-semibold">Status Audit History</h2>
              <div className="space-y-2">
                {statusHistory.map((h) => (
                  <div
                    key={h.id}
                    className="flex items-center justify-between rounded-lg border border-slate-100 px-3 py-2 text-xs dark:border-slate-800"
                  >
                    <div className="flex items-center gap-2">
                      <Clock className="h-3.5 w-3.5 text-slate-400" />
                      <span>
                        {h.fromStatus ? `${h.fromStatus} -> ` : ''}
                        <strong>{h.toStatus}</strong>
                        {h.reason ? ` (${h.reason})` : ''}
                      </span>
                    </div>
                    <span className="text-slate-400">
                      {h.changedByName || 'User'} · {new Date(h.createdAt).toLocaleString()}
                    </span>
                  </div>
                ))}
              </div>
            </Card>
          </div>

          <Card className="h-fit space-y-4 p-5">
            <h2 className="text-base font-semibold">Event Lifecycle Controls</h2>
            {validTransitions.length === 0 ? (
              <p className="text-xs text-slate-500">No lifecycle actions available for your role.</p>
            ) : (
              <div className="space-y-3">
                <Input
                  name="statusReason"
                  placeholder="Optional reason for audit log"
                  value={statusReason}
                  onChange={(e) => setStatusReason(e.target.value)}
                />
                <div className="flex flex-wrap gap-2">
                  {validTransitions.map((next) => (
                    <Button
                      key={next}
                      type="button"
                      size="sm"
                      variant={next === 'cancelled' || next === 'archived' ? 'outline' : 'primary'}
                      onClick={() => void handleStatusTransition(next)}
                    >
                      Mark {next.toUpperCase()}
                    </Button>
                  ))}
                </div>
              </div>
            )}
          </Card>
        </div>
      )}

      {tab === 'subEvents' && (
        <div className="space-y-6">
          {canCreateSubs && (
            <Card className="p-5">
              <h2 className="text-sm font-semibold">Add Sub-Event / Session / Function</h2>
              <form onSubmit={handleAddSubEvent} className="mt-3 grid gap-3 sm:grid-cols-3">
                <Input
                  name="subTitle"
                  placeholder="Sub-event title (e.g., Haldi, Keynote, Finals)"
                  value={subTitle}
                  onChange={(e) => setSubTitle(e.target.value)}
                />
                <Input
                  name="subLocation"
                  placeholder="Location / Hall / Stage"
                  value={subLocation}
                  onChange={(e) => setSubLocation(e.target.value)}
                />
                <Button type="submit">
                  <Plus className="h-4 w-4" /> Add Sub-Event
                </Button>
              </form>
            </Card>
          )}
          <Card className="divide-y divide-slate-200 dark:divide-slate-800">
            {subEvents.length === 0 ? (
              <div className="p-8 text-center text-sm text-slate-500">No sub-events added yet.</div>
            ) : (
              subEvents.map((s, idx) => (
                <div
                  key={s.id}
                  className="flex flex-wrap items-center justify-between gap-3 p-4 text-sm"
                >
                  <div>
                    <div className="flex items-center gap-2">
                      <span className="font-semibold">
                        {s.sortOrder}. {s.title}
                      </span>
                      <Badge tone={EVENT_STATUS_TONES[s.status]}>{s.status}</Badge>
                      <Badge tone="neutral">
                        {s.inheritParentSettings ? 'Inherits Parent' : 'Custom Override'}
                      </Badge>
                    </div>
                    <div className="mt-0.5 text-xs text-slate-500">
                      {s.location || 'No sub-location'} · {s.assignedTeamCount} assigned ·{' '}
                      {s.activeQrCount} QRs
                    </div>
                  </div>
                  {canUpdateSubs && (
                    <div className="flex items-center gap-1.5">
                      <Button
                        type="button"
                        size="sm"
                        variant="ghost"
                        disabled={idx === 0}
                        onClick={() => void handleMoveSub(idx, -1)}
                      >
                        <ArrowUp className="h-4 w-4" />
                      </Button>
                      <Button
                        type="button"
                        size="sm"
                        variant="ghost"
                        disabled={idx === subEvents.length - 1}
                        onClick={() => void handleMoveSub(idx, 1)}
                      >
                        <ArrowDown className="h-4 w-4" />
                      </Button>
                      <select
                        value={s.status}
                        onChange={async (e) => {
                          await apiClient.updateSubEvent(event.id, s.id, {
                            status: e.target.value as SubEventStatus,
                          });
                          refreshAll();
                        }}
                        className="h-8 rounded-md border border-slate-300 bg-white px-2 text-xs dark:border-slate-700 dark:bg-slate-950"
                      >
                        {['draft', 'scheduled', 'live', 'paused', 'completed', 'archived', 'cancelled'].map(
                          (st) => (
                            <option key={st} value={st}>
                              {st}
                            </option>
                          )
                        )}
                      </select>
                    </div>
                  )}
                </div>
              ))
            )}
          </Card>
        </div>
      )}

      {tab === 'team' && (
        <div className="space-y-6">
          {canAssignTeam && (
            <Card className="p-5">
              <h2 className="text-sm font-semibold">Assign Studio Team Member to Event</h2>
              <form onSubmit={handleAssignSubmit} className="mt-3 grid gap-3 sm:grid-cols-5">
                <select
                  value={assignUserId}
                  onChange={(e) => setAssignUserId(e.target.value)}
                  className="h-10 rounded-lg border border-slate-300 bg-white px-3 text-sm dark:border-slate-700 dark:bg-slate-950"
                >
                  <option value="">Select team member...</option>
                  {candidates.map((c) => (
                    <option key={c.userId} value={c.userId}>
                      {c.name} ({c.roleName})
                    </option>
                  ))}
                </select>
                <select
                  value={assignRole}
                  onChange={(e) => setAssignRole(e.target.value as EventAssignmentRole)}
                  className="h-10 rounded-lg border border-slate-300 bg-white px-3 text-sm dark:border-slate-700 dark:bg-slate-950"
                >
                  <option value="lead_photographer">Lead Photographer</option>
                  <option value="photographer">Photographer</option>
                  <option value="videographer">Videographer</option>
                  <option value="editor">Editor</option>
                  <option value="event_coordinator">Event Coordinator</option>
                  <option value="viewer">Viewer</option>
                </select>
                <select
                  value={assignSubId}
                  onChange={(e) => setAssignSubId(e.target.value)}
                  className="h-10 rounded-lg border border-slate-300 bg-white px-3 text-sm dark:border-slate-700 dark:bg-slate-950"
                >
                  <option value="">Entire Event</option>
                  {subEvents.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.title}
                    </option>
                  ))}
                </select>
                <Input
                  name="assignNotes"
                  placeholder="Optional assignment note"
                  value={assignNotes}
                  onChange={(e) => setAssignNotes(e.target.value)}
                />
                <Button type="submit" disabled={!assignUserId}>
                  Assign Member
                </Button>
              </form>
            </Card>
          )}
          <Card className="divide-y divide-slate-200 dark:divide-slate-800">
            {assignments.length === 0 ? (
              <div className="p-8 text-center text-sm text-slate-500">
                No team members explicitly assigned yet.
              </div>
            ) : (
              assignments.map((a) => (
                <div key={a.id} className="flex flex-wrap items-center justify-between gap-3 p-4 text-sm">
                  <div>
                    <div className="font-semibold">
                      {a.userName} <span className="text-xs font-normal text-slate-500">({a.userEmail})</span>
                    </div>
                    <div className="mt-1 flex flex-wrap gap-2 text-xs">
                      <Badge tone="info">{a.assignmentRole.replace('_', ' ')}</Badge>
                      <Badge tone="neutral">{a.roleName}</Badge>
                      <Badge tone="neutral">{a.subEventTitle ? `Sub-Event: ${a.subEventTitle}` : 'Full Event'}</Badge>
                    </div>
                  </div>
                  {canAssignTeam && (
                    <Button
                      type="button"
                      size="sm"
                      variant="ghost"
                      onClick={async () => {
                        await apiClient.removeEventAssignment(event.id, a.id);
                        refreshAll();
                      }}
                    >
                      <Trash2 className="h-4 w-4 text-red-500" />
                    </Button>
                  )}
                </div>
              ))
            )}
          </Card>
        </div>
      )}

      {tab === 'qr' && (
        <EventQrTab
          eventId={event.id}
          eventSlug={event.slug}
          links={qrLinks}
          subEvents={subEvents}
          canGenerate={canGenerateQr}
          canDownload={canDownloadQr}
          canRevoke={canRevokeQr}
          onChanged={refreshAll}
        />
      )}

      {tab === 'media' && canReadMedia && (
        <EventMediaTab
          eventId={event.id}
          subEvents={subEvents}
          canUploadPhoto={canUploadPhoto}
          canUploadVideo={canUploadVideo}
          canDeleteCopy={canDeleteMedia}
          canUnpublish={canUnpublishMedia}
          onMediaMutated={refreshAll}
        />
      )}

      {tab === 'gallery' && (
        <Card className="space-y-3 p-5 text-sm">
          <h2 className="font-semibold">Gallery Configuration</h2>
          <p className="text-xs text-slate-500">
            Guest Access Mode: <strong>{event.galleryConfig.guestAccessMode}</strong> · Approval:{' '}
            <strong>{event.galleryConfig.approvalMode}</strong> · Watermark:{' '}
            <strong>{event.galleryConfig.watermarkEnabled ? 'Enabled' : 'Disabled'}</strong>
          </p>
          <p className="text-xs text-amber-700 dark:text-amber-300">
            Use Edit Event to adjust gallery settings. Live photo uploads & AI selfie matching launch in Phases 5-8.
          </p>
        </Card>
      )}

      {tab === 'downloads' && (
        <Card className="space-y-3 p-5 text-sm">
          <h2 className="font-semibold">Download Rules</h2>
          <p className="text-xs text-slate-500">
            Compressed photos: {event.downloadConfig.compressedPhotoAllowed ? 'Allowed' : 'Off'} ·
            Originals: {event.downloadConfig.originalPhotoAllowed ? 'Allowed' : 'Off'} · Videos:{' '}
            {event.downloadConfig.videoAllowed ? 'Allowed' : 'Off'} · Max ZIP:{' '}
            {event.downloadConfig.maxZipItems} items
          </p>
          <p className="text-xs text-amber-700 dark:text-amber-300">
            Actual ZIP/asset download delivery engine activates in Phase 9.
          </p>
        </Card>
      )}

      {tab === 'retention' && (
        <Card className="space-y-3 p-5 text-sm">
          <h2 className="font-semibold">Temporary Cloud Retention Policy</h2>
          <p className="text-xs text-slate-500">
            Mode: {event.retentionConfig.inheritStudioPolicy ? 'Inherits Studio Policy' : 'Custom'} ·
            Compressed Photos: {event.retentionConfig.compressedPhotoDays}d · Original Photos:{' '}
            {event.retentionConfig.originalPhotoDays}d · Videos: {event.retentionConfig.videoDays}d ·
            ZIP Cache: {event.retentionConfig.zipHours}h
          </p>
          <p className="text-xs text-amber-700 dark:text-amber-300">
            Automated expiry & cleanup scheduler launches in Phase 11 (bounded by your Master Admin quota cap).
          </p>
        </Card>
      )}

      {tab === 'branding' && (
        <Card className="space-y-3 p-5 text-sm">
          <h2 className="font-semibold">Event Landing Page Branding</h2>
          <p className="text-xs text-slate-500">
            Primary: {event.brandingConfig.primaryColor || 'Default Studio'} · Accent:{' '}
            {event.brandingConfig.accentColor || 'Default Studio'}
          </p>
          {event.brandingConfig.welcomeMessage && (
            <p className="text-xs">Welcome Message: {event.brandingConfig.welcomeMessage}</p>
          )}
        </Card>
      )}

      {tab === 'future' && (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {[
            ['Phase 6 — Desktop Auto Sync', 'Pair photographer cameras & local watch folders cleanly (not yet operational).'],
            ['Phases 7-8 — Guest Selfie & AI', 'Guest OTP login & Rekognition/local face matching (not yet operational).'],
            ['Phase 9 — Selective Downloads', 'Watermarked & ZIP download delivery (not yet operational).'],
            ['Phase 10 — Video Proxy & Clips', 'FFmpeg proxy transcoding & personalized clips (not yet operational).'],
            ['Phases 11-12 — Retention & Alerts', 'Automated retention cleanup & WhatsApp/email notifications (not yet operational).'],
          ].map(([title, desc]) => (
            <Card key={title} className="p-4">
              <Badge tone="warning">Upcoming Module</Badge>
              <h3 className="mt-2 text-sm font-semibold">{title}</h3>
              <p className="mt-1 text-xs text-slate-500">{desc}</p>
            </Card>
          ))}
        </div>
      )}

      {showEditWizard && (
        <EventCreationWizard
          mode="edit"
          initialEvent={event}
          onClose={() => setShowEditWizard(false)}
          onSaved={() => {
            setShowEditWizard(false);
            refreshAll();
          }}
        />
      )}
    </div>
  );
}
