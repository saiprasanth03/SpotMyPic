import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Ban,
  CheckCircle2,
  Download,
  Laptop,
  Pencil,
  RefreshCw,
  Search,
  ShieldAlert,
  Wifi,
  WifiOff,
  X,
} from 'lucide-react';
import { STUDIO_PERMISSIONS } from '@spotmypic/permissions';
import type { StudioDeviceSummary } from '@spotmypic/shared-types';
import { Badge, Button, Card } from '@spotmypic/ui';
import { useAuth } from '../hooks/useAuth';
import { apiClient } from '../services/api';
import { formatBytes } from './eventHelpers';

export function StudioDevicesPage() {
  const { actor } = useAuth();
  const queryClient = useQueryClient();
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('all');
  const [selectedDeviceId, setSelectedDeviceId] = useState<string | null>(null);
  const [renameId, setRenameId] = useState<string | null>(null);
  const [renameValue, setRenameValue] = useState('');
  const [revokeReason, setRevokeReason] = useState('Revoked via Studio Dashboard');
  const [actionError, setActionError] = useState<string | null>(null);

  const canRegister = actor?.permissions.includes(STUDIO_PERMISSIONS.DEVICES_REGISTER) ?? false;
  const canRevoke = actor?.permissions.includes(STUDIO_PERMISSIONS.DEVICES_REVOKE) ?? false;

  const devicesQuery = useQuery({
    queryKey: ['studio-devices', search, statusFilter],
    queryFn: () =>
      apiClient.listStudioDevices({
        search: search || undefined,
        status: statusFilter === 'all' ? undefined : (statusFilter as StudioDeviceSummary['status']),
      }),
    refetchInterval: 15_000,
  });

  const detailQuery = useQuery({
    queryKey: ['studio-device-detail', selectedDeviceId],
    queryFn: () => apiClient.getStudioDevice(selectedDeviceId!),
    enabled: Boolean(selectedDeviceId),
  });

  const renameMutation = useMutation({
    mutationFn: ({ deviceId, deviceName }: { deviceId: string; deviceName: string }) =>
      apiClient.updateStudioDevice(deviceId, { deviceName }),
    onSuccess: () => {
      setRenameId(null);
      setActionError(null);
      void queryClient.invalidateQueries({ queryKey: ['studio-devices'] });
      void queryClient.invalidateQueries({ queryKey: ['studio-device-detail'] });
    },
    onError: (err) => setActionError((err as Error).message),
  });

  const revokeMutation = useMutation({
    mutationFn: (deviceId: string) => apiClient.revokeStudioDevice(deviceId, { reason: revokeReason }),
    onSuccess: () => {
      setActionError(null);
      void queryClient.invalidateQueries({ queryKey: ['studio-devices'] });
      void queryClient.invalidateQueries({ queryKey: ['studio-device-detail'] });
    },
    onError: (err) => setActionError((err as Error).message),
  });

  const devices = devicesQuery.data?.items ?? [];
  const usage = devicesQuery.data?.usage;

  return (
    <div className="mx-auto w-full min-w-0 max-w-6xl space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">Connected Desktop Auto Sync Devices</h1>
          <p className="text-sm text-slate-500 dark:text-slate-400">
            Monitor paired photographer computers, inspect heartbeat health & event upload metadata, or revoke access immediately. Private local folder paths are never exposed.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Link
            to="/studio/desktop-app"
            className="inline-flex items-center gap-2 rounded-lg bg-amber-600 px-3.5 py-2 text-sm font-medium text-white hover:bg-amber-500"
          >
            <Download className="h-4 w-4" /> Desktop App & Setup
          </Link>
        </div>
      </div>

      {usage && (
        <div className="grid gap-4 sm:grid-cols-3">
          <Card className="p-4">
            <div className="text-xs text-slate-500">Registered Devices vs Quota</div>
            <div className="mt-1 text-2xl font-bold">
              {usage.activeDevices} / {usage.maxDevices}
            </div>
          </Card>
          <Card className="p-4">
            <div className="text-xs text-slate-500">Online Right Now</div>
            <div className="mt-1 text-2xl font-bold text-emerald-600 dark:text-emerald-400">
              {devices.filter((d) => d.isOnline).length}
            </div>
          </Card>
          <Card className="p-4">
            <div className="text-xs text-slate-500">Revoked Devices</div>
            <div className="mt-1 text-2xl font-bold text-slate-500">
              {devices.filter((d) => d.status === 'revoked').length}
            </div>
          </Card>
        </div>
      )}

      {actionError && (
        <div className="rounded-xl bg-red-500/10 border border-red-500/30 p-3 text-sm text-red-600 dark:text-red-400">
          {actionError}
        </div>
      )}

      <Card className="p-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-3 flex-1 min-w-[240px]">
          <div className="relative flex-1 max-w-xs">
            <Search className="w-4 h-4 absolute left-3 top-2.5 text-slate-400" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search device name or ID..."
              className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 pl-9 pr-3 py-1.5 text-sm"
            />
          </div>
          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-1.5 text-sm"
          >
            <option value="all">All Statuses</option>
            <option value="active">Active</option>
            <option value="offline">Offline</option>
            <option value="revoked">Revoked</option>
          </select>
        </div>
        <Button variant="secondary" onClick={() => void devicesQuery.refetch()}>
          <RefreshCw className="w-4 h-4" /> Refresh
        </Button>
      </Card>

      <Card className="overflow-x-auto">
        <table className="w-full text-left text-sm">
          <thead className="border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900/60 text-xs text-slate-500">
            <tr>
              <th className="px-4 py-3">Device</th>
              <th className="px-4 py-3">Assigned Member</th>
              <th className="px-4 py-3">Platform / Version</th>
              <th className="px-4 py-3">Status & Heartbeat</th>
              <th className="px-4 py-3">Active Event / Queue</th>
              <th className="px-4 py-3 text-right">Actions</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
            {devices.length === 0 ? (
              <tr>
                <td colSpan={6} className="px-4 py-8 text-center text-slate-500">
                  No Desktop Auto Sync devices paired yet. Install LuminaSync Auto Sync on a photographer workstation to pair.
                </td>
              </tr>
            ) : (
              devices.map((dev) => (
                <tr key={dev.deviceId} className="hover:bg-slate-50/70 dark:hover:bg-slate-900/40">
                  <td className="px-4 py-3">
                    {renameId === dev.deviceId ? (
                      <div className="flex items-center gap-1.5">
                        <input
                          type="text"
                          value={renameValue}
                          onChange={(e) => setRenameValue(e.target.value)}
                          className="rounded border px-2 py-1 text-xs dark:bg-slate-800"
                        />
                        <Button
                          size="sm"
                          onClick={() => renameMutation.mutate({ deviceId: dev.deviceId, deviceName: renameValue })}
                        >
                          Save
                        </Button>
                        <Button size="sm" variant="secondary" onClick={() => setRenameId(null)}>
                          Cancel
                        </Button>
                      </div>
                    ) : (
                      <div className="flex items-center gap-2">
                        <Laptop className="w-4 h-4 text-amber-500 shrink-0" />
                        <div>
                          <div className="font-medium">{dev.deviceName}</div>
                          <div className="font-mono text-xs text-slate-400">{dev.deviceId}</div>
                        </div>
                      </div>
                    )}
                  </td>
                  <td className="px-4 py-3">
                    <div className="font-medium">{dev.userName || 'Unknown'}</div>
                    <div className="text-xs text-slate-500">{dev.userEmail}</div>
                  </td>
                  <td className="px-4 py-3 text-xs">
                    <div>{dev.platform} {dev.osVersion ? `(${dev.osVersion})` : ''}</div>
                    <div className="text-slate-400">v{dev.appVersion}</div>
                  </td>
                  <td className="px-4 py-3">
                    <div className="flex items-center gap-2">
                      {dev.status === 'revoked' ? (
                        <Badge tone="danger">Revoked</Badge>
                      ) : dev.isOnline ? (
                        <Badge tone="success">
                          <Wifi className="w-3 h-3 mr-1 inline" /> Online
                        </Badge>
                      ) : (
                        <Badge tone="neutral">
                          <WifiOff className="w-3 h-3 mr-1 inline" /> {dev.status}
                        </Badge>
                      )}
                    </div>
                    <div className="text-[11px] text-slate-400 mt-1">
                      {dev.lastHeartbeatAt
                        ? `Heartbeat: ${new Date(dev.lastHeartbeatAt).toLocaleString()}`
                        : 'No heartbeat yet'}
                    </div>
                  </td>
                  <td className="px-4 py-3 text-xs">
                    <div>{dev.activeEventTitle || 'No active event'}</div>
                    <div className="text-slate-400">
                      Pending: {dev.pendingUploadCount} · Uploaded: {dev.uploadedFilesCount} ({formatBytes(dev.uploadedBytesCount)})
                    </div>
                  </td>
                  <td className="px-4 py-3 text-right space-x-2 whitespace-nowrap">
                    <Button
                      size="sm"
                      variant="secondary"
                      onClick={() => setSelectedDeviceId(dev.deviceId)}
                    >
                      Activity
                    </Button>
                    {canRegister && dev.status !== 'revoked' && (
                      <Button
                        size="sm"
                        variant="secondary"
                        onClick={() => {
                          setRenameId(dev.deviceId);
                          setRenameValue(dev.deviceName);
                        }}
                      >
                        <Pencil className="w-3.5 h-3.5" />
                      </Button>
                    )}
                    {canRevoke && dev.status !== 'revoked' && (
                      <Button
                        size="sm"
                        variant="danger"
                        onClick={() => revokeMutation.mutate(dev.deviceId)}
                      >
                        <Ban className="w-3.5 h-3.5" /> Revoke
                      </Button>
                    )}
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </Card>

      {selectedDeviceId && detailQuery.data && (
        <Card className="p-5 space-y-4">
          <div className="flex items-center justify-between">
            <div>
              <h2 className="font-semibold text-base">
                Device Activity Metadata — {detailQuery.data.device.deviceName}
              </h2>
              <p className="text-xs text-slate-500">
                Sanitized upload telemetry only (no photographer local directory paths are accessible).
              </p>
            </div>
            <button
              type="button"
              onClick={() => setSelectedDeviceId(null)}
              className="p-1.5 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          {detailQuery.data.device.status === 'revoked' && (
            <div className="rounded-lg bg-red-500/10 p-3 text-xs text-red-600 dark:text-red-400 flex items-center gap-2">
              <ShieldAlert className="w-4 h-4" />
              <span>Revoked: {detailQuery.data.device.revokedReason}</span>
            </div>
          )}

          {canRevoke && detailQuery.data.device.status !== 'revoked' && (
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <input
                type="text"
                value={revokeReason}
                onChange={(e) => setRevokeReason(e.target.value)}
                placeholder="Revocation reason..."
                className="rounded border border-slate-300 dark:border-slate-700 px-3 py-1.5 dark:bg-slate-800"
              />
              <Button
                size="sm"
                variant="danger"
                onClick={() => revokeMutation.mutate(detailQuery.data.device.deviceId)}
              >
                Confirm Revoke Device & Abort Active Sessions
              </Button>
            </div>
          )}

          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-slate-200 dark:border-slate-800 text-slate-500">
                <tr>
                  <th className="py-2 pr-3">Filename</th>
                  <th className="py-2 pr-3">Event</th>
                  <th className="py-2 pr-3">Type</th>
                  <th className="py-2 pr-3">Size</th>
                  <th className="py-2 pr-3">Status</th>
                  <th className="py-2">Uploaded At</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                {detailQuery.data.recentUploads.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="py-4 text-center text-slate-500">
                      No uploads recorded from this device yet.
                    </td>
                  </tr>
                ) : (
                  detailQuery.data.recentUploads.map((up) => (
                    <tr key={up.mediaId}>
                      <td className="py-2 pr-3 font-medium">{up.originalFilename}</td>
                      <td className="py-2 pr-3">{up.eventTitle || up.eventId}</td>
                      <td className="py-2 pr-3">{up.mediaType}</td>
                      <td className="py-2 pr-3">{formatBytes(up.fileSizeBytes)}</td>
                      <td className="py-2 pr-3">
                        <span className="inline-flex items-center gap-1 text-emerald-600 dark:text-emerald-400">
                          <CheckCircle2 className="w-3 h-3" /> {up.processingStatus}
                        </span>
                      </td>
                      <td className="py-2">{new Date(up.createdAt).toLocaleString()}</td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </Card>
      )}
    </div>
  );
}
