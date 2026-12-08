import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Download, ExternalLink, FileText, Plus, RefreshCw, ShieldOff } from 'lucide-react';
import type { EventAccessLinkSummary, SubEventSummary } from '@spotmypic/shared-types';
import { Badge, Button, Card, Input } from '@spotmypic/ui';
import { apiClient } from '../services/api';

function QrPreviewImage({ eventId, link }: { eventId: string; link: EventAccessLinkSummary }) {
  const [src, setSrc] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    let objectUrl: string | null = null;
    apiClient
      .downloadQrAssetBlob(eventId, link.id, 'png')
      .then((blob) => {
        if (!active) return;
        objectUrl = URL.createObjectURL(blob);
        setSrc(objectUrl);
      })
      .catch(() => {});
    return () => {
      active = false;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [eventId, link.id, link.token]);

  if (!src) {
    return (
      <div className="flex h-36 w-36 items-center justify-center rounded-lg border border-slate-200 bg-slate-50 text-xs text-slate-400 dark:border-slate-700 dark:bg-slate-800">
        Loading QR...
      </div>
    );
  }
  return (
    <img
      src={src}
      alt={`QR Code for ${link.label}`}
      className="h-36 w-36 rounded-lg border border-slate-200 bg-white p-1 dark:border-slate-700"
    />
  );
}

function triggerBlobDownload(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

export function EventQrTab({
  eventId,
  eventSlug,
  links,
  subEvents,
  canGenerate,
  canDownload,
  canRevoke,
  onChanged,
}: {
  eventId: string;
  eventSlug: string;
  links: EventAccessLinkSummary[];
  subEvents: SubEventSummary[];
  canGenerate: boolean;
  canDownload: boolean;
  canRevoke: boolean;
  onChanged: () => void;
}) {
  const [label, setLabel] = useState('Main Guest Entrance QR');
  const [subEventId, setSubEventId] = useState('');
  const [posterFormat, setPosterFormat] = useState<'a4' | 'a5'>('a4');
  const [posterLocale, setPosterLocale] = useState<'en' | 'te' | 'hi'>('en');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleGenerate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!label.trim()) return;
    setError(null);
    setBusy(true);
    try {
      await apiClient.createEventQrLink(eventId, {
        linkType: subEventId ? 'sub_event_guest_qr' : 'event_guest_qr',
        subEventId: subEventId || undefined,
        label: label.trim(),
      });
      setLabel('Entrance Desk QR');
      onChanged();
    } catch (err) {
      setError((err as Error).message || 'Failed to generate QR');
    } finally {
      setBusy(false);
    }
  };

  const handleDownload = async (
    link: EventAccessLinkSummary,
    asset: 'png' | 'svg' | 'poster'
  ) => {
    try {
      const blob = await apiClient.downloadQrAssetBlob(eventId, link.id, asset, {
        format: posterFormat,
        locale: posterLocale,
      });
      const ext = asset === 'poster' ? `-${posterFormat}-${posterLocale}.pdf` : `.${asset}`;
      triggerBlobDownload(blob, `${eventSlug}-${link.id.slice(-5)}${ext}`);
    } catch (err) {
      setError((err as Error).message || 'Failed to download QR asset');
    }
  };

  return (
    <div className="space-y-6">
      {error && (
        <div className="rounded-lg bg-red-50 px-4 py-2 text-sm text-red-700 dark:bg-red-950/50 dark:text-red-300">
          {error}
        </div>
      )}

      {canGenerate && (
        <Card className="p-5">
          <h3 className="text-sm font-semibold">Generate Opaque Event or Sub-Event QR Code</h3>
          <form onSubmit={handleGenerate} className="mt-3 grid gap-3 sm:grid-cols-3">
            <Input
              name="qrLabel"
              placeholder="QR label (e.g., Gate 1 Welcome Stand)"
              value={label}
              onChange={(e) => setLabel(e.target.value)}
            />
            <select
              value={subEventId}
              onChange={(e) => setSubEventId(e.target.value)}
              className="h-10 rounded-lg border border-slate-300 bg-white px-3 text-sm dark:border-slate-700 dark:bg-slate-950"
            >
              <option value="">Entire Event (General Guest QR)</option>
              {subEvents.map((s) => (
                <option key={s.id} value={s.id}>
                  Sub-Event: {s.title}
                </option>
              ))}
            </select>
            <Button type="submit" disabled={busy}>
              <Plus className="h-4 w-4" /> Generate QR Link
            </Button>
          </form>
        </Card>
      )}

      {canDownload && (
        <Card className="flex flex-wrap items-center gap-4 p-4 text-xs">
          <span className="font-semibold">Printable Poster Export Settings:</span>
          <label className="flex items-center gap-1.5">
            Size:
            <select
              value={posterFormat}
              onChange={(e) => setPosterFormat(e.target.value as 'a4' | 'a5')}
              className="rounded-md border border-slate-300 bg-white px-2 py-1 dark:border-slate-700 dark:bg-slate-950"
            >
              <option value="a4">A4 Portrait PDF</option>
              <option value="a5">A5 Standee PDF</option>
            </select>
          </label>
          <label className="flex items-center gap-1.5">
            Poster Language:
            <select
              value={posterLocale}
              onChange={(e) => setPosterLocale(e.target.value as 'en' | 'te' | 'hi')}
              className="rounded-md border border-slate-300 bg-white px-2 py-1 dark:border-slate-700 dark:bg-slate-950"
            >
              <option value="en">English</option>
              <option value="te">తెలుగు (Telugu)</option>
              <option value="hi">हिन्दी (Hindi)</option>
            </select>
          </label>
        </Card>
      )}

      {links.length === 0 ? (
        <Card className="p-8 text-center text-sm text-slate-500">
          No QR codes generated for this event yet.
        </Card>
      ) : (
        <div className="grid gap-4 lg:grid-cols-2">
          {links.map((link) => (
            <Card key={link.id} className="flex flex-col gap-4 p-5 sm:flex-row">
              {canDownload && <QrPreviewImage eventId={eventId} link={link} />}
              <div className="flex-1 space-y-2.5">
                <div className="flex flex-wrap items-center gap-2">
                  <Badge
                    tone={
                      link.status === 'active'
                        ? 'success'
                        : link.status === 'revoked'
                          ? 'danger'
                          : 'warning'
                    }
                  >
                    {link.status.toUpperCase()}
                  </Badge>
                  {link.subEventTitle && <Badge tone="info">{link.subEventTitle}</Badge>}
                  <span className="text-xs text-slate-500">{link.scanCount} scans</span>
                </div>
                <div>
                  <div className="font-semibold">{link.label}</div>
                  <div className="mt-0.5 break-all font-mono text-[11px] text-slate-500">
                    {link.targetUrl}
                  </div>
                </div>

                <div className="flex flex-wrap gap-2 pt-1">
                  <Link
                    to={`/e/${link.token}`}
                    target="_blank"
                    className="inline-flex h-8 items-center gap-1 rounded-lg border border-slate-300 px-2.5 text-xs font-medium hover:bg-slate-50 dark:border-slate-700 dark:hover:bg-slate-800"
                  >
                    <ExternalLink className="h-3.5 w-3.5" /> Public Page
                  </Link>
                  {canDownload && (
                    <>
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        onClick={() => void handleDownload(link, 'png')}
                      >
                        <Download className="h-3.5 w-3.5" /> PNG
                      </Button>
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        onClick={() => void handleDownload(link, 'svg')}
                      >
                        <Download className="h-3.5 w-3.5" /> SVG
                      </Button>
                      <Button
                        type="button"
                        size="sm"
                        variant="secondary"
                        onClick={() => void handleDownload(link, 'poster')}
                      >
                        <FileText className="h-3.5 w-3.5" /> PDF ({posterFormat.toUpperCase()})
                      </Button>
                    </>
                  )}
                  {canRevoke && link.status === 'active' && (
                    <>
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        onClick={async () => {
                          await apiClient.regenerateEventQrLink(eventId, link.id);
                          onChanged();
                        }}
                      >
                        <RefreshCw className="h-3.5 w-3.5" /> Regenerate
                      </Button>
                      <Button
                        type="button"
                        size="sm"
                        variant="danger"
                        onClick={async () => {
                          await apiClient.revokeEventQrLink(eventId, link.id, 'Revoked via dashboard');
                          onChanged();
                        }}
                      >
                        <ShieldOff className="h-3.5 w-3.5" /> Revoke
                      </Button>
                    </>
                  )}
                </div>
              </div>
            </Card>
          ))}
        </div>
      )}
    </div>
  );
}
