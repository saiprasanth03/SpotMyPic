import React, { useEffect, useState } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  Download,
  Film,
  Info,
  RotateCcw,
  Trash2,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import type { MediaItemSummary } from '@spotmypic/shared-types';
import { Badge, Button } from '@spotmypic/ui';
import { apiClient } from '../services/api';
import { formatBytes } from './eventHelpers';

interface MediaViewerModalProps {
  items: MediaItemSummary[];
  currentIndex: number;
  canDelete: boolean;
  onClose: () => void;
  onNavigate: (index: number) => void;
  onDeleteRequest: (media: MediaItemSummary) => void;
}

export function MediaViewerModal({
  items,
  currentIndex,
  canDelete,
  onClose,
  onNavigate,
  onDeleteRequest,
}: MediaViewerModalProps) {
  const media = items[currentIndex];
  const [zoom, setZoom] = useState(1);
  const [viewUrl, setViewUrl] = useState<string | null>(null);
  const [loadingUrl, setLoadingUrl] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [showInfo, setShowInfo] = useState(true);

  useEffect(() => {
    if (!media) return;
    setZoom(1);
    setError(null);
    setLoadingUrl(true);

    const targetVariant =
      media.mediaType === 'video'
        ? 'source_copy'
        : media.variants.some((v) => v.variantType === 'optimized_preview' && v.status === 'ready')
          ? 'optimized_preview'
          : 'source_copy';

    apiClient
      .requestMediaAccess(media.id, { variantType: targetVariant, disposition: 'inline' })
      .then((grant) => setViewUrl(grant.url))
      .catch((err) => {
        setViewUrl(media.previewAccessUrl || null);
        setError((err as Error).message || 'Unable to obtain private media view link');
      })
      .finally(() => setLoadingUrl(false));
  }, [media?.id]);

  if (!media) return null;

  const handleAuthorizedDownload = async () => {
    try {
      const preferred = media.variants.some((v) => v.variantType === 'source_copy' && v.status === 'ready')
        ? 'source_copy'
        : 'optimized_preview';
      const grant = await apiClient.requestMediaAccess(media.id, {
        variantType: preferred,
        disposition: 'attachment',
      });
      window.open(grant.url, '_blank', 'noopener,noreferrer');
    } catch (err) {
      setError((err as Error).message || 'Download authorization failed');
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex flex-col bg-slate-950/95 text-white">
      {/* Top Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800 px-4 py-3">
        <div className="flex min-w-0 items-center gap-3">
          <span className="truncate text-sm font-semibold">{media.originalFilename}</span>
          <Badge tone="neutral">{media.processingStatus}</Badge>
          <span className="text-xs text-slate-400">
            {currentIndex + 1} / {items.length}
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {media.mediaType === 'photo' && (
            <>
              <Button
                type="button"
                size="sm"
                variant="secondary"
                onClick={() => setZoom((z) => Math.max(1, Number((z - 0.5).toFixed(1))))}
              >
                <ZoomOut className="h-3.5 w-3.5" />
              </Button>
              <Button
                type="button"
                size="sm"
                variant="secondary"
                onClick={() => setZoom((z) => Math.min(3, Number((z + 0.5).toFixed(1))))}
              >
                <ZoomIn className="h-3.5 w-3.5" />
              </Button>
              <Button type="button" size="sm" variant="secondary" onClick={() => setZoom(1)}>
                <RotateCcw className="h-3.5 w-3.5" /> {zoom}x
              </Button>
            </>
          )}
          <Button type="button" size="sm" variant="secondary" onClick={() => setShowInfo((s) => !s)}>
            <Info className="h-3.5 w-3.5" /> Details
          </Button>
          <Button type="button" size="sm" variant="secondary" onClick={() => void handleAuthorizedDownload()}>
            <Download className="h-3.5 w-3.5" /> Authorized Copy
          </Button>
          {canDelete && (
            <Button
              type="button"
              size="sm"
              variant="danger"
              onClick={() => onDeleteRequest(media)}
            >
              <Trash2 className="h-3.5 w-3.5" /> Delete Copy
            </Button>
          )}
          <button
            type="button"
            aria-label="Close media viewer"
            onClick={onClose}
            className="rounded-lg p-1.5 text-slate-300 hover:bg-slate-800"
          >
            <X className="h-5 w-5" />
          </button>
        </div>
      </div>

      {/* Main Content */}
      <div className="flex min-h-0 flex-1 flex-col lg:flex-row">
        <div className="relative flex flex-1 items-center justify-center overflow-auto p-4">
          {currentIndex > 0 && (
            <button
              type="button"
              aria-label="Previous item"
              onClick={() => onNavigate(currentIndex - 1)}
              className="absolute left-3 z-10 rounded-full bg-slate-900/80 p-2 text-white hover:bg-slate-800"
            >
              <ChevronLeft className="h-6 w-6" />
            </button>
          )}

          {loadingUrl ? (
            <div className="text-sm text-slate-400">Authorizing private media stream...</div>
          ) : error ? (
            <div className="rounded-lg bg-red-950/60 px-4 py-3 text-sm text-red-200">{error}</div>
          ) : media.mediaType === 'video' && viewUrl ? (
            <div className="flex w-full max-w-4xl flex-col items-center gap-3">
              <video
                src={viewUrl}
                poster={media.thumbnailAccessUrl}
                controls
                playsInline
                className="max-h-[72vh] w-full rounded-xl bg-black"
              />
              {media.requiresProxyTranscode && (
                <p className="flex items-center gap-1.5 text-xs text-amber-300">
                  <Film className="h-3.5 w-3.5" />
                  If your browser cannot decode this codec inline, Phase 10 proxy transcoding will generate an H.264 stream.
                </p>
              )}
            </div>
          ) : viewUrl ? (
            <img
              src={viewUrl}
              alt={media.originalFilename}
              style={{ transform: `scale(${zoom})`, transition: 'transform 120ms ease' }}
              className="max-h-[78vh] max-w-full rounded-lg object-contain shadow-2xl"
            />
          ) : (
            <div className="text-sm text-slate-400">Preview still processing or unavailable.</div>
          )}

          {currentIndex < items.length - 1 && (
            <button
              type="button"
              aria-label="Next item"
              onClick={() => onNavigate(currentIndex + 1)}
              className="absolute right-3 z-10 rounded-full bg-slate-900/80 p-2 text-white hover:bg-slate-800"
            >
              <ChevronRight className="h-6 w-6" />
            </button>
          )}
        </div>

        {/* Metadata Drawer */}
        {showInfo && (
          <aside className="w-full shrink-0 space-y-4 overflow-y-auto border-t border-slate-800 bg-slate-900 p-5 text-xs lg:w-80 lg:border-l lg:border-t-0">
            <h3 className="text-sm font-semibold text-white">Media Details</h3>
            <div className="space-y-2 text-slate-300">
              <div>
                <span className="text-slate-500">Original File: </span>
                <span className="break-all font-medium">{media.originalFilename}</span>
              </div>
              <div>
                <span className="text-slate-500">Type / MIME: </span>
                <span>
                  {media.mediaType.toUpperCase()} ({media.detectedMimeType})
                </span>
              </div>
              <div>
                <span className="text-slate-500">Source Size: </span>
                <span>{formatBytes(media.fileSizeBytes)}</span>
              </div>
              {media.width && media.height && (
                <div>
                  <span className="text-slate-500">Resolution: </span>
                  <span>
                    {media.width} × {media.height}
                  </span>
                </div>
              )}
              {media.durationSec !== undefined && (
                <div>
                  <span className="text-slate-500">Duration: </span>
                  <span>{media.durationSec}s</span>
                </div>
              )}
              {media.videoCodec && (
                <div>
                  <span className="text-slate-500">Codec: </span>
                  <span>
                    {media.videoCodec}
                    {media.audioCodec ? ` / ${media.audioCodec}` : ''}
                  </span>
                </div>
              )}
              <div>
                <span className="text-slate-500">Uploaded By: </span>
                <span>{media.uploadedByName || 'Studio Member'}</span>
              </div>
              <div>
                <span className="text-slate-500">Sub-Event: </span>
                <span>{media.subEventTitle || 'Event Root'}</span>
              </div>
              <div>
                <span className="text-slate-500">Uploaded At: </span>
                <span>{new Date(media.uploadedAt || media.createdAt).toLocaleString()}</span>
              </div>
              <div>
                <span className="text-slate-500">Expires At: </span>
                <span>{new Date(media.expiresAt).toLocaleDateString()}</span>
              </div>
              <div>
                <span className="text-slate-500">Publication: </span>
                <span>{media.publicationStatus} (Guest gallery delivery starts Phase 7)</span>
              </div>
            </div>

            <div className="space-y-2 border-t border-slate-800 pt-3">
              <div className="font-semibold text-white">Stored Variants ({media.variants.length})</div>
              {media.variants.map((v) => (
                <div
                  key={v.id}
                  className="rounded-lg border border-slate-800 bg-slate-950 p-2 text-[11px]"
                >
                  <div className="flex justify-between font-medium text-slate-200">
                    <span>{v.variantType}</span>
                    <span>{v.status}</span>
                  </div>
                  <div className="text-slate-400">
                    {formatBytes(v.fileSizeBytes)}
                    {v.width && v.height ? ` · ${v.width}×${v.height}` : ''}
                  </div>
                </div>
              ))}
            </div>
          </aside>
        )}
      </div>
    </div>
  );
}
