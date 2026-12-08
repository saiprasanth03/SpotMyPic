import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { HardDrive, Layers, MonitorSmartphone, Users } from 'lucide-react';
import { STUDIO_PERMISSIONS } from '@spotmypic/permissions';
import { Badge, Button, Card } from '@spotmypic/ui';
import { useAuth } from '../hooks/useAuth';
import { apiClient } from '../services/api';
import { formatBytes } from './eventHelpers';

export function StudioDashboard() {
  const { t } = useTranslation();
  const { actor } = useAuth();
  const perms = new Set(actor?.permissions ?? []);

  const profileQuery = useQuery({
    queryKey: ['studio-profile'],
    queryFn: () => apiClient.getStudioProfile(),
  });

  const storageQuery = useQuery({
    queryKey: ['studio-storage-usage'],
    queryFn: () => apiClient.getStudioStorageUsage(),
  });

  if (profileQuery.isLoading) {
    return (
      <div className="mx-auto max-w-5xl space-y-6">
        <div className="h-10 w-64 animate-pulse rounded-lg bg-slate-200 dark:bg-slate-800" />
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {[1, 2, 3, 4].map((i) => (
            <div key={i} className="h-28 animate-pulse rounded-xl bg-slate-200 dark:bg-slate-800" />
          ))}
        </div>
      </div>
    );
  }

  if (profileQuery.error || !profileQuery.data) {
    return (
      <Card className="p-6 text-sm text-red-600">
        {(profileQuery.error as Error)?.message || 'Unable to load studio workspace'}
      </Card>
    );
  }

  const { studio, quotas, teamUsage } = profileQuery.data;
  const gbLimit = quotas ? Math.round((quotas.maxStorageBytes ?? 0) / (1024 * 1024 * 1024)) : 0;

  return (
    <div className="mx-auto w-full min-w-0 max-w-5xl space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">{studio.name}</h1>
          <p className="text-sm text-slate-500 dark:text-slate-400">{t('studio.subtitle')}</p>
        </div>
        <div className="flex items-center gap-2">
          <Badge tone={studio.status === 'active' ? 'success' : 'warning'}>{studio.status}</Badge>
          {perms.has(STUDIO_PERMISSIONS.TEAM_READ) && (
            <Link to="/studio/team">
              <Button variant="outline" size="sm">
                <Users className="h-4 w-4" />
                <span>{t('nav.team')}</span>
              </Button>
            </Link>
          )}
        </div>
      </div>

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Card className="p-5">
          <div className="flex items-center justify-between text-slate-500">
            <span className="text-xs font-medium uppercase">{t('studio.storageLimit')}</span>
            <HardDrive className="h-4 w-4" />
          </div>
          <p className="mt-2 text-2xl font-bold">
            {storageQuery.data
              ? `${formatBytes(storageQuery.data.usedStorageBytes)} / ${gbLimit} GB`
              : `${gbLimit} GB`}
          </p>
        </Card>
        <Card className="p-5">
          <div className="flex items-center justify-between text-slate-500">
            <span className="text-xs font-medium uppercase">{t('studio.eventLimit')}</span>
            <Layers className="h-4 w-4" />
          </div>
          <p className="mt-2 text-2xl font-bold">{quotas?.maxEvents ?? 0}</p>
        </Card>
        <Card className="p-5">
          <div className="flex items-center justify-between text-slate-500">
            <span className="text-xs font-medium uppercase">{t('studio.teamLimit')}</span>
            <Users className="h-4 w-4" />
          </div>
          <p className="mt-2 text-2xl font-bold">
            {teamUsage ? `${teamUsage.occupiedSeats} / ${teamUsage.maxTeamMembers}` : quotas?.maxTeamMembers ?? 0}
          </p>
        </Card>
        <Card className="p-5">
          <div className="flex items-center justify-between text-slate-500">
            <span className="text-xs font-medium uppercase">{t('studio.deviceLimit')}</span>
            <MonitorSmartphone className="h-4 w-4" />
          </div>
          <p className="mt-2 text-2xl font-bold">{quotas?.maxDevices ?? 0}</p>
        </Card>
      </div>

      <Card className="p-6">
        <h2 className="mb-3 text-base font-semibold">{t('studio.features')}</h2>
        <div className="flex flex-wrap gap-2">
          {studio.enabledFeatures.map((feat) => (
            <Badge key={feat} tone="info">
              {feat}
            </Badge>
          ))}
        </div>
      </Card>
    </div>
  );
}
