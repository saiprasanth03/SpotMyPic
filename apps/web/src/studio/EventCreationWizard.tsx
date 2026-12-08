import React, { useState } from 'react';
import { Plus, Trash2, X } from 'lucide-react';
import { BUILT_IN_EVENT_TYPES } from '@spotmypic/configuration';
import type {
  BuiltInEventType,
  EventGuestAccessMode,
  EventHostContact,
  EventSummary,
} from '@spotmypic/shared-types';
import { Button, Input } from '@spotmypic/ui';
import { apiClient } from '../services/api';
import { toLocalDateTimeInput } from './eventHelpers';

interface StarterSubEventDraft {
  title: string;
  location: string;
  startAt: string;
  endAt: string;
}

interface EventCreationWizardProps {
  mode: 'create' | 'edit';
  initialEvent?: EventSummary;
  maxRetentionDays?: number;
  onClose: () => void;
  onSaved: (event: EventSummary) => void;
}

const STEPS = [
  'Identity',
  'Schedule & Venue',
  'Hosts & Organizers',
  'Sub-Events',
  'Gallery & Access',
  'Downloads & Retention',
  'Branding & Review',
];

export function EventCreationWizard({
  mode,
  initialEvent,
  maxRetentionDays = 30,
  onClose,
  onSaved,
}: EventCreationWizardProps) {
  const defaultStart = new Date(Date.now() + 86400 * 1000);
  const defaultEnd = new Date(Date.now() + 2 * 86400 * 1000);

  const [step, setStep] = useState(0);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Step 1: Identity
  const [title, setTitle] = useState(initialEvent?.title ?? '');
  const [slug, setSlug] = useState(initialEvent?.slug ?? '');
  const [eventType, setEventType] = useState<BuiltInEventType>(
    initialEvent?.eventType ?? 'corporate_event'
  );
  const [customEventTypeLabel, setCustomEventTypeLabel] = useState(
    initialEvent?.customEventTypeLabel ?? ''
  );
  const [description, setDescription] = useState(initialEvent?.description ?? '');

  // Step 2: Schedule & Venue
  const [startAt, setStartAt] = useState(
    initialEvent ? toLocalDateTimeInput(initialEvent.startAt) : toLocalDateTimeInput(defaultStart.toISOString())
  );
  const [endAt, setEndAt] = useState(
    initialEvent ? toLocalDateTimeInput(initialEvent.endAt) : toLocalDateTimeInput(defaultEnd.toISOString())
  );
  const [timezone, setTimezone] = useState(initialEvent?.timezone ?? 'Asia/Kolkata');
  const [venueName, setVenueName] = useState(initialEvent?.venueName ?? '');
  const [venueAddress, setVenueAddress] = useState(initialEvent?.venueAddress ?? '');
  const [city, setCity] = useState(initialEvent?.city ?? '');
  const [expectedGuestCount, setExpectedGuestCount] = useState(
    initialEvent?.expectedGuestCount ? String(initialEvent.expectedGuestCount) : ''
  );

  // Step 3: Hosts (Generic, optional)
  const [hosts, setHosts] = useState<EventHostContact[]>(
    initialEvent?.hosts?.length ? initialEvent.hosts : []
  );
  const [newHostName, setNewHostName] = useState('');
  const [newHostRole, setNewHostRole] = useState('');
  const [newHostEmail, setNewHostEmail] = useState('');

  // Step 4: Starter Sub-Events (Create mode only)
  const [starterSubs, setStarterSubs] = useState<StarterSubEventDraft[]>([]);
  const [newSubTitle, setNewSubTitle] = useState('');
  const [newSubLocation, setNewSubLocation] = useState('');

  // Step 5: Gallery Config
  const [guestAccessMode, setGuestAccessMode] = useState<EventGuestAccessMode>(
    initialEvent?.galleryConfig.guestAccessMode ?? 'hybrid'
  );
  const [approvalMode, setApprovalMode] = useState<'auto' | 'manual'>(
    initialEvent?.galleryConfig.approvalMode ?? 'manual'
  );
  const [selfieRequired, setSelfieRequired] = useState(
    initialEvent?.galleryConfig.selfieRequired ?? false
  );
  const [watermarkEnabled, setWatermarkEnabled] = useState(
    initialEvent?.galleryConfig.watermarkEnabled ?? false
  );
  const [watermarkText, setWatermarkText] = useState(
    initialEvent?.galleryConfig.watermarkText ?? ''
  );

  // Step 6: Downloads & Retention
  const [compressedPhotoAllowed, setCompressedPhotoAllowed] = useState(
    initialEvent?.downloadConfig.compressedPhotoAllowed ?? true
  );
  const [originalPhotoAllowed, setOriginalPhotoAllowed] = useState(
    initialEvent?.downloadConfig.originalPhotoAllowed ?? false
  );
  const [videoAllowed, setVideoAllowed] = useState(
    initialEvent?.downloadConfig.videoAllowed ?? true
  );
  const [bulkZipAllowed, setBulkZipAllowed] = useState(
    initialEvent?.downloadConfig.bulkZipAllowed ?? true
  );
  const [maxZipItems, setMaxZipItems] = useState(
    String(initialEvent?.downloadConfig.maxZipItems ?? 100)
  );
  const [inheritStudioPolicy, setInheritStudioPolicy] = useState(
    initialEvent?.retentionConfig.inheritStudioPolicy ?? true
  );
  const [compressedPhotoDays, setCompressedPhotoDays] = useState(
    String(initialEvent?.retentionConfig.compressedPhotoDays ?? Math.min(15, maxRetentionDays))
  );
  const [originalPhotoDays, setOriginalPhotoDays] = useState(
    String(initialEvent?.retentionConfig.originalPhotoDays ?? Math.min(7, maxRetentionDays))
  );

  // Step 7: Branding & Initial Status
  const [primaryColor, setPrimaryColor] = useState(initialEvent?.brandingConfig.primaryColor ?? '');
  const [accentColor, setAccentColor] = useState(initialEvent?.brandingConfig.accentColor ?? '');
  const [welcomeMessage, setWelcomeMessage] = useState(
    initialEvent?.brandingConfig.welcomeMessage ?? ''
  );
  const [hostSignature, setHostSignature] = useState(
    initialEvent?.brandingConfig.hostSignature ?? ''
  );
  const [customFooterNote, setCustomFooterNote] = useState(
    initialEvent?.brandingConfig.customFooterNote ?? ''
  );

  const handleAddHost = () => {
    if (!newHostName.trim()) return;
    setHosts((prev) => [
      ...prev,
      {
        name: newHostName.trim(),
        roleLabel: newHostRole.trim() || undefined,
        email: newHostEmail.trim() || undefined,
      },
    ]);
    setNewHostName('');
    setNewHostRole('');
    setNewHostEmail('');
  };

  const handleAddStarterSub = () => {
    if (!newSubTitle.trim()) return;
    setStarterSubs((prev) => [
      ...prev,
      {
        title: newSubTitle.trim(),
        location: newSubLocation.trim(),
        startAt: '',
        endAt: '',
      },
    ]);
    setNewSubTitle('');
    setNewSubLocation('');
  };

  const validateCurrentStep = (): boolean => {
    setError(null);
    if (step === 0) {
      if (title.trim().length < 2) {
        setError('Event title must be at least 2 characters.');
        return false;
      }
      if (eventType === 'custom' && !customEventTypeLabel.trim()) {
        setError('Enter a custom event type label.');
        return false;
      }
    }
    if (step === 1) {
      if (!startAt || !endAt || new Date(endAt) < new Date(startAt)) {
        setError('Event end date/time must be after start date/time.');
        return false;
      }
    }
    return true;
  };

  const handleSubmit = async (initialStatus: 'draft' | 'scheduled' | 'live') => {
    setError(null);
    setSubmitting(true);
    try {
      const commonPayload = {
        title: title.trim(),
        eventType,
        customEventTypeLabel:
          eventType === 'custom' ? customEventTypeLabel.trim() : undefined,
        description: description.trim() || undefined,
        venueName: venueName.trim() || undefined,
        venueAddress: venueAddress.trim() || undefined,
        city: city.trim() || undefined,
        timezone: timezone.trim() || 'Asia/Kolkata',
        startAt: new Date(startAt),
        endAt: new Date(endAt),
        hosts,
        expectedGuestCount: expectedGuestCount ? Number(expectedGuestCount) : undefined,
        galleryConfig: {
          guestAccessMode,
          approvalMode,
          selfieRequired,
          watermarkEnabled,
          watermarkText: watermarkText.trim() || undefined,
        },
        downloadConfig: {
          compressedPhotoAllowed,
          originalPhotoAllowed,
          videoAllowed,
          bulkZipAllowed,
          maxZipItems: Number(maxZipItems) || 100,
        },
        retentionConfig: {
          inheritStudioPolicy,
          compressedPhotoDays: Math.min(Number(compressedPhotoDays) || 15, maxRetentionDays),
          originalPhotoDays: Math.min(Number(originalPhotoDays) || 7, maxRetentionDays),
        },
        brandingConfig: {
          primaryColor: primaryColor.trim() || undefined,
          accentColor: accentColor.trim() || undefined,
          welcomeMessage: welcomeMessage.trim() || undefined,
          hostSignature: hostSignature.trim() || undefined,
          customFooterNote: customFooterNote.trim() || undefined,
        },
      };

      if (mode === 'edit' && initialEvent) {
        const { event } = await apiClient.updateEvent(initialEvent.id, commonPayload);
        onSaved(event);
      } else {
        const { event } = await apiClient.createEvent({
          ...commonPayload,
          slug: slug.trim() || undefined,
          initialStatus,
        });
        for (let i = 0; i < starterSubs.length; i++) {
          const s = starterSubs[i]!;
          await apiClient.createSubEvent(event.id, {
            title: s.title,
            location: s.location || undefined,
            sortOrder: i + 1,
            status: 'scheduled',
            inheritParentSettings: true,
          });
        }
        onSaved(event);
      }
    } catch (err) {
      setError((err as Error).message || 'Failed to save event.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4">
      <div className="flex max-h-[90vh] w-full max-w-3xl flex-col rounded-2xl border border-slate-200 bg-white shadow-2xl dark:border-slate-800 dark:bg-slate-900">
        <div className="flex items-center justify-between border-b border-slate-200 px-6 py-4 dark:border-slate-800">
          <div>
            <h2 className="text-lg font-semibold">
              {mode === 'edit' ? 'Edit Event Configuration' : 'Create New Event'}
            </h2>
            <p className="text-xs text-slate-500">
              Step {step + 1} of {STEPS.length}: {STEPS[step]}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close wizard"
            className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Step Indicator Pills */}
        <div className="flex gap-1.5 overflow-x-auto border-b border-slate-100 px-6 py-2.5 dark:border-slate-800">
          {STEPS.map((label, idx) => (
            <button
              key={label}
              type="button"
              onClick={() => idx < step && setStep(idx)}
              className={`shrink-0 rounded-full px-2.5 py-1 text-xs font-medium ${
                idx === step
                  ? 'bg-slate-900 text-white dark:bg-amber-600'
                  : idx < step
                    ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-900/40 dark:text-emerald-300'
                    : 'bg-slate-100 text-slate-500 dark:bg-slate-800 dark:text-slate-400'
              }`}
            >
              {idx + 1}. {label}
            </button>
          ))}
        </div>

        <div className="flex-1 space-y-4 overflow-y-auto p-6">
          {error && (
            <div className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700 dark:bg-red-950/50 dark:text-red-300">
              {error}
            </div>
          )}

          {step === 0 && (
            <div className="space-y-4">
              <Input
                name="title"
                label="Event title *"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="e.g., Annual Tech Summit 2026 or Priya & Arjun Wedding"
              />
              {mode === 'create' && (
                <Input
                  name="slug"
                  label="Custom URL slug (optional)"
                  value={slug}
                  onChange={(e) => setSlug(e.target.value)}
                  placeholder="auto-generated-from-title"
                />
              )}
              <div className="space-y-1.5">
                <label className="block text-sm font-medium text-slate-700 dark:text-slate-200">
                  Event category *
                </label>
                <select
                  name="eventType"
                  value={eventType}
                  onChange={(e) => setEventType(e.target.value as BuiltInEventType)}
                  className="flex h-10 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm dark:border-slate-700 dark:bg-slate-950"
                >
                  {BUILT_IN_EVENT_TYPES.map((t) => (
                    <option key={t.key} value={t.key}>
                      {t.label}
                    </option>
                  ))}
                </select>
              </div>
              {eventType === 'custom' && (
                <Input
                  name="customEventTypeLabel"
                  label="Custom event category label *"
                  value={customEventTypeLabel}
                  onChange={(e) => setCustomEventTypeLabel(e.target.value)}
                  placeholder="e.g., Robotics Hackathon, Award Gala"
                />
              )}
              <div className="space-y-1.5">
                <label className="block text-sm font-medium text-slate-700 dark:text-slate-200">
                  Description (optional)
                </label>
                <textarea
                  name="description"
                  rows={3}
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 bg-white p-3 text-sm dark:border-slate-700 dark:bg-slate-950"
                  placeholder="Event brief for studio photographers and guests..."
                />
              </div>
            </div>
          )}

          {step === 1 && (
            <div className="grid gap-4 sm:grid-cols-2">
              <Input
                name="startAt"
                type="datetime-local"
                label="Start date & time *"
                value={startAt}
                onChange={(e) => setStartAt(e.target.value)}
              />
              <Input
                name="endAt"
                type="datetime-local"
                label="End date & time *"
                value={endAt}
                onChange={(e) => setEndAt(e.target.value)}
              />
              <Input
                name="timezone"
                label="Timezone"
                value={timezone}
                onChange={(e) => setTimezone(e.target.value)}
              />
              <Input
                name="expectedGuestCount"
                type="number"
                label="Expected guests (optional)"
                value={expectedGuestCount}
                onChange={(e) => setExpectedGuestCount(e.target.value)}
              />
              <Input
                name="venueName"
                label="Venue name"
                value={venueName}
                onChange={(e) => setVenueName(e.target.value)}
                placeholder="e.g., HICC Novotel / Main Auditorium"
              />
              <Input
                name="city"
                label="City"
                value={city}
                onChange={(e) => setCity(e.target.value)}
                placeholder="e.g., Hyderabad"
              />
              <div className="sm:col-span-2">
                <Input
                  name="venueAddress"
                  label="Full venue address"
                  value={venueAddress}
                  onChange={(e) => setVenueAddress(e.target.value)}
                />
              </div>
            </div>
          )}

          {step === 2 && (
            <div className="space-y-4">
              <p className="text-xs text-slate-500">
                Add optional hosts, organizers, coordinators, or honorees for any event type.
              </p>
              <div className="grid gap-2 sm:grid-cols-4">
                <Input
                  name="hostName"
                  placeholder="Host / organizer name"
                  value={newHostName}
                  onChange={(e) => setNewHostName(e.target.value)}
                />
                <Input
                  name="hostRole"
                  placeholder="Role (Host, Dean, Lead...)"
                  value={newHostRole}
                  onChange={(e) => setNewHostRole(e.target.value)}
                />
                <Input
                  name="hostEmail"
                  placeholder="Email (optional)"
                  value={newHostEmail}
                  onChange={(e) => setNewHostEmail(e.target.value)}
                />
                <Button type="button" variant="secondary" onClick={handleAddHost}>
                  <Plus className="h-4 w-4" /> Add Host
                </Button>
              </div>
              {hosts.length === 0 ? (
                <p className="rounded-lg border border-dashed border-slate-200 p-4 text-center text-xs text-slate-500 dark:border-slate-700">
                  No host contacts added yet (completely optional).
                </p>
              ) : (
                <ul className="space-y-2">
                  {hosts.map((h, idx) => (
                    <li
                      key={`${h.name}-${idx}`}
                      className="flex items-center justify-between rounded-lg border border-slate-200 px-3 py-2 text-sm dark:border-slate-700"
                    >
                      <div>
                        <span className="font-medium">{h.name}</span>
                        {h.roleLabel && (
                          <span className="ml-2 text-xs text-slate-500">({h.roleLabel})</span>
                        )}
                        {h.email && (
                          <span className="ml-2 text-xs text-slate-400">{h.email}</span>
                        )}
                      </div>
                      <button
                        type="button"
                        onClick={() => setHosts((prev) => prev.filter((_, i) => i !== idx))}
                        className="text-red-500 hover:text-red-700"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          )}

          {step === 3 && (
            <div className="space-y-4">
              {mode === 'edit' ? (
                <p className="rounded-lg bg-slate-50 p-4 text-sm text-slate-600 dark:bg-slate-800 dark:text-slate-300">
                  Manage and reorder sub-events directly from the Sub-Events tab on the Event Details page.
                </p>
              ) : (
                <>
                  <p className="text-xs text-slate-500">
                    Optionally add initial functions or sessions (e.g., Keynote, Workshop, Haldi, Finals).
                  </p>
                  <div className="grid gap-2 sm:grid-cols-3">
                    <Input
                      name="starterSubTitle"
                      placeholder="Sub-event / function title"
                      value={newSubTitle}
                      onChange={(e) => setNewSubTitle(e.target.value)}
                    />
                    <Input
                      name="starterSubLocation"
                      placeholder="Stage / hall / room (optional)"
                      value={newSubLocation}
                      onChange={(e) => setNewSubLocation(e.target.value)}
                    />
                    <Button type="button" variant="secondary" onClick={handleAddStarterSub}>
                      <Plus className="h-4 w-4" /> Add Function
                    </Button>
                  </div>
                  {starterSubs.length > 0 && (
                    <ul className="space-y-2">
                      {starterSubs.map((s, idx) => (
                        <li
                          key={`${s.title}-${idx}`}
                          className="flex items-center justify-between rounded-lg border border-slate-200 px-3 py-2 text-sm dark:border-slate-700"
                        >
                          <span>
                            {idx + 1}. {s.title}
                            {s.location ? ` — ${s.location}` : ''}
                          </span>
                          <button
                            type="button"
                            onClick={() =>
                              setStarterSubs((prev) => prev.filter((_, i) => i !== idx))
                            }
                            className="text-red-500"
                          >
                            <Trash2 className="h-4 w-4" />
                          </button>
                        </li>
                      ))}
                    </ul>
                  )}
                </>
              )}
            </div>
          )}

          {step === 4 && (
            <div className="space-y-4">
              <div className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900 dark:border-amber-900/50 dark:bg-amber-950/30 dark:text-amber-200">
                Phase 4 stores gallery access configuration. Live selfie recognition, OTP verification, and guest media delivery activate in Phases 7-8.
              </div>
              <div className="grid gap-4 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <label className="block text-sm font-medium">Guest Access Mode</label>
                  <select
                    value={guestAccessMode}
                    onChange={(e) => setGuestAccessMode(e.target.value as EventGuestAccessMode)}
                    className="flex h-10 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm dark:border-slate-700 dark:bg-slate-950"
                  >
                    <option value="hybrid">Hybrid (Selfie + Public Highlights)</option>
                    <option value="selfie_only">Selfie Match Only</option>
                    <option value="non_biometric">Non-Biometric Browsing</option>
                    <option value="host_only">Host Private Access Only</option>
                  </select>
                </div>
                <div className="space-y-1.5">
                  <label className="block text-sm font-medium">Media Approval Workflow</label>
                  <select
                    value={approvalMode}
                    onChange={(e) => setApprovalMode(e.target.value as 'auto' | 'manual')}
                    className="flex h-10 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm dark:border-slate-700 dark:bg-slate-950"
                  >
                    <option value="manual">Manual studio approval</option>
                    <option value="auto">Automatic publish after QC</option>
                  </select>
                </div>
              </div>
              <label className="flex items-center gap-2 text-sm">
                <input
                  type="checkbox"
                  checked={selfieRequired}
                  onChange={(e) => setSelfieRequired(e.target.checked)}
                />
                Require guest selfie before showing personalized photos
              </label>
              <label className="flex items-center gap-2 text-sm">
                <input
                  type="checkbox"
                  checked={watermarkEnabled}
                  onChange={(e) => setWatermarkEnabled(e.target.checked)}
                />
                Enable studio watermark on guest previews
              </label>
              {watermarkEnabled && (
                <Input
                  name="watermarkText"
                  label="Watermark text"
                  value={watermarkText}
                  onChange={(e) => setWatermarkText(e.target.value)}
                />
              )}
            </div>
          )}

          {step === 5 && (
            <div className="space-y-4">
              <div className="grid gap-3 sm:grid-cols-2">
                <label className="flex items-center gap-2 text-sm">
                  <input
                    type="checkbox"
                    checked={compressedPhotoAllowed}
                    onChange={(e) => setCompressedPhotoAllowed(e.target.checked)}
                  />
                  Allow compressed web photos
                </label>
                <label className="flex items-center gap-2 text-sm">
                  <input
                    type="checkbox"
                    checked={originalPhotoAllowed}
                    onChange={(e) => setOriginalPhotoAllowed(e.target.checked)}
                  />
                  Allow full-resolution photos
                </label>
                <label className="flex items-center gap-2 text-sm">
                  <input
                    type="checkbox"
                    checked={videoAllowed}
                    onChange={(e) => setVideoAllowed(e.target.checked)}
                  />
                  Allow event video downloads
                </label>
                <label className="flex items-center gap-2 text-sm">
                  <input
                    type="checkbox"
                    checked={bulkZipAllowed}
                    onChange={(e) => setBulkZipAllowed(e.target.checked)}
                  />
                  Allow bulk ZIP downloads
                </label>
              </div>
              <Input
                name="maxZipItems"
                type="number"
                label="Max items per ZIP export"
                value={maxZipItems}
                onChange={(e) => setMaxZipItems(e.target.value)}
              />
              <hr className="border-slate-200 dark:border-slate-800" />
              <label className="flex items-center gap-2 text-sm font-medium">
                <input
                  type="checkbox"
                  checked={inheritStudioPolicy}
                  onChange={(e) => setInheritStudioPolicy(e.target.checked)}
                />
                Inherit studio retention policy (Platform cap: {maxRetentionDays} days)
              </label>
              {!inheritStudioPolicy && (
                <div className="grid gap-3 sm:grid-cols-2">
                  <Input
                    name="compressedPhotoDays"
                    type="number"
                    min={1}
                    max={maxRetentionDays}
                    label={`Compressed photos retention (max ${maxRetentionDays}d)`}
                    value={compressedPhotoDays}
                    onChange={(e) => setCompressedPhotoDays(e.target.value)}
                  />
                  <Input
                    name="originalPhotoDays"
                    type="number"
                    min={1}
                    max={maxRetentionDays}
                    label={`Original photos retention (max ${maxRetentionDays}d)`}
                    value={originalPhotoDays}
                    onChange={(e) => setOriginalPhotoDays(e.target.value)}
                  />
                </div>
              )}
            </div>
          )}

          {step === 6 && (
            <div className="space-y-4">
              <div className="grid gap-4 sm:grid-cols-2">
                <Input
                  name="primaryColor"
                  label="Event accent color hex (optional)"
                  placeholder="#0F172A"
                  value={primaryColor}
                  onChange={(e) => setPrimaryColor(e.target.value)}
                />
                <Input
                  name="accentColor"
                  label="Secondary color hex (optional)"
                  placeholder="#D97706"
                  value={accentColor}
                  onChange={(e) => setAccentColor(e.target.value)}
                />
              </div>
              <Input
                name="welcomeMessage"
                label="Guest landing welcome message"
                value={welcomeMessage}
                onChange={(e) => setWelcomeMessage(e.target.value)}
                placeholder="Welcome to our event gallery!"
              />
              <div className="grid gap-4 sm:grid-cols-2">
                <Input
                  name="hostSignature"
                  label="Host signature"
                  value={hostSignature}
                  onChange={(e) => setHostSignature(e.target.value)}
                />
                <Input
                  name="customFooterNote"
                  label="Custom footer note"
                  value={customFooterNote}
                  onChange={(e) => setCustomFooterNote(e.target.value)}
                />
              </div>
              <div className="rounded-xl border border-slate-200 bg-slate-50 p-4 text-xs dark:border-slate-700 dark:bg-slate-800/50">
                <div className="font-semibold">Summary Review</div>
                <div className="mt-1 text-slate-600 dark:text-slate-300">
                  {title || 'Untitled Event'} ·{' '}
                  {eventType === 'custom' ? customEventTypeLabel : eventType} ·{' '}
                  {venueName || city || 'Venue TBD'} · Hosts: {hosts.length} · Starter Functions:{' '}
                  {starterSubs.length}
                </div>
              </div>
            </div>
          )}
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-200 px-6 py-4 dark:border-slate-800">
          <Button
            type="button"
            variant="outline"
            disabled={step === 0 || submitting}
            onClick={() => setStep((s) => Math.max(0, s - 1))}
          >
            Back
          </Button>
          <div className="flex flex-wrap gap-2">
            {mode === 'create' && step === STEPS.length - 1 ? (
              <>
                <Button
                  type="button"
                  variant="secondary"
                  disabled={submitting}
                  onClick={() => void handleSubmit('draft')}
                >
                  Save as Draft
                </Button>
                <Button
                  type="button"
                  disabled={submitting}
                  onClick={() => void handleSubmit('scheduled')}
                >
                  {submitting ? 'Creating...' : 'Create Scheduled Event'}
                </Button>
              </>
            ) : mode === 'edit' && step === STEPS.length - 1 ? (
              <Button
                type="button"
                disabled={submitting}
                onClick={() => void handleSubmit('draft')}
              >
                {submitting ? 'Saving...' : 'Save Changes'}
              </Button>
            ) : (
              <Button
                type="button"
                onClick={() => validateCurrentStep() && setStep((s) => Math.min(STEPS.length - 1, s + 1))}
              >
                Next
              </Button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
