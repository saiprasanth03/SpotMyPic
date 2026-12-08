import { useState, type FormEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { Lock, Laptop, ShieldCheck, AlertTriangle } from 'lucide-react';
import type { DeviceStudioChoice } from '@spotmypic/shared-types';
import type { DesktopSnapshotDto } from '../types';

export function LoginPairingPage({
  snap,
  onPaired,
}: {
  snap: DesktopSnapshotDto;
  onPaired: () => Promise<void>;
}) {
  const { t } = useTranslation();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [deviceName, setDeviceName] = useState('Studio Tethering Workstation');
  const [studioChoices, setStudioChoices] = useState<DeviceStudioChoice[] | null>(null);
  const [selectedStudioId, setSelectedStudioId] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      const res = await window.luminaDesktop.pairDevice({
        email,
        password,
        deviceName,
        studioId: selectedStudioId || undefined,
      });
      if (res.requiresStudioSelection && res.studios) {
        setStudioChoices(res.studios);
        if (res.studios[0]) setSelectedStudioId(res.studios[0].studioId);
        return;
      }
      await onPaired();
    } catch (err) {
      setError((err as Error).message || 'Authentication failed');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen flex items-center justify-center bg-slate-100 dark:bg-slate-950 p-6">
      <div className="w-full max-w-md rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-xl p-7">
        <div className="flex items-center gap-3 mb-4">
          <div className="w-11 h-11 rounded-xl bg-amber-500/15 text-amber-500 flex items-center justify-center">
            <Laptop className="w-6 h-6" />
          </div>
          <div>
            <h1 className="text-xl font-bold text-slate-900 dark:text-white">{t('pairing.title')}</h1>
            <p className="text-xs text-slate-500 dark:text-slate-400">{t('appTitle')}</p>
          </div>
        </div>

        <p className="text-sm text-slate-600 dark:text-slate-300 mb-4">{t('pairing.subtitle')}</p>

        {snap.revokedReason && (
          <div className="mb-4 rounded-xl bg-red-500/10 border border-red-500/30 p-3 flex items-start gap-2.5 text-sm text-red-600 dark:text-red-400">
            <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
            <div>
              <div className="font-semibold">Device Authorization Revoked</div>
              <div className="text-xs">{snap.revokedReason}</div>
            </div>
          </div>
        )}

        {error && (
          <div className="mb-4 rounded-xl bg-red-500/10 border border-red-500/30 px-3.5 py-2.5 text-sm text-red-600 dark:text-red-400">
            {error}
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
              {t('pairing.email')}
            </label>
            <input
              type="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="photographer@studio.com"
              className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3.5 py-2.5 text-sm"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
              {t('pairing.password')}
            </label>
            <input
              type="password"
              required
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3.5 py-2.5 text-sm"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
              {t('pairing.deviceName')}
            </label>
            <input
              type="text"
              required
              minLength={2}
              value={deviceName}
              onChange={(e) => setDeviceName(e.target.value)}
              className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3.5 py-2.5 text-sm"
            />
          </div>

          {studioChoices && studioChoices.length > 0 && (
            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                {t('pairing.chooseStudio')}
              </label>
              <select
                value={selectedStudioId}
                onChange={(e) => setSelectedStudioId(e.target.value)}
                className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3.5 py-2.5 text-sm"
              >
                {studioChoices.map((s) => (
                  <option key={s.studioId} value={s.studioId}>
                    {s.studioName} ({s.roleSlug})
                  </option>
                ))}
              </select>
            </div>
          )}

          <button
            type="submit"
            disabled={submitting}
            className="w-full rounded-xl bg-amber-600 hover:bg-amber-500 disabled:opacity-60 text-white font-semibold py-2.5 text-sm transition cursor-pointer"
          >
            {submitting ? 'Pairing…' : t('pairing.pairBtn')}
          </button>
        </form>

        <div className="mt-5 pt-4 border-t border-slate-200 dark:border-slate-800 space-y-2 text-xs text-slate-500 dark:text-slate-400">
          <div className="flex items-center gap-2 text-emerald-600 dark:text-emerald-400 font-medium">
            <ShieldCheck className="w-4 h-4 shrink-0" />
            <span>{t('protectionLocked')}</span>
          </div>
          <div className="flex items-center gap-2">
            <Lock className="w-3.5 h-3.5 shrink-0" />
            <span>
              {snap.osSecureStorage
                ? t('pairing.securityBadge')
                : 'Encrypted local credential vault enabled'}
            </span>
          </div>
        </div>
      </div>
    </div>
  );
}
