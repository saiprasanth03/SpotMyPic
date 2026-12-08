import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { useTranslation } from 'react-i18next';
import { Building2, CheckCircle2, Laptop, PauseCircle, Pencil, Plus } from 'lucide-react';
import { z } from 'zod';
import { createStudioSchema } from '@spotmypic/validation';
import type { StudioSummary } from '@spotmypic/shared-types';
import { Badge, Button, Card, Input } from '@spotmypic/ui';
import { ApiClientError } from '@spotmypic/sdk';
import { apiClient as client } from '../services/api';

const createStudioFormSchema = createStudioSchema.extend({
  storageGb: z.coerce.number().int().min(1).max(10000).default(10),
  maxEvents: z.coerce.number().int().min(1).max(10000).default(25),
  maxTeamMembers: z.coerce.number().int().min(1).max(1000).default(15),
  maxDevices: z.coerce.number().int().min(1).max(500).default(10),
});

type CreateStudioFormValues = z.infer<typeof createStudioFormSchema>;

const editStudioFormSchema = z.object({
  name: z.string().trim().min(2).max(120),
  storageGb: z.coerce.number().int().min(1).max(10000),
  maxEvents: z.coerce.number().int().min(1).max(10000),
  maxTeamMembers: z.coerce.number().int().min(1).max(1000),
  maxDevices: z.coerce.number().int().min(1).max(500),
});

type EditStudioFormValues = z.infer<typeof editStudioFormSchema>;

const BYTES_PER_GB = 1024 * 1024 * 1024;

export function MasterAdminDashboard() {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const [showCreate, setShowCreate] = useState(false);
  const [editingStudio, setEditingStudio] = useState<StudioSummary | null>(null);
  const [serverError, setServerError] = useState<string | null>(null);

  const studiosQuery = useQuery({
    queryKey: ['admin-studios'],
    queryFn: () => client.listStudios({ page: 1, limit: 50 }),
  });

  const devicesSummaryQuery = useQuery({
    queryKey: ['admin-devices-summary'],
    queryFn: () => client.adminGetDeviceSummary(),
  });

  const {
    register,
    handleSubmit,
    reset,
    formState: { errors },
  } = useForm<CreateStudioFormValues>({
    resolver: zodResolver(createStudioFormSchema),
    defaultValues: {
      storageGb: 10,
      maxEvents: 25,
      maxTeamMembers: 15,
      maxDevices: 10,
    },
  });

  const editForm = useForm<EditStudioFormValues>({
    resolver: zodResolver(editStudioFormSchema),
  });

  const createMutation = useMutation({
    mutationFn: (values: CreateStudioFormValues) =>
      client.createStudio({
        name: values.name,
        slug: values.slug,
        ownerName: values.ownerName,
        ownerEmail: values.ownerEmail,
        ownerTemporaryPassword: values.ownerTemporaryPassword,
        quotas: {
          maxStorageBytes: values.storageGb * BYTES_PER_GB,
          maxEvents: values.maxEvents,
          maxTeamMembers: values.maxTeamMembers,
          maxDevices: values.maxDevices,
        },
      }),
    onSuccess: () => {
      setServerError(null);
      setShowCreate(false);
      reset();
      void queryClient.invalidateQueries({ queryKey: ['admin-studios'] });
    },
    onError: (err) => {
      setServerError(err instanceof ApiClientError ? err.message : 'Failed to create studio');
    },
  });

  const updateMutation = useMutation({
    mutationFn: ({ id, values }: { id: string; values: EditStudioFormValues }) =>
      client.updateStudio(id, {
        name: values.name,
        quotas: {
          maxStorageBytes: values.storageGb * BYTES_PER_GB,
          maxEvents: values.maxEvents,
          maxTeamMembers: values.maxTeamMembers,
          maxDevices: values.maxDevices,
        },
      }),
    onSuccess: () => {
      setServerError(null);
      setEditingStudio(null);
      void queryClient.invalidateQueries({ queryKey: ['admin-studios'] });
    },
    onError: (err) => {
      setServerError(err instanceof ApiClientError ? err.message : 'Failed to update studio');
    },
  });

  const toggleStatusMutation = useMutation({
    mutationFn: ({ id, action }: { id: string; action: 'suspend' | 'activate' }) =>
      action === 'suspend' ? client.suspendStudio(id) : client.activateStudio(id),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['admin-studios'] });
    },
  });

  const openEdit = (studio: StudioSummary) => {
    setServerError(null);
    setShowCreate(false);
    setEditingStudio(studio);
    editForm.reset({
      name: studio.name,
      storageGb: Math.max(1, Math.round(studio.quotas.maxStorageBytes / BYTES_PER_GB)),
      maxEvents: studio.quotas.maxEvents,
      maxTeamMembers: studio.quotas.maxTeamMembers,
      maxDevices: studio.quotas.maxDevices,
    });
  };

  const studios = studiosQuery.data?.items ?? [];
  const activeCount = studios.filter((s) => s.status === 'active').length;
  const suspendedCount = studios.filter((s) => s.status === 'suspended').length;

  return (
    <div className="mx-auto w-full min-w-0 max-w-6xl space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">{t('admin.title')}</h1>
          <p className="text-sm text-slate-500 dark:text-slate-400">{t('admin.subtitle')}</p>
        </div>
        <Button
          onClick={() => {
            setEditingStudio(null);
            setServerError(null);
            setShowCreate((v) => !v);
          }}
        >
          <Plus className="h-4 w-4" />
          <span>{t('admin.onboardStudio')}</span>
        </Button>
      </div>

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Card className="p-5">
          <div className="flex items-center justify-between">
            <span className="text-sm text-slate-500 dark:text-slate-400">
              {t('admin.totalStudios')}
            </span>
            <Building2 className="h-5 w-5 text-slate-400" />
          </div>
          <p className="mt-2 text-3xl font-bold">{studiosQuery.data?.total ?? 0}</p>
        </Card>
        <Card className="p-5">
          <div className="flex items-center justify-between">
            <span className="text-sm text-slate-500 dark:text-slate-400">
              {t('admin.activeStudios')}
            </span>
            <CheckCircle2 className="h-5 w-5 text-emerald-500" />
          </div>
          <p className="mt-2 text-3xl font-bold">{activeCount}</p>
        </Card>
        <Card className="p-5">
          <div className="flex items-center justify-between">
            <span className="text-sm text-slate-500 dark:text-slate-400">
              {t('admin.suspendedStudios')}
            </span>
            <PauseCircle className="h-5 w-5 text-amber-500" />
          </div>
          <p className="mt-2 text-3xl font-bold">{suspendedCount}</p>
        </Card>
        <Card className="p-5">
          <div className="flex items-center justify-between">
            <span className="text-sm text-slate-500 dark:text-slate-400">
              Desktop Sync Devices
            </span>
            <Laptop className="h-5 w-5 text-amber-500" />
          </div>
          <p className="mt-2 text-3xl font-bold">
            {devicesSummaryQuery.data?.onlineDevices ?? 0}{' '}
            <span className="text-sm font-normal text-slate-400">
              / {devicesSummaryQuery.data?.totalDevices ?? 0} total
            </span>
          </p>
          <p className="mt-1 text-xs text-slate-400">
            {devicesSummaryQuery.data?.revokedDevices ?? 0} revoked ·{' '}
            {devicesSummaryQuery.data?.totalPendingUploads ?? 0} queued
          </p>
        </Card>
      </div>

      {showCreate && (
        <Card className="p-6">
          <h2 className="mb-4 text-lg font-semibold">{t('admin.onboardStudio')}</h2>
          {serverError && (
            <div className="mb-4 rounded-lg bg-red-50 p-3 text-sm text-red-700 dark:bg-red-950/40 dark:text-red-300">
              {serverError}
            </div>
          )}
          <form
            onSubmit={handleSubmit((data) => createMutation.mutate(data))}
            className="grid gap-4 sm:grid-cols-2"
          >
            <Input
              label={t('admin.studioName')}
              placeholder="Aurelia Weddings"
              error={errors.name?.message}
              {...register('name')}
            />
            <Input
              label={t('admin.studioSlug')}
              placeholder="aurelia-weddings"
              error={errors.slug?.message}
              {...register('slug')}
            />
            <Input
              label={t('admin.ownerName')}
              placeholder="Priya Sharma"
              error={errors.ownerName?.message}
              {...register('ownerName')}
            />
            <Input
              label={t('admin.ownerEmail')}
              type="email"
              placeholder="owner@aurelia.studio"
              error={errors.ownerEmail?.message}
              {...register('ownerEmail')}
            />
            <Input
              label={t('admin.ownerPassword')}
              type="password"
              placeholder="Minimum 10 characters"
              error={errors.ownerTemporaryPassword?.message}
              {...register('ownerTemporaryPassword')}
            />
            <Input
              label={t('admin.storageGb')}
              type="number"
              error={errors.storageGb?.message}
              {...register('storageGb')}
            />
            <Input
              label={t('admin.maxEvents')}
              type="number"
              error={errors.maxEvents?.message}
              {...register('maxEvents')}
            />
            <Input
              label={t('admin.maxTeamMembers')}
              type="number"
              error={errors.maxTeamMembers?.message}
              {...register('maxTeamMembers')}
            />
            <Input
              label={t('admin.maxDevices')}
              type="number"
              error={errors.maxDevices?.message}
              {...register('maxDevices')}
            />
            <div className="flex items-end justify-end gap-2">
              <Button variant="outline" onClick={() => setShowCreate(false)}>
                {t('app.cancel')}
              </Button>
              <Button type="submit" disabled={createMutation.isPending}>
                {createMutation.isPending ? t('admin.creatingStudio') : t('admin.createStudio')}
              </Button>
            </div>
          </form>
        </Card>
      )}

      {editingStudio && (
        <Card className="p-6">
          <h2 className="mb-4 text-lg font-semibold">
            {t('admin.editStudio')} — {editingStudio.slug}
          </h2>
          {serverError && (
            <div className="mb-4 rounded-lg bg-red-50 p-3 text-sm text-red-700 dark:bg-red-950/40 dark:text-red-300">
              {serverError}
            </div>
          )}
          <form
            onSubmit={editForm.handleSubmit((values) =>
              updateMutation.mutate({ id: editingStudio.id, values })
            )}
            className="grid gap-4 sm:grid-cols-2"
          >
            <Input
              label={t('admin.studioName')}
              error={editForm.formState.errors.name?.message}
              {...editForm.register('name')}
            />
            <Input
              label={t('admin.storageGb')}
              type="number"
              error={editForm.formState.errors.storageGb?.message}
              {...editForm.register('storageGb')}
            />
            <Input
              label={t('admin.maxEvents')}
              type="number"
              error={editForm.formState.errors.maxEvents?.message}
              {...editForm.register('maxEvents')}
            />
            <Input
              label={t('admin.maxTeamMembers')}
              type="number"
              error={editForm.formState.errors.maxTeamMembers?.message}
              {...editForm.register('maxTeamMembers')}
            />
            <Input
              label={t('admin.maxDevices')}
              type="number"
              error={editForm.formState.errors.maxDevices?.message}
              {...editForm.register('maxDevices')}
            />
            <div className="flex items-end justify-end gap-2">
              <Button variant="outline" onClick={() => setEditingStudio(null)}>
                {t('app.cancel')}
              </Button>
              <Button type="submit" disabled={updateMutation.isPending}>
                {updateMutation.isPending ? t('app.saving') : t('app.save')}
              </Button>
            </div>
          </form>
        </Card>
      )}

      <Card className="min-w-0 overflow-hidden">
        {studiosQuery.isLoading ? (
          <div className="p-8 text-center text-sm text-slate-500">{t('app.loading')}</div>
        ) : studiosQuery.error ? (
          <div className="p-8 text-center text-sm text-red-600">
            {(studiosQuery.error as Error).message}
          </div>
        ) : studios.length === 0 ? (
          <div className="p-8 text-center text-sm text-slate-500">{t('admin.emptyStudios')}</div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-slate-200 bg-slate-50 text-xs uppercase text-slate-500 dark:border-slate-800 dark:bg-slate-900/50">
                <tr>
                  <th className="px-4 py-3">{t('admin.colStudio')}</th>
                  <th className="px-4 py-3">{t('admin.colSlug')}</th>
                  <th className="px-4 py-3">{t('admin.colOwner')}</th>
                  <th className="px-4 py-3">{t('admin.colQuotas')}</th>
                  <th className="px-4 py-3">{t('admin.colStatus')}</th>
                  <th className="px-4 py-3 text-right">{t('admin.colActions')}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                {studios.map((studio) => {
                  const storageGb = Math.round(studio.quotas.maxStorageBytes / BYTES_PER_GB);
                  return (
                    <tr key={studio.id}>
                      <td className="px-4 py-3 font-medium">{studio.name}</td>
                      <td className="px-4 py-3 font-mono text-xs text-slate-500">{studio.slug}</td>
                      <td className="px-4 py-3 text-slate-600 dark:text-slate-300">
                        {studio.ownerName} ({studio.ownerEmail})
                      </td>
                      <td className="px-4 py-3 text-xs text-slate-500 dark:text-slate-400">
                        {storageGb} GB / {studio.quotas.maxEvents} ev / {studio.quotas.maxTeamMembers} team
                      </td>
                      <td className="px-4 py-3">
                        <Badge tone={studio.status === 'active' ? 'success' : 'warning'}>
                          {studio.status}
                        </Badge>
                      </td>
                      <td className="px-4 py-3 text-right">
                        <div className="inline-flex items-center gap-2">
                          <Button variant="ghost" size="sm" onClick={() => openEdit(studio)}>
                            <Pencil className="h-3.5 w-3.5" />
                            <span>{t('admin.edit')}</span>
                          </Button>
                          {studio.status === 'active' ? (
                            <Button
                              variant="outline"
                              size="sm"
                              disabled={toggleStatusMutation.isPending}
                              onClick={() =>
                                toggleStatusMutation.mutate({ id: studio.id, action: 'suspend' })
                              }
                            >
                              {t('admin.suspend')}
                            </Button>
                          ) : (
                            <Button
                              variant="primary"
                              size="sm"
                              disabled={toggleStatusMutation.isPending}
                              onClick={() =>
                                toggleStatusMutation.mutate({ id: studio.id, action: 'activate' })
                              }
                            >
                              {t('admin.activate')}
                            </Button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </Card>
    </div>
  );
}
