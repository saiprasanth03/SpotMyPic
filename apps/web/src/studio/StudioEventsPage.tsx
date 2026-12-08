import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { Calendar, LayoutGrid, List, MapPin, Plus, QrCode, Users } from 'lucide-react';
import { BUILT_IN_EVENT_TYPES } from '@spotmypic/configuration';
import { STUDIO_PERMISSIONS } from '@spotmypic/permissions';
import type { BuiltInEventType, EventStatus } from '@spotmypic/shared-types';
import { Badge, Button, Card } from '@spotmypic/ui';
import { useAuth } from '../hooks/useAuth';
import { apiClient } from '../services/api';
import { EventCreationWizard } from './EventCreationWizard';
import { EVENT_STATUS_TONES, formatEventCategory } from './eventHelpers';

export function StudioEventsPage() {
  const { t } = useTranslation();
  const { actor } = useAuth();
  const queryClient = useQueryClient();

  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<string>('');
  const [typeFilter, setTypeFilter] = useState<string>('');
  const [viewMode, setViewMode] = useState<'cards' | 'table'>('cards');
  const [page, setPage] = useState(1);
  const [showWizard, setShowWizard] = useState(false);

  const perms = new Set(actor?.permissions ?? []);
  const canCreate = perms.has(STUDIO_PERMISSIONS.EVENTS_CREATE);

  const profileQuery = useQuery({
    queryKey: ['studio-profile'],
    queryFn: () => apiClient.getStudioProfile(),
  });

  const eventsQuery = useQuery({
    queryKey: ['studio-events', { search, statusFilter, typeFilter, page }],
    queryFn: () =>
      apiClient.listEvents({
        page,
        limit: 12,
        search: search || undefined,
        status: (statusFilter || undefined) as EventStatus | undefined,
        eventType: (typeFilter || undefined) as BuiltInEventType | undefined,
      }),
  });

  const usage = eventsQuery.data?.usage;
  const events = eventsQuery.data?.events ?? [];
  const total = eventsQuery.data?.total ?? 0;
  const maxRetentionDays = profileQuery.data?.quotas?.maxRetentionDays ?? 30;
  const quotaExceeded = usage ? usage.remainingEventSlots <= 0 : false;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">{t('events.title')}</h1>
          <p className="text-sm text-slate-500 dark:text-slate-400">{t('events.subtitle')}</p>
        </div>
        {canCreate && (
          <Button
            type="button"
            disabled={quotaExceeded}
            onClick={() => setShowWizard(true)}
          >
            <Plus className="h-4 w-4" />
            {t('events.createEvent')}
          </Button>
        )}
      </div>

      {actor?.requiresEventAssignment && (
        <div className="rounded-xl border border-sky-200 bg-sky-50 px-4 py-3 text-sm text-sky-900 dark:border-sky-900/50 dark:bg-sky-950/30 dark:text-sky-200">
          {t('events.assignedOnlyNotice')}
        </div>
      )}

      {usage && (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <Card className="p-4">
            <div className="text-xs font-medium text-slate-500">Event Quota</div>
            <div className="mt-1 text-xl font-bold">
              {usage.activeNonArchivedEvents} / {usage.maxEvents}
            </div>
            <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-slate-200 dark:bg-slate-800">
              <div
                className={`h-full ${quotaExceeded ? 'bg-red-500' : 'bg-amber-500'}`}
                style={{
                  width: `${Math.min(100, Math.round((usage.activeNonArchivedEvents / Math.max(1, usage.maxEvents)) * 100))}%`,
                }}
              />
            </div>
          </Card>
          <Card className="p-4">
            <div className="text-xs font-medium text-slate-500">Remaining Slots</div>
            <div className="mt-1 text-xl font-bold">{usage.remainingEventSlots}</div>
          </Card>
          <Card className="p-4">
            <div className="text-xs font-medium text-slate-500">Total Studio Events</div>
            <div className="mt-1 text-xl font-bold">{usage.totalEvents}</div>
          </Card>
          <Card className="p-4">
            <div className="text-xs font-medium text-slate-500">Archived / Cancelled</div>
            <div className="mt-1 text-xl font-bold">
              {usage.archivedEvents + usage.cancelledEvents}
            </div>
          </Card>
        </div>
      )}

      {quotaExceeded && canCreate && (
        <div className="rounded-xl border border-amber-300 bg-amber-50 px-4 py-3 text-sm text-amber-900 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-200">
          {t('events.quotaExceeded')}
        </div>
      )}

      {/* Search, Filters & View Toggle */}
      <Card className="p-4">
        <div className="flex flex-wrap items-center gap-3">
          <input
            type="search"
            value={search}
            onChange={(e) => {
              setSearch(e.target.value);
              setPage(1);
            }}
            placeholder={t('events.searchPlaceholder')}
            className="h-10 min-w-[220px] flex-1 rounded-lg border border-slate-300 bg-white px-3 text-sm dark:border-slate-700 dark:bg-slate-950"
          />
          <select
            value={statusFilter}
            onChange={(e) => {
              setStatusFilter(e.target.value);
              setPage(1);
            }}
            className="h-10 rounded-lg border border-slate-300 bg-white px-3 text-sm dark:border-slate-700 dark:bg-slate-950"
          >
            <option value="">{t('events.allStatuses')}</option>
            {['draft', 'scheduled', 'live', 'paused', 'completed', 'expired', 'archived', 'cancelled'].map(
              (s) => (
                <option key={s} value={s}>
                  {s.toUpperCase()}
                </option>
              )
            )}
          </select>
          <select
            value={typeFilter}
            onChange={(e) => {
              setTypeFilter(e.target.value);
              setPage(1);
            }}
            className="h-10 rounded-lg border border-slate-300 bg-white px-3 text-sm dark:border-slate-700 dark:bg-slate-950"
          >
            <option value="">{t('events.allTypes')}</option>
            {BUILT_IN_EVENT_TYPES.map((et) => (
              <option key={et.key} value={et.key}>
                {et.label}
              </option>
            ))}
          </select>
          <div className="flex rounded-lg border border-slate-200 p-0.5 dark:border-slate-700">
            <button
              type="button"
              onClick={() => setViewMode('cards')}
              className={`inline-flex items-center gap-1 rounded-md px-2.5 py-1.5 text-xs font-medium ${
                viewMode === 'cards' ? 'bg-slate-900 text-white dark:bg-amber-600' : 'text-slate-600'
              }`}
            >
              <LayoutGrid className="h-3.5 w-3.5" /> {t('events.viewCards')}
            </button>
            <button
              type="button"
              onClick={() => setViewMode('table')}
              className={`inline-flex items-center gap-1 rounded-md px-2.5 py-1.5 text-xs font-medium ${
                viewMode === 'table' ? 'bg-slate-900 text-white dark:bg-amber-600' : 'text-slate-600'
              }`}
            >
              <List className="h-3.5 w-3.5" /> {t('events.viewTable')}
            </button>
          </div>
        </div>
      </Card>

      {eventsQuery.isLoading ? (
        <div className="py-12 text-center text-sm text-slate-500">{t('app.loading')}</div>
      ) : events.length === 0 ? (
        <Card className="p-10 text-center">
          <Calendar className="mx-auto h-10 w-10 text-slate-400" />
          <h3 className="mt-3 text-base font-semibold">{t('events.emptyTitle')}</h3>
          <p className="mt-1 text-sm text-slate-500">{t('events.emptySubtitle')}</p>
        </Card>
      ) : viewMode === 'cards' ? (
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          {events.map((ev) => (
            <Card key={ev.id} className="flex flex-col justify-between p-5">
              <div className="space-y-3">
                <div className="flex items-start justify-between gap-2">
                  <Badge tone={EVENT_STATUS_TONES[ev.status]}>{ev.status.toUpperCase()}</Badge>
                  <Badge tone="neutral">
                    {formatEventCategory(ev.eventType, ev.customEventTypeLabel)}
                  </Badge>
                </div>
                <div>
                  <h3 className="text-lg font-semibold leading-snug">{ev.title}</h3>
                  <p className="mt-1 flex items-center gap-1.5 text-xs text-slate-500">
                    <Calendar className="h-3.5 w-3.5" />
                    {new Date(ev.startAt).toLocaleDateString()} –{' '}
                    {new Date(ev.endAt).toLocaleDateString()}
                  </p>
                  {(ev.venueName || ev.city) && (
                    <p className="mt-0.5 flex items-center gap-1.5 text-xs text-slate-500">
                      <MapPin className="h-3.5 w-3.5" />
                      {[ev.venueName, ev.city].filter(Boolean).join(', ')}
                    </p>
                  )}
                </div>
                <div className="flex flex-wrap gap-3 text-xs text-slate-600 dark:text-slate-300">
                  <span>{ev.subEventCount} sub-events</span>
                  <span className="inline-flex items-center gap-1">
                    <Users className="h-3.5 w-3.5" /> {ev.assignedTeamCount} assigned
                  </span>
                  <span className="inline-flex items-center gap-1">
                    <QrCode className="h-3.5 w-3.5" /> {ev.activeQrCount} QRs
                  </span>
                </div>
              </div>
              <div className="mt-4 pt-3 border-t border-slate-100 dark:border-slate-800">
                <Link
                  to={`/studio/events/${ev.id}`}
                  className="inline-flex w-full items-center justify-center rounded-lg bg-slate-900 px-3 py-2 text-xs font-medium text-white hover:bg-slate-800 dark:bg-amber-600 dark:hover:bg-amber-500"
                >
                  {t('events.openDetails')}
                </Link>
              </div>
            </Card>
          ))}
        </div>
      ) : (
        <Card className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="border-b border-slate-200 bg-slate-50 text-xs uppercase text-slate-500 dark:border-slate-800 dark:bg-slate-900/60">
              <tr>
                <th className="px-4 py-3">Event</th>
                <th className="px-4 py-3">Category</th>
                <th className="px-4 py-3">Status</th>
                <th className="px-4 py-3">Dates</th>
                <th className="px-4 py-3">Stats</th>
                <th className="px-4 py-3 text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
              {events.map((ev) => (
                <tr key={ev.id}>
                  <td className="px-4 py-3">
                    <div className="font-medium">{ev.title}</div>
                    <div className="text-xs text-slate-500">{[ev.venueName, ev.city].filter(Boolean).join(', ')}</div>
                  </td>
                  <td className="px-4 py-3 text-xs">
                    {formatEventCategory(ev.eventType, ev.customEventTypeLabel)}
                  </td>
                  <td className="px-4 py-3">
                    <Badge tone={EVENT_STATUS_TONES[ev.status]}>{ev.status.toUpperCase()}</Badge>
                  </td>
                  <td className="px-4 py-3 text-xs">
                    {new Date(ev.startAt).toLocaleDateString()}
                  </td>
                  <td className="px-4 py-3 text-xs text-slate-500">
                    {ev.subEventCount} sub · {ev.assignedTeamCount} team · {ev.activeQrCount} QR
                  </td>
                  <td className="px-4 py-3 text-right">
                    <Link
                      to={`/studio/events/${ev.id}`}
                      className="text-xs font-medium text-amber-600 hover:underline"
                    >
                      {t('events.openDetails')}
                    </Link>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </Card>
      )}

      {total > 12 && (
        <div className="flex items-center justify-between text-xs text-slate-500">
          <span>
            Showing page {page} ({total} total)
          </span>
          <div className="flex gap-2">
            <Button
              type="button"
              size="sm"
              variant="outline"
              disabled={page <= 1}
              onClick={() => setPage((p) => p - 1)}
            >
              {t('app.previous')}
            </Button>
            <Button
              type="button"
              size="sm"
              variant="outline"
              disabled={page * 12 >= total}
              onClick={() => setPage((p) => p + 1)}
            >
              {t('app.next')}
            </Button>
          </div>
        </div>
      )}

      {showWizard && (
        <EventCreationWizard
          mode="create"
          maxRetentionDays={maxRetentionDays}
          onClose={() => setShowWizard(false)}
          onSaved={() => {
            setShowWizard(false);
            void queryClient.invalidateQueries({ queryKey: ['studio-events'] });
          }}
        />
      )}
    </div>
  );
}
