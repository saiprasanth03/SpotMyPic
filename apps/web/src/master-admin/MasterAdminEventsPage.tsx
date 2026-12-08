import React, { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { Calendar, QrCode } from 'lucide-react';
import { BUILT_IN_EVENT_TYPES } from '@spotmypic/configuration';
import type { BuiltInEventType, EventStatus } from '@spotmypic/shared-types';
import { Badge, Card } from '@spotmypic/ui';
import { apiClient } from '../services/api';
import { EVENT_STATUS_TONES, formatEventCategory } from '../studio/eventHelpers';

export function MasterAdminEventsPage() {
  const { t } = useTranslation();
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [typeFilter, setTypeFilter] = useState('');
  const [page, setPage] = useState(1);

  const summaryQuery = useQuery({
    queryKey: ['admin-events-summary'],
    queryFn: () => apiClient.adminGetEventsSummary(),
  });

  const listQuery = useQuery({
    queryKey: ['admin-events-list', { search, statusFilter, typeFilter, page }],
    queryFn: () =>
      apiClient.adminListEvents({
        page,
        limit: 20,
        search: search || undefined,
        status: (statusFilter || undefined) as EventStatus | undefined,
        eventType: (typeFilter || undefined) as BuiltInEventType | undefined,
      }),
  });

  const summary = summaryQuery.data;
  const items = listQuery.data?.items ?? [];

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight">{t('events.adminTitle')}</h1>
        <p className="text-sm text-slate-500 dark:text-slate-400">{t('events.adminSubtitle')}</p>
      </div>

      {summary && (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-5">
          <Card className="p-4">
            <div className="text-xs text-slate-500">Total Platform Events</div>
            <div className="mt-1 text-2xl font-bold">{summary.totalEvents}</div>
          </Card>
          <Card className="p-4">
            <div className="text-xs text-slate-500">Live Events</div>
            <div className="mt-1 text-2xl font-bold text-emerald-600">
              {summary.byStatus.live ?? 0}
            </div>
          </Card>
          <Card className="p-4">
            <div className="text-xs text-slate-500">Scheduled / Draft</div>
            <div className="mt-1 text-2xl font-bold">
              {(summary.byStatus.scheduled ?? 0) + (summary.byStatus.draft ?? 0)}
            </div>
          </Card>
          <Card className="p-4">
            <div className="text-xs text-slate-500">Active Sub-Events</div>
            <div className="mt-1 text-2xl font-bold">{summary.totalSubEvents}</div>
          </Card>
          <Card className="p-4">
            <div className="text-xs text-slate-500">Active QR Access Links</div>
            <div className="mt-1 flex items-center gap-2 text-2xl font-bold">
              <QrCode className="h-5 w-5 text-amber-500" />
              {summary.totalActiveQrLinks}
            </div>
          </Card>
        </div>
      )}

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
        </div>
      </Card>

      <Card className="overflow-x-auto">
        {listQuery.isLoading ? (
          <div className="p-8 text-center text-sm text-slate-500">{t('app.loading')}</div>
        ) : items.length === 0 ? (
          <div className="p-10 text-center text-sm text-slate-500">
            <Calendar className="mx-auto mb-2 h-8 w-8 text-slate-400" />
            No studio events match current filters.
          </div>
        ) : (
          <table className="w-full text-left text-sm">
            <thead className="border-b border-slate-200 bg-slate-50 text-xs uppercase text-slate-500 dark:border-slate-800 dark:bg-slate-900/60">
              <tr>
                <th className="px-4 py-3">Studio</th>
                <th className="px-4 py-3">Event</th>
                <th className="px-4 py-3">Category</th>
                <th className="px-4 py-3">Status</th>
                <th className="px-4 py-3">Schedule</th>
                <th className="px-4 py-3">Studio Quota</th>
                <th className="px-4 py-3">Counts</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
              {items.map((item) => (
                <tr key={item.id}>
                  <td className="px-4 py-3">
                    <div className="font-medium">{item.studioName}</div>
                    <div className="text-xs text-slate-500">{item.studioSlug}</div>
                  </td>
                  <td className="px-4 py-3">
                    <div className="font-medium">{item.title}</div>
                    <div className="text-xs text-slate-500">{item.city || '—'}</div>
                  </td>
                  <td className="px-4 py-3 text-xs">
                    {formatEventCategory(item.eventType, item.customEventTypeLabel)}
                  </td>
                  <td className="px-4 py-3">
                    <Badge tone={EVENT_STATUS_TONES[item.status]}>{item.status.toUpperCase()}</Badge>
                  </td>
                  <td className="px-4 py-3 text-xs">
                    {new Date(item.startAt).toLocaleDateString()}
                  </td>
                  <td className="px-4 py-3 text-xs">
                    {item.studioUsedEvents} / {item.studioMaxEvents}
                  </td>
                  <td className="px-4 py-3 text-xs text-slate-500">
                    {item.subEventCount} sub · {item.assignedTeamCount} team · {item.activeQrCount} QR
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Card>
    </div>
  );
}
