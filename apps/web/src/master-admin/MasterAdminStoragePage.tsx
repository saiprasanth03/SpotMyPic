import React, { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { HardDrive, Server } from 'lucide-react';
import { Badge, Card } from '@spotmypic/ui';
import { apiClient } from '../services/api';
import { formatBytes } from '../studio/eventHelpers';

export function MasterAdminStoragePage() {
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);

  const summaryQuery = useQuery({
    queryKey: ['admin-storage-summary'],
    queryFn: () => apiClient.adminGetStorageSummary(),
  });

  const listQuery = useQuery({
    queryKey: ['admin-storage-list', { search, page }],
    queryFn: () =>
      apiClient.adminListStorage({
        page,
        limit: 20,
        search: search || undefined,
      }),
  });

  const summary = summaryQuery.data;
  const items = listQuery.data?.items ?? [];

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight">Platform Storage & Processing Monitor</h1>
        <p className="text-sm text-slate-500 dark:text-slate-400">
          Aggregate storage quotas, active processing queue health, and provider status across all studios (private media browsing disabled).
        </p>
      </div>

      {summary && (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-5">
          <Card className="p-4">
            <div className="text-xs text-slate-500">Platform Used Storage</div>
            <div className="mt-1 flex items-center gap-2 text-xl font-bold">
              <HardDrive className="h-4 w-4 text-amber-500" />
              {formatBytes(summary.totalUsedBytes)}
            </div>
            <div className="text-[11px] text-slate-400">
              Reserved: {formatBytes(summary.totalReservedBytes)}
            </div>
          </Card>
          <Card className="p-4">
            <div className="text-xs text-slate-500">Total Media Records</div>
            <div className="mt-1 text-xl font-bold">{summary.totalMediaCount}</div>
          </Card>
          <Card className="p-4">
            <div className="text-xs text-slate-500">Processing Queue / Failed</div>
            <div className="mt-1 text-xl font-bold">
              {summary.queuedProcessingJobs}{' '}
              <span className="text-xs font-normal text-red-500">
                ({summary.failedProcessingJobs} failed)
              </span>
            </div>
          </Card>
          <Card className="p-4">
            <div className="text-xs text-slate-500">Storage & Queue Adapters</div>
            <div className="mt-1 flex flex-wrap gap-1.5">
              <Badge tone="success">{summary.storageProvider.toUpperCase()}</Badge>
              <Badge tone={summary.s3Configured ? 'info' : 'neutral'}>
                {summary.s3Configured ? 'S3 Configured' : 'AWS Inactive (₹0)'}
              </Badge>
            </div>
          </Card>
          <Card className="p-4">
            <div className="text-xs text-slate-500">Actual Cloud Spend</div>
            <div className="mt-1 flex items-center gap-2 text-xl font-bold text-emerald-600">
              <Server className="h-4 w-4" /> ₹{summary.cloudExpenditureInr}
            </div>
          </Card>
        </div>
      )}

      <Card className="p-4">
        <input
          type="search"
          value={search}
          onChange={(e) => {
            setSearch(e.target.value);
            setPage(1);
          }}
          placeholder="Search studio name or slug..."
          className="h-10 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm dark:border-slate-700 dark:bg-slate-950"
        />
      </Card>

      <Card className="overflow-x-auto">
        {listQuery.isLoading ? (
          <div className="p-8 text-center text-sm text-slate-500">Loading studio storage...</div>
        ) : (
          <table className="w-full text-left text-sm">
            <thead className="border-b border-slate-200 bg-slate-50 text-xs uppercase text-slate-500 dark:border-slate-800 dark:bg-slate-900">
              <tr>
                <th className="px-4 py-3">Studio</th>
                <th className="px-4 py-3">Used / Max Quota</th>
                <th className="px-4 py-3">Reserved</th>
                <th className="px-4 py-3">Available</th>
                <th className="px-4 py-3">Media Count</th>
                <th className="px-4 py-3">Jobs (Q / Fail)</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
              {items.map((s) => (
                <tr key={s.studioId}>
                  <td className="px-4 py-3">
                    <div className="font-medium">{s.studioName}</div>
                    <div className="text-xs text-slate-500">{s.studioSlug}</div>
                  </td>
                  <td className="px-4 py-3 text-xs">
                    {formatBytes(s.usedStorageBytes)} / {formatBytes(s.maxStorageBytes)}
                  </td>
                  <td className="px-4 py-3 text-xs">{formatBytes(s.reservedStorageBytes)}</td>
                  <td className="px-4 py-3 text-xs text-emerald-600">
                    {formatBytes(s.availableStorageBytes)}
                  </td>
                  <td className="px-4 py-3 text-xs">{s.mediaCount}</td>
                  <td className="px-4 py-3 text-xs">
                    {s.queuedJobs} / {s.failedJobs}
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
