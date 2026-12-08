import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import {
  ChevronDown,
  ChevronRight,
  Lock,
  Pencil,
  Plus,
  Search,
  Shield,
  Trash2,
  Users,
  X,
} from 'lucide-react';
import { STUDIO_PERMISSIONS } from '@spotmypic/permissions';
import type { PermissionMetadata, StudioRoleSummary } from '@spotmypic/shared-types';
import { ApiClientError } from '@spotmypic/sdk';
import { Badge, Button, Card, Input } from '@spotmypic/ui';
import { useAuth } from '../hooks/useAuth';
import { apiClient } from '../services/api';

export function StudioRolesPage() {
  const { t } = useTranslation();
  const { actor, refreshActor } = useAuth();
  const queryClient = useQueryClient();
  const actorPerms = new Set(actor?.permissions ?? []);

  const [search, setSearch] = useState('');
  const [typeFilter, setTypeFilter] = useState<'all' | 'system' | 'custom'>('all');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const [roleDialogMode, setRoleDialogMode] = useState<'create' | 'edit' | null>(null);
  const [editingRole, setEditingRole] = useState<StudioRoleSummary | null>(null);
  const [roleName, setRoleName] = useState('');
  const [roleDescription, setRoleDescription] = useState('');
  const [cloneFromRoleId, setCloneFromRoleId] = useState('');
  const [requiresEventAssignment, setRequiresEventAssignment] = useState(false);
  const [selectedPermissions, setSelectedPermissions] = useState<string[]>([]);
  const [openCategories, setOpenCategories] = useState<Record<string, boolean>>({
    studio: true,
    team: true,
    roles: true,
  });

  const [inspectRoleId, setInspectRoleId] = useState<string | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<StudioRoleSummary | null>(null);

  const rolesQuery = useQuery({
    queryKey: ['studio-roles', search, typeFilter],
    queryFn: () => apiClient.listRoles({ search: search || undefined, type: typeFilter }),
  });

  const permissionsQuery = useQuery({
    queryKey: ['studio-permissions-catalog'],
    queryFn: () => apiClient.getPermissionsCatalog(),
  });

  const inspectRoleQuery = useQuery({
    queryKey: ['studio-role-detail', inspectRoleId],
    queryFn: () => apiClient.getRole(inspectRoleId!),
    enabled: Boolean(inspectRoleId),
  });

  const invalidateRoles = () => {
    void queryClient.invalidateQueries({ queryKey: ['studio-roles'] });
    void queryClient.invalidateQueries({ queryKey: ['studio-roles-list'] });
    void queryClient.invalidateQueries({ queryKey: ['studio-team'] });
  };

  const createMutation = useMutation({
    mutationFn: () =>
      apiClient.createRole({
        name: roleName,
        description: roleDescription || undefined,
        requiresEventAssignment,
        cloneFromRoleId: cloneFromRoleId || undefined,
        permissions: selectedPermissions,
      }),
    onSuccess: () => {
      setErrorMsg(null);
      setRoleDialogMode(null);
      invalidateRoles();
    },
    onError: (err) => {
      setErrorMsg(err instanceof ApiClientError ? err.message : 'Failed to create role');
    },
  });

  const updateMutation = useMutation({
    mutationFn: () =>
      apiClient.updateRole(editingRole!.id, {
        name: roleName,
        description: roleDescription,
        requiresEventAssignment,
        permissions: selectedPermissions,
      }),
    onSuccess: () => {
      setErrorMsg(null);
      setRoleDialogMode(null);
      setEditingRole(null);
      invalidateRoles();
      void refreshActor();
    },
    onError: (err) => {
      setErrorMsg(err instanceof ApiClientError ? err.message : 'Failed to update role');
    },
  });

  const deleteMutation = useMutation({
    mutationFn: (roleId: string) => apiClient.deleteRole(roleId),
    onSuccess: () => {
      setErrorMsg(null);
      setDeleteTarget(null);
      invalidateRoles();
    },
    onError: (err) => {
      setErrorMsg(err instanceof ApiClientError ? err.message : 'Failed to delete role');
      setDeleteTarget(null);
    },
  });

  const roles = rolesQuery.data?.roles ?? [];
  const catalog = permissionsQuery.data?.permissions ?? [];
  const categories = permissionsQuery.data?.categories ?? [];

  const groupedPermissions = categories.reduce<Record<string, PermissionMetadata[]>>((acc, cat) => {
    const list = catalog.filter((p) => p.category === cat);
    if (list.length > 0) acc[cat] = list;
    return acc;
  }, {});

  const openCreateDialog = () => {
    setErrorMsg(null);
    setRoleDialogMode('create');
    setEditingRole(null);
    setRoleName('');
    setRoleDescription('');
    setCloneFromRoleId('');
    setRequiresEventAssignment(false);
    setSelectedPermissions([]);
  };

  const openEditDialog = (role: StudioRoleSummary) => {
    setErrorMsg(null);
    setRoleDialogMode('edit');
    setEditingRole(role);
    setRoleName(role.name);
    setRoleDescription(role.description || '');
    setCloneFromRoleId('');
    setRequiresEventAssignment(role.requiresEventAssignment);
    setSelectedPermissions([...role.permissions]);
  };

  const handleCloneChange = (sourceId: string) => {
    setCloneFromRoleId(sourceId);
    if (!sourceId) return;
    const found = roles.find((r) => r.id === sourceId);
    if (found) {
      // Automatically filter cloned permissions to what the current actor holds
      setSelectedPermissions(found.permissions.filter((p) => actorPerms.has(p)));
      setRequiresEventAssignment(found.requiresEventAssignment);
    }
  };

  const togglePermission = (key: string) => {
    if (!actorPerms.has(key)) return;
    setSelectedPermissions((prev) =>
      prev.includes(key) ? prev.filter((k) => k !== key) : [...prev, key]
    );
  };

  const selectCategoryAll = (cat: string) => {
    const allowedKeys = (groupedPermissions[cat] ?? [])
      .map((p) => p.key)
      .filter((k) => actorPerms.has(k));
    setSelectedPermissions((prev) => [...new Set([...prev, ...allowedKeys])]);
  };

  const clearCategory = (cat: string) => {
    const catSet = new Set((groupedPermissions[cat] ?? []).map((p) => p.key));
    setSelectedPermissions((prev) => prev.filter((k) => !catSet.has(k)));
  };

  return (
    <div className="mx-auto w-full min-w-0 max-w-6xl space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">{t('roles.title')}</h1>
          <p className="text-sm text-slate-500 dark:text-slate-400">{t('roles.subtitle')}</p>
        </div>
        {actorPerms.has(STUDIO_PERMISSIONS.ROLES_CREATE) && (
          <Button onClick={openCreateDialog}>
            <Plus className="h-4 w-4" />
            <span>{t('roles.createRole')}</span>
          </Button>
        )}
      </div>

      {errorMsg && (
        <div className="rounded-xl border border-red-300 bg-red-50 p-3 text-sm text-red-700 dark:border-red-900 dark:bg-red-950/40 dark:text-red-300">
          {errorMsg}
        </div>
      )}

      {/* Search & Filter */}
      <Card className="p-4">
        <div className="grid gap-3 sm:grid-cols-2">
          <div className="relative">
            <Search className="pointer-events-none absolute left-3 top-3 h-4 w-4 text-slate-400" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder={t('roles.searchPlaceholder')}
              className="flex h-10 w-full rounded-lg border border-slate-300 bg-white pl-9 pr-3 text-sm dark:border-slate-700 dark:bg-slate-950"
            />
          </div>
          <select
            aria-label={t('roles.filterAll')}
            value={typeFilter}
            onChange={(e) => setTypeFilter(e.target.value as 'all' | 'system' | 'custom')}
            className="flex h-10 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm dark:border-slate-700 dark:bg-slate-950"
          >
            <option value="all">{t('roles.filterAll')}</option>
            <option value="system">{t('roles.filterSystem')}</option>
            <option value="custom">{t('roles.filterCustom')}</option>
          </select>
        </div>
      </Card>

      {/* Roles Grid */}
      {rolesQuery.isLoading ? (
        <div className="grid gap-4 md:grid-cols-2">
          {[1, 2, 3, 4].map((i) => (
            <div key={i} className="h-36 animate-pulse rounded-xl bg-slate-200 dark:bg-slate-800" />
          ))}
        </div>
      ) : roles.length === 0 ? (
        <Card className="p-8 text-center text-sm text-slate-500">{t('roles.emptyRoles')}</Card>
      ) : (
        <div className="grid gap-4 md:grid-cols-2">
          {roles.map((role) => (
            <Card key={role.id} className="flex flex-col justify-between p-5">
              <div className="space-y-3">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div>
                    <h2 className="text-base font-semibold">{role.name}</h2>
                    {role.description && (
                      <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                        {role.description}
                      </p>
                    )}
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {role.isProtected ? (
                      <Badge tone="neutral">
                        <Lock className="mr-1 h-3 w-3" />
                        {t('roles.protectedBadge')}
                      </Badge>
                    ) : (
                      <Badge tone="info">{t('roles.customBadge')}</Badge>
                    )}
                    {role.requiresEventAssignment && (
                      <Badge tone="warning">{t('roles.eventScopedBadge')}</Badge>
                    )}
                  </div>
                </div>

                <div className="flex flex-wrap gap-4 text-xs text-slate-600 dark:text-slate-300">
                  <span className="inline-flex items-center gap-1">
                    <Users className="h-3.5 w-3.5" />
                    {t('roles.membersCount', { count: role.assignedMemberCount })}
                  </span>
                  <span className="inline-flex items-center gap-1">
                    <Shield className="h-3.5 w-3.5" />
                    {t('roles.permissionsCount', { count: role.permissions.length })}
                  </span>
                </div>
              </div>

              <div className="mt-4 flex flex-wrap justify-end gap-2 border-t border-slate-100 pt-3 dark:border-slate-800">
                <Button variant="ghost" size="sm" onClick={() => setInspectRoleId(role.id)}>
                  <Users className="h-3.5 w-3.5" />
                  <span>{t('roles.viewMembers')}</span>
                </Button>
                {!role.isProtected && actorPerms.has(STUDIO_PERMISSIONS.ROLES_UPDATE) && (
                  <Button variant="outline" size="sm" onClick={() => openEditDialog(role)}>
                    <Pencil className="h-3.5 w-3.5" />
                    <span>{t('roles.edit')}</span>
                  </Button>
                )}
                {!role.isProtected && actorPerms.has(STUDIO_PERMISSIONS.ROLES_DELETE) && (
                  <Button variant="danger" size="sm" onClick={() => setDeleteTarget(role)}>
                    <Trash2 className="h-3.5 w-3.5" />
                    <span>{t('roles.delete')}</span>
                  </Button>
                )}
              </div>
            </Card>
          ))}
        </div>
      )}

      {/* Create / Edit Role Modal */}
      {roleDialogMode && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <Card className="flex max-h-[90vh] w-full max-w-3xl flex-col overflow-hidden">
            <div className="flex items-center justify-between border-b border-slate-200 px-6 py-4 dark:border-slate-800">
              <h2 className="text-lg font-semibold">
                {roleDialogMode === 'create' ? t('roles.createRole') : t('roles.editRole')}
              </h2>
              <Button variant="ghost" size="sm" onClick={() => setRoleDialogMode(null)}>
                <X className="h-4 w-4" />
              </Button>
            </div>

            <div className="flex-1 space-y-5 overflow-y-auto p-6">
              {errorMsg && (
                <div className="rounded-lg bg-red-50 p-3 text-sm text-red-700 dark:bg-red-950/40 dark:text-red-300">
                  {errorMsg}
                </div>
              )}

              <div className="grid gap-4 sm:grid-cols-2">
                <Input
                  label={t('roles.roleName')}
                  placeholder="Senior Photographer"
                  value={roleName}
                  onChange={(e) => setRoleName(e.target.value)}
                />
                <Input
                  label={t('roles.roleDescription')}
                  placeholder="Lead event photographer role"
                  value={roleDescription}
                  onChange={(e) => setRoleDescription(e.target.value)}
                />
              </div>

              {roleDialogMode === 'create' && (
                <div className="space-y-1.5">
                  <label
                    htmlFor="clone-role-select"
                    className="block text-sm font-medium text-slate-700 dark:text-slate-200"
                  >
                    {t('roles.cloneFrom')}
                  </label>
                  <select
                    id="clone-role-select"
                    value={cloneFromRoleId}
                    onChange={(e) => handleCloneChange(e.target.value)}
                    className="flex h-10 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm dark:border-slate-700 dark:bg-slate-950"
                  >
                    <option value="">{t('roles.noClone')}</option>
                    {roles.map((r) => (
                      <option key={r.id} value={r.id}>
                        {r.name} ({r.permissions.length})
                      </option>
                    ))}
                  </select>
                </div>
              )}

              <label className="flex items-center gap-2 text-sm">
                <input
                  type="checkbox"
                  checked={requiresEventAssignment}
                  onChange={(e) => setRequiresEventAssignment(e.target.checked)}
                  className="h-4 w-4 rounded border-slate-300"
                />
                <span>{t('roles.requiresEventAssignment')}</span>
              </label>

              <div className="flex items-center justify-between border-b border-slate-200 pb-2 dark:border-slate-800">
                <span className="text-sm font-semibold">
                  {t('roles.selectedPermissions', { count: selectedPermissions.length })}
                </span>
              </div>

              {/* Permission Category Accordion */}
              <div className="space-y-2">
                {Object.entries(groupedPermissions).map(([category, items]) => {
                  const isOpen = Boolean(openCategories[category]);
                  const selectedInCat = items.filter((i) =>
                    selectedPermissions.includes(i.key)
                  ).length;

                  return (
                    <div
                      key={category}
                      className="rounded-lg border border-slate-200 dark:border-slate-800"
                    >
                      <button
                        type="button"
                        onClick={() =>
                          setOpenCategories((prev) => ({ ...prev, [category]: !prev[category] }))
                        }
                        className="flex w-full items-center justify-between px-4 py-2.5 text-left text-sm font-medium capitalize hover:bg-slate-50 dark:hover:bg-slate-800/50"
                      >
                        <span className="flex items-center gap-2">
                          {isOpen ? (
                            <ChevronDown className="h-4 w-4" />
                          ) : (
                            <ChevronRight className="h-4 w-4" />
                          )}
                          <span>{category}</span>
                        </span>
                        <Badge tone="neutral">
                          {selectedInCat} / {items.length}
                        </Badge>
                      </button>

                      {isOpen && (
                        <div className="space-y-2 border-t border-slate-200 p-4 dark:border-slate-800">
                          <div className="mb-2 flex justify-end gap-2">
                            <Button
                              variant="ghost"
                              size="sm"
                              onClick={() => selectCategoryAll(category)}
                            >
                              {t('roles.selectAllCategory')}
                            </Button>
                            <Button
                              variant="ghost"
                              size="sm"
                              onClick={() => clearCategory(category)}
                            >
                              {t('roles.clearCategory')}
                            </Button>
                          </div>

                          <div className="grid gap-2 sm:grid-cols-2">
                            {items.map((perm) => {
                              const allowed = actorPerms.has(perm.key);
                              const checked = selectedPermissions.includes(perm.key);
                              return (
                                <label
                                  key={perm.key}
                                  className={`flex items-start gap-2.5 rounded-lg border p-2.5 text-xs ${
                                    allowed
                                      ? 'cursor-pointer border-slate-200 hover:bg-slate-50 dark:border-slate-800 dark:hover:bg-slate-800/40'
                                      : 'cursor-not-allowed border-slate-100 opacity-50 dark:border-slate-900'
                                  }`}
                                >
                                  <input
                                    type="checkbox"
                                    disabled={!allowed}
                                    checked={checked}
                                    onChange={() => togglePermission(perm.key)}
                                    className="mt-0.5 h-4 w-4 rounded"
                                  />
                                  <div className="min-w-0 flex-1 space-y-0.5">
                                    <div className="flex flex-wrap items-center gap-1.5">
                                      <code className="font-mono font-semibold">{perm.key}</code>
                                      {!perm.implemented && (
                                        <Badge tone="warning">
                                          {t('roles.futureBadge', { phase: perm.plannedPhase })}
                                        </Badge>
                                      )}
                                    </div>
                                    <p className="text-slate-500 dark:text-slate-400">
                                      {perm.description}
                                    </p>
                                  </div>
                                </label>
                              );
                            })}
                          </div>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>

            <div className="flex justify-end gap-2 border-t border-slate-200 px-6 py-4 dark:border-slate-800">
              <Button variant="outline" onClick={() => setRoleDialogMode(null)}>
                {t('app.cancel')}
              </Button>
              <Button
                disabled={
                  roleName.trim().length < 2 ||
                  createMutation.isPending ||
                  updateMutation.isPending
                }
                onClick={() =>
                  roleDialogMode === 'create' ? createMutation.mutate() : updateMutation.mutate()
                }
              >
                {createMutation.isPending || updateMutation.isPending
                  ? t('app.saving')
                  : t('app.save')}
              </Button>
            </div>
          </Card>
        </div>
      )}

      {/* View Role Members Drawer */}
      {inspectRoleId && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <Card className="w-full max-w-lg space-y-4 p-6">
            <div className="flex items-center justify-between">
              <h2 className="text-lg font-semibold">
                {t('roles.assignedMembersTitle')}
                {inspectRoleQuery.data ? ` — ${inspectRoleQuery.data.role.name}` : ''}
              </h2>
              <Button variant="ghost" size="sm" onClick={() => setInspectRoleId(null)}>
                <X className="h-4 w-4" />
              </Button>
            </div>

            {inspectRoleQuery.isLoading ? (
              <div className="text-sm text-slate-500">{t('app.loading')}</div>
            ) : inspectRoleQuery.data && inspectRoleQuery.data.assignedMembers.length === 0 ? (
              <p className="text-sm text-slate-500">{t('roles.noAssignedMembers')}</p>
            ) : (
              <div className="max-h-72 space-y-2 overflow-y-auto">
                {inspectRoleQuery.data?.assignedMembers.map((m) => (
                  <div
                    key={m.id}
                    className="flex items-center justify-between rounded-lg border border-slate-200 px-3 py-2 text-sm dark:border-slate-800"
                  >
                    <div>
                      <div className="font-medium">{m.name}</div>
                      <div className="text-xs text-slate-500">{m.email}</div>
                    </div>
                    <Badge tone={m.status === 'active' ? 'success' : 'warning'}>{m.status}</Badge>
                  </div>
                ))}
              </div>
            )}
          </Card>
        </div>
      )}

      {/* Delete Role Confirmation */}
      {deleteTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <Card className="w-full max-w-md space-y-4 p-6">
            <h2 className="text-lg font-semibold">
              {t('roles.confirmDeleteTitle')} — {deleteTarget.name}
            </h2>
            <p className="text-sm text-slate-600 dark:text-slate-300">
              {t('roles.confirmDeleteBody')}
            </p>
            <div className="flex justify-end gap-2">
              <Button variant="outline" onClick={() => setDeleteTarget(null)}>
                {t('app.cancel')}
              </Button>
              <Button
                variant="danger"
                disabled={deleteMutation.isPending}
                onClick={() => deleteMutation.mutate(deleteTarget.id)}
              >
                {t('roles.delete')}
              </Button>
            </div>
          </Card>
        </div>
      )}
    </div>
  );
}
