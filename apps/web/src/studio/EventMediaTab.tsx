import React, { useMemo, useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  AlertTriangle,
  CheckSquare,
  FileWarning,
  Film,
  Image as ImageIcon,
  LayoutGrid,
  List,
  RefreshCw,
  Trash2,
  UploadCloud,
  X,
} from 'lucide-react';
import type { MediaItemSummary, SubEventSummary } from '@spotmypic/shared-types';
import { Badge, Button, Card } from '@spotmypic/ui';
import { apiClient, tokenStorage } from '../services/api';
import { formatBytes } from './eventHelpers';
import { MediaViewerModal } from './MediaViewerModal';

interface UploadQueueItem {
  localId: string;
  file: File;
  mediaType: 'photo' | 'video';
  status: 'queued' | 'uploading' | 'completed' | 'failed' | 'cancelled';
  progressPct: number;
  duplicateDetected?: boolean;
  error?: string;
  uploadId?: string;
}

const VIDEO_EXTS = ['.mp4', '.m4v', '.mov', '.webm', '.mxf', '.mts', '.avi'];
const MAX_UPLOAD_CONCURRENCY = 3;

async function computeFileSha256(file: File): Promise<string | undefined> {
  try {
    if (!window.crypto?.subtle || file.size > 150 * 1024 * 1024) return undefined;
    const buf = await file.arrayBuffer();
    const digest = await window.crypto.subtle.digest('SHA-256', buf);
    return Array.from(new Uint8Array(digest))
      .map((b) => b.toString(16).padStart(2, '0'))
      .join('');
  } catch {
    return undefined;
  }
}

function detectFileMediaType(file: File): 'photo' | 'video' {
  const lower = file.name.toLowerCase();
  if (file.type.startsWith('video/') || VIDEO_EXTS.some((ext) => lower.endsWith(ext))) {
    return 'video';
  }
  return 'photo';
}

export function EventMediaTab({
  eventId,
  subEvents,
  canUploadPhoto,
  canUploadVideo,
  canDeleteCopy,
  canUnpublish,
  onMediaMutated,
}: {
  eventId: string;
  subEvents: SubEventSummary[];
  canUploadPhoto: boolean;
  canUploadVideo: boolean;
  canDeleteCopy: boolean;
  canUnpublish: boolean;
  onMediaMutated: () => void;
}) {
  const queryClient = useQueryClient();
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const [tab, setTab] = useState<'all' | 'photos' | 'videos' | 'processing' | 'failed' | 'unpublished' | 'expired'>('all');
  const [subFilter, setSubFilter] = useState('');
  const [search, setSearch] = useState('');
  const [sortBy, setSortBy] = useState<'uploadedAt' | 'capturedAt'>('uploadedAt');
  const [viewMode, setViewMode] = useState<'grid' | 'table'>('grid');
  const [cursor, setCursor] = useState<string | undefined>(undefined);
  const [accumulated, setAccumulated] = useState<MediaItemSummary[]>([]);

  const [targetSubEventId, setTargetSubEventId] = useState('');
  const [queue, setQueue] = useState<UploadQueueItem[]>([]);
  const [dragOver, setDragOver] = useState(false);

  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [bulkMoveSubId, setBulkMoveSubId] = useState('');
  const [confirmDeleteItems, setConfirmDeleteItems] = useState<MediaItemSummary[] | null>(null);
  const [viewerIndex, setViewerIndex] = useState<number | null>(null);
  const [showFormats, setShowFormats] = useState(false);
  const [actionMsg, setActionMsg] = useState<string | null>(null);

  const canUploadAny = canUploadPhoto || canUploadVideo;

  const mediaQuery = useQuery({
    queryKey: ['event-media', eventId, { tab, subFilter, search, sortBy, cursor }],
    queryFn: async () => {
      const res = await apiClient.listEventMedia(eventId, {
        tab,
        subEventId: subFilter || undefined,
        search: search || undefined,
        sortBy,
        cursor,
        limit: 24,
      });
      if (!cursor) {
        setAccumulated(res.items);
      } else {
        setAccumulated((prev) => {
          const seen = new Set(prev.map((i) => i.id));
          return [...prev, ...res.items.filter((i) => !seen.has(i.id))];
        });
      }
      return res;
    },
    refetchInterval: (q) => {
      const items = q.state.data?.items ?? [];
      const hasActive = items.some((m) =>
        ['pending', 'validating', 'processing'].includes(m.processingStatus)
      );
      return hasActive ? 2500 : false;
    },
  });

  const formatsQuery = useQuery({
    queryKey: ['media-formats'],
    queryFn: () => apiClient.getMediaFormatMatrix(),
    enabled: showFormats,
  });

  const items = accumulated.length > 0 || cursor ? accumulated : mediaQuery.data?.items ?? [];
  const summary = mediaQuery.data?.summary;
  const hasMore = mediaQuery.data?.hasMore ?? false;
  const nextCursor = mediaQuery.data?.nextCursor;

  const refreshMedia = () => {
    setCursor(undefined);
    void queryClient.invalidateQueries({ queryKey: ['event-media', eventId] });
    onMediaMutated();
  };

  const uploadSingleItem = async (item: UploadQueueItem) => {
    if (item.mediaType === 'photo' && !canUploadPhoto) {
      setQueue((q) =>
        q.map((x) =>
          x.localId === item.localId
            ? { ...x, status: 'failed', error: 'Your role lacks photo upload permission.' }
            : x
        )
      );
      return;
    }
    if (item.mediaType === 'video' && !canUploadVideo) {
      setQueue((q) =>
        q.map((x) =>
          x.localId === item.localId
            ? { ...x, status: 'failed', error: 'Your role lacks video upload permission.' }
            : x
        )
      );
      return;
    }

    setQueue((q) =>
      q.map((x) => (x.localId === item.localId ? { ...x, status: 'uploading', progressPct: 10, error: undefined } : x))
    );

    try {
      const expectedSha256 = await computeFileSha256(item.file);
      const idempotencyKey = `web-${eventId}-${item.localId}-${item.file.size}`;
      const init = await apiClient.initializeUpload({
        eventId,
        subEventId: targetSubEventId || undefined,
        targetVariantType: 'source_copy',
        uploadSource: 'web_manual',
        mediaType: item.mediaType,
        originalFilename: item.file.name,
        declaredMimeType: item.file.type || 'application/octet-stream',
        declaredSizeBytes: item.file.size,
        expectedSha256,
        idempotencyKey,
        capturedAt: item.file.lastModified ? new Date(item.file.lastModified) : undefined,
        multipart: false,
      });

      setQueue((q) =>
        q.map((x) =>
          x.localId === item.localId
            ? { ...x, uploadId: init.uploadId, duplicateDetected: init.duplicateDetected, progressPct: 40 }
            : x
        )
      );

      // Direct upload to signed URL via XHR so real upload progress is tracked
      await new Promise<void>((resolve, reject) => {
        const xhr = new XMLHttpRequest();
        xhr.open(init.method, init.uploadUrl, true);
        const token = tokenStorage.getAccessToken();
        if (token && init.storageProvider === 'local') {
          xhr.setRequestHeader('Authorization', `Bearer ${token}`);
        }
        for (const [k, v] of Object.entries(init.requiredHeaders)) {
          xhr.setRequestHeader(k, v);
        }
        xhr.upload.onprogress = (ev) => {
          if (ev.lengthComputable) {
            const pct = Math.min(90, Math.round(40 + (ev.loaded / ev.total) * 50));
            setQueue((q) =>
              q.map((x) => (x.localId === item.localId ? { ...x, progressPct: pct } : x))
            );
          }
        };
        xhr.onload = () => {
          if (xhr.status >= 200 && xhr.status < 300) resolve();
          else reject(new Error(`Upload failed (${xhr.status})`));
        };
        xhr.onerror = () => reject(new Error('Network error during file upload'));
        xhr.send(item.file);
      });

      await apiClient.completeUpload(init.uploadId, { clientSha256: expectedSha256 });
      setQueue((q) =>
        q.map((x) =>
          x.localId === item.localId ? { ...x, status: 'completed', progressPct: 100 } : x
        )
      );
      refreshMedia();
    } catch (err) {
      setQueue((q) =>
        q.map((x) =>
          x.localId === item.localId
            ? { ...x, status: 'failed', error: (err as Error).message || 'Upload failed' }
            : x
        )
      );
    }
  };

  const enqueueFiles = async (fileList: FileList | File[]) => {
    const incoming = Array.from(fileList);
    if (incoming.length === 0) return;

    const newItems: UploadQueueItem[] = incoming.map((file, idx) => ({
      localId: `${Date.now()}-${idx}-${Math.random().toString(36).slice(2, 7)}`,
      file,
      mediaType: detectFileMediaType(file),
      status: 'queued',
      progressPct: 0,
    }));

    setQueue((prev) => [...newItems, ...prev]);

    // Process queue with bounded concurrency (max 3 simultaneous uploads)
    let cursorIdx = 0;
    const workers = Array.from({ length: Math.min(MAX_UPLOAD_CONCURRENCY, newItems.length) }).map(
      async () => {
        while (cursorIdx < newItems.length) {
          const item = newItems[cursorIdx++]!;
          await uploadSingleItem(item);
        }
      }
    );
    await Promise.all(workers);
  };

  const queueStats = useMemo(() => {
    const pending = queue.filter((q) => q.status === 'queued' || q.status === 'uploading').length;
    const completed = queue.filter((q) => q.status === 'completed').length;
    const failed = queue.filter((q) => q.status === 'failed').length;
    return { pending, completed, failed };
  }, [queue]);

  const toggleSelect = (id: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const handleBulkAction = async (
    action: 'move_sub_event' | 'retry_processing' | 'unpublish' | 'delete_copy'
  ) => {
    const mediaIds = [...selectedIds];
    if (mediaIds.length === 0) return;
    const res = await apiClient.bulkEventMediaAction(eventId, {
      action,
      mediaIds,
      ...(action === 'move_sub_event' ? { subEventId: bulkMoveSubId || null } : {}),
    });
    setActionMsg(
      `Bulk ${action}: ${res.processedCount} updated${res.freedBytes > 0 ? `, freed ${formatBytes(res.freedBytes)}` : ''}.`
    );
    setSelectedIds(new Set());
    setConfirmDeleteItems(null);
    refreshMedia();
  };

  const acceptAttr = [
    ...(canUploadPhoto ? ['image/*', '.cr2', '.cr3', '.nef', '.arw', '.dng', '.raf'] : []),
    ...(canUploadVideo ? ['video/mp4', 'video/quicktime', 'video/webm', '.mkv', '.avi', '.mxf', '.mts'] : []),
  ].join(',');

  return (
    <div className="space-y-6">
      {actionMsg && (
        <div className="flex items-center justify-between rounded-lg bg-emerald-50 px-4 py-2 text-xs text-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-200">
          <span>{actionMsg}</span>
          <button type="button" onClick={() => setActionMsg(null)}>
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      {/* Media & Storage KPI Strip */}
      {summary && (
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
          <Card className="p-3.5">
            <div className="text-xs text-slate-500">Total Media</div>
            <div className="mt-1 text-lg font-bold">
              {summary.totalMedia}{' '}
              <span className="text-xs font-normal text-slate-400">
                ({summary.totalPhotographs}P / {summary.totalVideos}V)
              </span>
            </div>
          </Card>
          <Card className="p-3.5">
            <div className="text-xs text-slate-500">Ready / Processing</div>
            <div className="mt-1 text-lg font-bold">
              {summary.readyCount}{' '}
              <span className="text-xs font-normal text-amber-600">
                ({summary.processingCount} processing)
              </span>
            </div>
          </Card>
          <Card className="p-3.5">
            <div className="text-xs text-slate-500">Failed / Expired</div>
            <div className="mt-1 text-lg font-bold">
              {summary.failedCount} / {summary.expiredCount}
            </div>
          </Card>
          <Card className="p-3.5">
            <div className="text-xs text-slate-500">Studio Storage Used</div>
            <div className="mt-1 text-lg font-bold">
              {formatBytes(summary.usedStorageBytes)}{' '}
              <span className="text-xs font-normal text-slate-400">
                / {formatBytes(summary.maxStorageBytes)}
              </span>
            </div>
          </Card>
          <Card className="p-3.5">
            <div className="text-xs text-slate-500">Available Capacity</div>
            <div className="mt-1 text-lg font-bold text-emerald-600">
              {formatBytes(summary.availableStorageBytes)}
            </div>
          </Card>
        </div>
      )}

      {/* Manual Upload Dropzone */}
      {canUploadAny && (
        <Card className="p-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-sm font-semibold">Upload Event Media Copies</h2>
              <p className="text-xs text-slate-500">
                Reads file content only — photographer source files are never modified or deleted. Uploads require keeping this browser tab open.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <select
                aria-label="Target sub-event for uploads"
                value={targetSubEventId}
                onChange={(e) => setTargetSubEventId(e.target.value)}
                className="h-9 rounded-lg border border-slate-300 bg-white px-2.5 text-xs dark:border-slate-700 dark:bg-slate-950"
              >
                <option value="">Assign to Event Root</option>
                {subEvents.map((s) => (
                  <option key={s.id} value={s.id}>
                    Sub-Event: {s.title}
                  </option>
                ))}
              </select>
              <Button type="button" size="sm" variant="outline" onClick={() => setShowFormats(true)}>
                Supported Formats
              </Button>
            </div>
          </div>

          <div
            onDragOver={(e) => {
              e.preventDefault();
              setDragOver(true);
            }}
            onDragLeave={() => setDragOver(false)}
            onDrop={(e) => {
              e.preventDefault();
              setDragOver(false);
              if (e.dataTransfer.files) void enqueueFiles(e.dataTransfer.files);
            }}
            className={`mt-4 flex flex-col items-center justify-center rounded-xl border-2 border-dashed px-4 py-7 text-center transition-colors ${
              dragOver
                ? 'border-amber-500 bg-amber-50/70 dark:bg-amber-950/30'
                : 'border-slate-300 dark:border-slate-700'
            }`}
          >
            <UploadCloud className="h-8 w-8 text-amber-600" />
            <p className="mt-2 text-sm font-medium">
              Drag & drop photos or videos here, or browse local files
            </p>
            <p className="mt-0.5 text-xs text-slate-500">
              {canUploadPhoto ? 'Photos allowed' : 'Photos blocked by role'} ·{' '}
              {canUploadVideo ? 'Videos allowed' : 'Videos blocked by role'}
            </p>
            <input
              ref={fileInputRef}
              type="file"
              multiple
              accept={acceptAttr}
              className="hidden"
              onChange={(e) => {
                if (e.target.files) {
                  void enqueueFiles(e.target.files);
                  e.target.value = '';
                }
              }}
            />
            <Button
              type="button"
              size="sm"
              className="mt-3"
              onClick={() => fileInputRef.current?.click()}
            >
              Browse Files
            </Button>
          </div>

          {queue.length > 0 && (
            <div className="mt-4 space-y-2">
              <div className="flex flex-wrap items-center justify-between text-xs text-slate-500">
                <span>
                  Queue: {queueStats.pending} pending · {queueStats.completed} completed ·{' '}
                  {queueStats.failed} failed
                </span>
                <button
                  type="button"
                  onClick={() => setQueue([])}
                  className="text-xs underline hover:text-slate-800"
                >
                  Clear Finished
                </button>
              </div>
              <div className="max-h-44 space-y-1.5 overflow-y-auto">
                {queue.map((q) => (
                  <div
                    key={q.localId}
                    className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-200 px-3 py-2 text-xs dark:border-slate-800"
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2">
                        <span className="truncate font-medium">{q.file.name}</span>
                        <Badge
                          tone={
                            q.status === 'completed'
                              ? 'success'
                              : q.status === 'failed'
                                ? 'danger'
                                : 'info'
                          }
                        >
                          {q.status}
                        </Badge>
                        {q.duplicateDetected && <Badge tone="warning">Duplicate</Badge>}
                      </div>
                      {q.error && <div className="mt-0.5 text-red-600">{q.error}</div>}
                    </div>
                    <div className="flex items-center gap-2">
                      <span className="w-10 text-right font-mono">{q.progressPct}%</span>
                      {q.status === 'failed' && (
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          onClick={() => void uploadSingleItem(q)}
                        >
                          Retry
                        </Button>
                      )}
                      {q.uploadId && q.status === 'uploading' && (
                        <Button
                          type="button"
                          size="sm"
                          variant="ghost"
                          onClick={async () => {
                            await apiClient.abortUpload(q.uploadId!);
                            setQueue((prev) =>
                              prev.map((x) =>
                                x.localId === q.localId ? { ...x, status: 'cancelled' } : x
                              )
                            );
                          }}
                        >
                          Cancel
                        </Button>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </Card>
      )}

      {/* Organization Filter Toolbar */}
      <Card className="space-y-3 p-4">
        <div className="flex flex-wrap gap-1.5 border-b border-slate-200 pb-3 dark:border-slate-800">
          {(
            [
              ['all', 'All'],
              ['photos', 'Photographs'],
              ['videos', 'Videos'],
              ['processing', 'Processing'],
              ['failed', 'Failed'],
              ['unpublished', 'Unpublished'],
              ['expired', 'Expired'],
            ] as const
          ).map(([k, label]) => (
            <button
              key={k}
              type="button"
              onClick={() => {
                setTab(k);
                setCursor(undefined);
              }}
              className={`rounded-lg px-3 py-1.5 text-xs font-medium ${
                tab === k
                  ? 'bg-slate-900 text-white dark:bg-amber-600'
                  : 'bg-slate-100 text-slate-600 hover:bg-slate-200 dark:bg-slate-800 dark:text-slate-300'
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <input
            type="search"
            value={search}
            onChange={(e) => {
              setSearch(e.target.value);
              setCursor(undefined);
            }}
            placeholder="Search filename..."
            className="h-9 min-w-[180px] flex-1 rounded-lg border border-slate-300 bg-white px-3 text-xs dark:border-slate-700 dark:bg-slate-950"
          />
          <select
            value={subFilter}
            onChange={(e) => {
              setSubFilter(e.target.value);
              setCursor(undefined);
            }}
            className="h-9 rounded-lg border border-slate-300 bg-white px-2.5 text-xs dark:border-slate-700 dark:bg-slate-950"
          >
            <option value="">All Sub-Events</option>
            {subEvents.map((s) => (
              <option key={s.id} value={s.id}>
                {s.title}
              </option>
            ))}
          </select>
          <select
            value={sortBy}
            onChange={(e) => {
              setSortBy(e.target.value as 'uploadedAt' | 'capturedAt');
              setCursor(undefined);
            }}
            className="h-9 rounded-lg border border-slate-300 bg-white px-2.5 text-xs dark:border-slate-700 dark:bg-slate-950"
          >
            <option value="uploadedAt">Sort: Upload Date</option>
            <option value="capturedAt">Sort: Capture Date</option>
          </select>
          <div className="flex rounded-lg border border-slate-200 p-0.5 dark:border-slate-700">
            <button
              type="button"
              onClick={() => setViewMode('grid')}
              className={`inline-flex items-center gap-1 rounded px-2 py-1 text-xs ${
                viewMode === 'grid' ? 'bg-slate-900 text-white dark:bg-amber-600' : ''
              }`}
            >
              <LayoutGrid className="h-3.5 w-3.5" /> Grid
            </button>
            <button
              type="button"
              onClick={() => setViewMode('table')}
              className={`inline-flex items-center gap-1 rounded px-2 py-1 text-xs ${
                viewMode === 'table' ? 'bg-slate-900 text-white dark:bg-amber-600' : ''
              }`}
            >
              <List className="h-3.5 w-3.5" /> List
            </button>
          </div>
        </div>
      </Card>

      {/* Sticky Bulk Action Bar */}
      {selectedIds.size > 0 && (
        <div className="sticky top-2 z-20 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-amber-300 bg-amber-50 px-4 py-3 text-xs shadow-md dark:border-amber-800 dark:bg-amber-950">
          <div className="flex items-center gap-2 font-semibold">
            <CheckSquare className="h-4 w-4 text-amber-600" />
            {selectedIds.size} selected
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <select
              value={bulkMoveSubId}
              onChange={(e) => setBulkMoveSubId(e.target.value)}
              className="h-8 rounded-md border border-slate-300 bg-white px-2 dark:border-slate-700 dark:bg-slate-900"
            >
              <option value="">Move to Event Root</option>
              {subEvents.map((s) => (
                <option key={s.id} value={s.id}>
                  Move to: {s.title}
                </option>
              ))}
            </select>
            <Button
              type="button"
              size="sm"
              variant="secondary"
              onClick={() => void handleBulkAction('move_sub_event')}
            >
              Apply Move
            </Button>
            <Button
              type="button"
              size="sm"
              variant="secondary"
              onClick={() => void handleBulkAction('retry_processing')}
            >
              <RefreshCw className="h-3.5 w-3.5" /> Retry
            </Button>
            {canUnpublish && (
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={() => void handleBulkAction('unpublish')}
              >
                Unpublish
              </Button>
            )}
            {canDeleteCopy && (
              <Button
                type="button"
                size="sm"
                variant="danger"
                onClick={() =>
                  setConfirmDeleteItems(items.filter((m) => selectedIds.has(m.id)))
                }
              >
                <Trash2 className="h-3.5 w-3.5" /> Delete Copies
              </Button>
            )}
          </div>
        </div>
      )}

      {/* Media Grid / Table */}
      {mediaQuery.isLoading && items.length === 0 ? (
        <div className="grid gap-4 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4">
          {[1, 2, 3, 4].map((n) => (
            <div key={n} className="h-56 animate-pulse rounded-xl bg-slate-200 dark:bg-slate-800" />
          ))}
        </div>
      ) : items.length === 0 ? (
        <Card className="p-10 text-center text-sm text-slate-500">
          <ImageIcon className="mx-auto mb-2 h-8 w-8 text-slate-400" />
          No media uploaded for this filter yet.
        </Card>
      ) : viewMode === 'grid' ? (
        <div className="grid gap-4 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4">
          {items.map((m, idx) => (
            <Card key={m.id} className="overflow-hidden">
              <div className="relative aspect-[4/3] bg-slate-100 dark:bg-slate-800">
                <input
                  type="checkbox"
                  aria-label={`Select ${m.originalFilename}`}
                  checked={selectedIds.has(m.id)}
                  onChange={() => toggleSelect(m.id)}
                  className="absolute left-2.5 top-2.5 z-10 h-4 w-4 accent-amber-600"
                />
                {m.thumbnailAccessUrl ? (
                  <button
                    type="button"
                    onClick={() => setViewerIndex(idx)}
                    className="h-full w-full focus:outline-none"
                  >
                    <img
                      src={m.thumbnailAccessUrl}
                      alt={m.originalFilename}
                      loading="lazy"
                      className="h-full w-full object-cover"
                    />
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => setViewerIndex(idx)}
                    className="flex h-full w-full flex-col items-center justify-center gap-1 text-xs text-slate-500"
                  >
                    {m.mediaType === 'video' ? (
                      <Film className="h-7 w-7" />
                    ) : (
                      <FileWarning className="h-7 w-7" />
                    )}
                    <span>{m.processingStatus}</span>
                  </button>
                )}
              </div>
              <div className="space-y-1.5 p-3 text-xs">
                <div className="flex items-center justify-between gap-2">
                  <span className="truncate font-semibold" title={m.originalFilename}>
                    {m.originalFilename}
                  </span>
                  <Badge
                    tone={
                      m.processingStatus === 'ready'
                        ? 'success'
                        : m.processingStatus === 'failed' || m.processingStatus === 'unsupported'
                          ? 'danger'
                          : 'warning'
                    }
                  >
                    {m.processingStatus}
                  </Badge>
                </div>
                <div className="flex flex-wrap items-center justify-between text-[11px] text-slate-500">
                  <span>{formatBytes(m.fileSizeBytes)}</span>
                  <span>Exp {new Date(m.expiresAt).toLocaleDateString()}</span>
                </div>
                {m.duplicateOfMediaId && (
                  <Badge tone="warning">Duplicate in Event</Badge>
                )}
                {m.processingErrorMessage && (
                  <p className="line-clamp-2 text-[11px] text-red-600">{m.processingErrorMessage}</p>
                )}
              </div>
            </Card>
          ))}
        </div>
      ) : (
        <Card className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-slate-200 bg-slate-50 uppercase text-slate-500 dark:border-slate-800 dark:bg-slate-900">
              <tr>
                <th className="p-3">Select</th>
                <th className="p-3">Filename</th>
                <th className="p-3">Type</th>
                <th className="p-3">Sub-Event</th>
                <th className="p-3">Status</th>
                <th className="p-3">Size</th>
                <th className="p-3">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
              {items.map((m, idx) => (
                <tr key={m.id}>
                  <td className="p-3">
                    <input
                      type="checkbox"
                      checked={selectedIds.has(m.id)}
                      onChange={() => toggleSelect(m.id)}
                    />
                  </td>
                  <td className="p-3 font-medium">{m.originalFilename}</td>
                  <td className="p-3">{m.mediaType}</td>
                  <td className="p-3">{m.subEventTitle || 'Event Root'}</td>
                  <td className="p-3">{m.processingStatus}</td>
                  <td className="p-3">{formatBytes(m.fileSizeBytes)}</td>
                  <td className="p-3">
                    <button
                      type="button"
                      onClick={() => setViewerIndex(idx)}
                      className="text-amber-600 hover:underline"
                    >
                      Inspect
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </Card>
      )}

      {hasMore && nextCursor && (
        <div className="text-center">
          <Button type="button" variant="outline" onClick={() => setCursor(nextCursor)}>
            Load More Media
          </Button>
        </div>
      )}

      {/* Viewer Modal */}
      {viewerIndex !== null && (
        <MediaViewerModal
          items={items}
          currentIndex={viewerIndex}
          canDelete={canDeleteCopy}
          onClose={() => setViewerIndex(null)}
          onNavigate={(idx) => setViewerIndex(idx)}
          onDeleteRequest={(media) => {
            setViewerIndex(null);
            setConfirmDeleteItems([media]);
          }}
        />
      )}

      {/* Safe Deletion Confirmation Modal */}
      {confirmDeleteItems && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4">
          <Card className="max-w-md space-y-4 p-6">
            <div className="flex items-start gap-3">
              <AlertTriangle className="mt-0.5 h-5 w-5 text-red-600" />
              <div>
                <h3 className="text-base font-semibold">
                  Delete {confirmDeleteItems.length} Platform Media Cop{confirmDeleteItems.length === 1 ? 'y' : 'ies'}?
                </h3>
                <p className="mt-1 text-xs text-slate-600 dark:text-slate-300">
                  This deletes platform-owned uploaded copies and generated derivatives only. Original photographer files on local devices or studio archives are never touched.
                </p>
              </div>
            </div>
            <div className="flex justify-end gap-2">
              <Button type="button" variant="outline" onClick={() => setConfirmDeleteItems(null)}>
                Cancel
              </Button>
              <Button
                type="button"
                variant="danger"
                onClick={async () => {
                  if (confirmDeleteItems.length === 1) {
                    const m = confirmDeleteItems[0]!;
                    const res = await apiClient.deleteMediaCopy(eventId, m.id);
                    setActionMsg(`Deleted platform copy; freed ${formatBytes(res.freedBytes)}.`);
                    setConfirmDeleteItems(null);
                    refreshMedia();
                  } else {
                    setSelectedIds(new Set(confirmDeleteItems.map((i) => i.id)));
                    await handleBulkAction('delete_copy');
                  }
                }}
              >
                Confirm Delete Copies
              </Button>
            </div>
          </Card>
        </div>
      )}

      {/* Supported Formats Compatibility Modal */}
      {showFormats && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4">
          <Card className="max-h-[85vh] w-full max-w-2xl overflow-y-auto p-6">
            <div className="flex items-center justify-between">
              <h3 className="text-base font-semibold">Supported Formats & Codec Compatibility</h3>
              <button type="button" onClick={() => setShowFormats(false)}>
                <X className="h-5 w-5" />
              </button>
            </div>
            <p className="mt-1 text-xs text-slate-500">
              Host FFprobe/FFmpeg detected:{' '}
              <strong>{formatsQuery.data?.ffprobeAvailable ? 'Yes' : 'No (using built-in container validator)'}</strong>
            </p>
            <div className="mt-4 space-y-2">
              {formatsQuery.data?.formats.map((f) => (
                <div
                  key={f.key}
                  className="rounded-lg border border-slate-200 p-3 text-xs dark:border-slate-800"
                >
                  <div className="flex items-center justify-between">
                    <span className="font-semibold">
                      {f.key.toUpperCase()} ({f.extensions.join(', ')})
                    </span>
                    <Badge tone={f.phase5Status === 'supported' ? 'success' : 'warning'}>
                      {f.phase5Status}
                    </Badge>
                  </div>
                  <p className="mt-1 text-slate-500">{f.notes}</p>
                </div>
              ))}
            </div>
          </Card>
        </div>
      )}
    </div>
  );
}
