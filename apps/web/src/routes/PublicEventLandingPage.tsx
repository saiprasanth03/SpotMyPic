import React from 'react';
import { useParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { AlertTriangle, Calendar, Camera, Globe, MapPin, ShieldAlert } from 'lucide-react';
import { Badge, Card } from '@spotmypic/ui';
import { apiClient } from '../services/api';
import { EVENT_STATUS_TONES, formatEventCategory } from '../studio/eventHelpers';

export function PublicEventLandingPage() {
  const { token } = useParams<{ token: string }>();
  const { t, i18n } = useTranslation();

  const query = useQuery({
    queryKey: ['public-event', token],
    queryFn: () => apiClient.getPublicEventByToken(token || ''),
    enabled: Boolean(token),
  });

  const data = query.data;
  const primaryColor =
    data?.brandingConfig?.primaryColor || data?.studioBranding?.primaryColor || '#0F172A';
  const accentColor =
    data?.brandingConfig?.accentColor || data?.studioBranding?.accentColor || '#D97706';

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900 dark:bg-slate-950 dark:text-slate-100">
      <header
        className="px-4 py-4 text-white shadow-sm"
        style={{ backgroundColor: primaryColor }}
      >
        <div className="mx-auto flex max-w-4xl items-center justify-between gap-3">
          <div>
            <div className="text-xs uppercase tracking-wider opacity-80">
              {data?.studioName || data?.platformName || 'LuminaSync'}
            </div>
            <div className="text-sm font-semibold">{t('publicEvent.badge')}</div>
          </div>
          <div className="flex items-center gap-2">
            <Globe className="h-4 w-4 opacity-80" />
            <select
              aria-label={t('app.language')}
              value={i18n.language}
              onChange={(e) => {
                void i18n.changeLanguage(e.target.value);
                window.localStorage.setItem('smp_lang', e.target.value);
              }}
              className="rounded-md bg-white/15 px-2 py-1 text-xs text-white focus:outline-none"
            >
              <option value="en" className="text-slate-900">English</option>
              <option value="te" className="text-slate-900">తెలుగు</option>
              <option value="hi" className="text-slate-900">हिन्दी</option>
            </select>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-3xl px-4 py-8">
        {query.isLoading ? (
          <Card className="p-8 text-center text-sm text-slate-500">{t('app.loading')}</Card>
        ) : !data || data.linkStatus !== 'valid' ? (
          <Card className="p-8 text-center">
            <ShieldAlert className="mx-auto h-10 w-10 text-amber-500" />
            <h1 className="mt-3 text-xl font-bold">{t('publicEvent.invalidTitle')}</h1>
            <p className="mt-2 text-sm text-slate-600 dark:text-slate-300">
              {data?.linkStatus === 'revoked'
                ? t('publicEvent.revokedMsg')
                : data?.linkStatus === 'expired'
                  ? t('publicEvent.expiredMsg')
                  : data?.linkStatus === 'studio_suspended'
                    ? t('publicEvent.suspendedMsg')
                    : t('publicEvent.notFoundMsg')}
            </p>
            {data?.eventTitle && (
              <p className="mt-2 text-xs text-slate-400">Event reference: {data.eventTitle}</p>
            )}
          </Card>
        ) : (
          <Card className="overflow-hidden">
            <div className="h-2 w-full" style={{ backgroundColor: accentColor }} />
            <div className="space-y-6 p-6 sm:p-8">
              <div className="flex flex-wrap items-center gap-2">
                {data.eventStatus && (
                  <Badge tone={EVENT_STATUS_TONES[data.eventStatus]}>
                    {data.eventStatus.toUpperCase()}
                  </Badge>
                )}
                {data.eventType && (
                  <Badge tone="neutral">
                    {formatEventCategory(data.eventType, data.customEventTypeLabel)}
                  </Badge>
                )}
              </div>

              <div>
                <h1 className="text-2xl font-bold tracking-tight sm:text-3xl">
                  {data.eventTitle}
                </h1>
                {data.brandingConfig?.welcomeMessage && (
                  <p className="mt-2 text-base text-slate-600 dark:text-slate-300">
                    {data.brandingConfig.welcomeMessage}
                  </p>
                )}
                {data.description && (
                  <p className="mt-2 text-sm text-slate-500">{data.description}</p>
                )}
              </div>

              {data.subEvent && (
                <div className="rounded-xl border border-amber-200 bg-amber-50/70 p-4 dark:border-amber-900/40 dark:bg-amber-950/30">
                  <div className="text-xs font-semibold uppercase tracking-wide text-amber-700 dark:text-amber-300">
                    Sub-Event / Function
                  </div>
                  <div className="mt-1 text-base font-semibold">{data.subEvent.title}</div>
                  {data.subEvent.location && (
                    <div className="text-xs text-slate-600 dark:text-slate-300">
                      {data.subEvent.location}
                    </div>
                  )}
                </div>
              )}

              <div className="grid gap-3 rounded-xl bg-slate-50 p-4 text-sm dark:bg-slate-800/60 sm:grid-cols-2">
                {data.startAt && (
                  <div className="flex items-start gap-2.5">
                    <Calendar className="mt-0.5 h-4 w-4 text-slate-500" />
                    <div>
                      <div className="font-medium">Event Schedule</div>
                      <div className="text-xs text-slate-500">
                        {new Date(data.startAt).toLocaleString()} –{' '}
                        {data.endAt ? new Date(data.endAt).toLocaleString() : ''}
                      </div>
                    </div>
                  </div>
                )}
                {(data.venueName || data.city) && (
                  <div className="flex items-start gap-2.5">
                    <MapPin className="mt-0.5 h-4 w-4 text-slate-500" />
                    <div>
                      <div className="font-medium">Location</div>
                      <div className="text-xs text-slate-500">
                        {[data.venueName, data.city].filter(Boolean).join(', ')}
                      </div>
                    </div>
                  </div>
                )}
              </div>

              {data.hostsDisplayNames && data.hostsDisplayNames.length > 0 && (
                <div className="text-sm text-slate-600 dark:text-slate-300">
                  <span className="font-medium">Hosted by: </span>
                  {data.hostsDisplayNames.join(', ')}
                  {data.brandingConfig?.hostSignature && ` — ${data.brandingConfig.hostSignature}`}
                </div>
              )}

              <div className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-700 dark:bg-slate-950">
                <div className="flex items-start gap-3">
                  <Camera className="mt-0.5 h-5 w-5 text-amber-600" />
                  <div className="space-y-1.5">
                    <h2 className="text-sm font-semibold">Guest Photo Discovery & Downloads</h2>
                    <p className="text-xs text-slate-600 dark:text-slate-300">
                      {data.accessCapabilities?.statusNotice || t('publicEvent.upcomingNotice')}
                    </p>
                    <p className="text-[11px] text-slate-400">
                      Access Mode: {data.accessCapabilities?.guestAccessMode ?? 'hybrid'} · OTP Verification:{' '}
                      {data.accessCapabilities?.otpLoginPlannedPhase ?? 'Phase 7'} · AI Photo Discovery:{' '}
                      {data.accessCapabilities?.aiDiscoveryPlannedPhase ?? 'Phases 7-8'}
                    </p>
                  </div>
                </div>
              </div>

              {data.brandingConfig?.customFooterNote && (
                <p className="text-center text-xs text-slate-400">
                  {data.brandingConfig.customFooterNote}
                </p>
              )}
              <div className="flex items-center justify-center gap-1.5 text-xs text-slate-400">
                <AlertTriangle className="h-3.5 w-3.5" />
                Powered by {data.platformName}
              </div>
            </div>
          </Card>
        )}
      </main>
    </div>
  );
}
