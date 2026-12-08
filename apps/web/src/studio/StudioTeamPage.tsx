import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  Copy,
  Eye,
  MailPlus,
  PauseCircle,
  RefreshCw,
  Search,
  Shield,
  Trash2,
  UserCheck,
  UserMinus,
  Users,
  X,
} from 'lucide-react';
import { canAssignStudioRolePermissions, STUDIO_PERMISSIONS } from '@spotmypic/permissions';
import type { TeamMemberSummary } from '@spotmypic/shared-types';
import {
  createInvitationSchema,
  updateTeamMemberSchema,
  type CreateInvitationInput,
  type UpdateTeamMemberInput,
} from '@spotmypic/validation';
import { ApiClientError } from '@spotmypic/sdk';
import { Badge, Button, Card, Input } from '@spotmypic/ui';
import { useAuth } from '../hooks/useAuth';
import { apiClient } from '../services/api';

export function StudioTeamPage() {
  const { t } = useTranslation();
  const { actor, refreshActor } = useAuth();
  const queryClient = useQueryClient();
  const perms = new Set(actor?.permissions ?? []);

  const [search, setSearch] = useState('');
  const [roleFilter, setRoleFilter] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [page, setPage] = useState(1);

  const [showInvite, setShowInvite] = useState(false);
  const [devInviteInfo, setDevInviteInfo] = useState<{ token: string; acceptUrl: string } | null>(null);
  const [copiedToken, setCopiedToken] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);

  const [selectedMemberId, setSelectedMemberId] = useState<string | null>(null);
  const [roleDialogMember, setRoleDialogMember] = useState<TeamMemberSummary | null>(null);
  const [selectedRoleId, setSelectedRoleId] = useState('');
  const [suspendTarget, setSuspendTarget] = useState<TeamMemberSummary | null>(null);
  const [removeTarget, setRemoveTarget] = useState<TeamMemberSummary | null>(null);
  const [editingProfile, setEditingProfile] = useState(false);

  const teamQuery = useQuery({
    queryKey: ['studio-team', page, search, roleFilter, statusFilter],
    queryFn: () =>
      apiClient.listTeam({
        page,
        limit: 10,
        search: search || undefined,
        roleId: roleFilter || undefined,
        status: statusFilter || undefined,
      }),
  });

  const rolesQuery = useQuery({
    queryKey: ['studio-roles-list'],
    queryFn: () => apiClient.listRoles(),
    enabled: perms.has(STUDIO_PERMISSIONS.ROLES_READ),
  });

  const memberDetailQuery = useQuery({
    queryKey: ['studio-member-detail', selectedMemberId],
    queryFn: () => apiClient.getTeamMember(selectedMemberId!),
    enabled: Boolean(selectedMemberId),
  });

  const inviteForm = useForm<CreateInvitationInput>({
    resolver: zodResolver(createInvitationSchema),
  });

  const editForm = useForm<UpdateTeamMemberInput>({
    resolver: zodResolver(updateTeamMemberSchema),
  });

  const invalidateTeam = () => {
    void queryClient.invalidateQueries({ queryKey: ['studio-team'] });
    void queryClient.invalidateQueries({ queryKey: ['studio-profile'] });
    void queryClient.invalidateQueries({ queryKey: ['studio-member-detail'] });
    void queryClient.invalidateQueries({ queryKey: ['studio-roles-list'] });
  };

  const createInviteMutation = useMutation({
    mutationFn: (input: CreateInvitationInput) => apiClient.createInvitation(input),
    onSuccess: (res) => {
      setActionError(null);
      setShowInvite(false);
      inviteForm.reset();
      if (res.devInvitation) {
        setDevInviteInfo(res.devInvitation);
      }
      invalidateTeam();
    },
    onError: (err) => {
      setActionError(err instanceof ApiClientError ? err.message : 'Failed to create invitation');
    },
  });

  const resendMutation = useMutation({
    mutationFn: (id: string) => apiClient.resendInvitation(id),
    onSuccess: (res) => {
      setActionError(null);
      if (res.devInvitation) setDevInviteInfo(res.devInvitation);
      invalidateTeam();
    },
    onError: (err) => {
      setActionError(err instanceof ApiClientError ? err.message : 'Failed to resend invitation');
    },
  });

  const revokeMutation = useMutation({
    mutationFn: (id: string) => apiClient.revokeInvitation(id),
    onSuccess: () => {
      setActionError(null);
      invalidateTeam();
    },
    onError: (err) => {
      setActionError(err instanceof ApiClientError ? err.message : 'Failed to revoke invitation');
    },
  });

  const assignRoleMutation = useMutation({
    mutationFn: ({ memberId, roleId }: { memberId: string; roleId: string }) =>
      apiClient.assignMemberRole(memberId, { roleId }),
    onSuccess: () => {
      setActionError(null);
      setRoleDialogMember(null);
      invalidateTeam();
      void refreshActor();
    },
    onError: (err) => {
      setActionError(err instanceof ApiClientError ? err.message : 'Failed to assign role');
    },
  });

  const suspendMutation = useMutation({
    mutationFn: (memberId: string) => apiClient.suspendTeamMember(memberId),
    onSuccess: () => {
      setActionError(null);
      setSuspendTarget(null);
      invalidateTeam();
    },
    onError: (err) => {
      setActionError(err instanceof ApiClientError ? err.message : 'Failed to suspend member');
    },
  });

  const activateMutation = useMutation({
    mutationFn: (memberId: string) => apiClient.activateTeamMember(memberId),
    onSuccess: () => {
      setActionError(null);
      invalidateTeam();
    },
    onError: (err) => {
      setActionError(err instanceof ApiClientError ? err.message : 'Failed to activate member');
    },
  });

  const removeMutation = useMutation({
    mutationFn: (memberId: string) => apiClient.removeTeamMember(memberId),
    onSuccess: () => {
      setActionError(null);
      setRemoveTarget(null);
      if (selectedMemberId === removeTarget?.id) setSelectedMemberId(null);
      invalidateTeam();
    },
    onError: (err) => {
      setActionError(err instanceof ApiClientError ? err.message : 'Failed to remove member');
    },
  });

  const updateProfileMutation = useMutation({
    mutationFn: ({ memberId, input }: { memberId: string; input: UpdateTeamMemberInput }) =>
      apiClient.updateTeamMember(memberId, input),
    onSuccess: () => {
      setActionError(null);
      setEditingProfile(false);
      invalidateTeam();
    },
    onError: (err) => {
      setActionError(err instanceof ApiClientError ? err.message : 'Failed to update member');
    },
  });

  const roles = rolesQuery.data?.roles ?? [];
  const assignableRoles = roles.filter(
    (r) => canAssignStudioRolePermissions(actor?.permissions ?? [], r.permissions).allowed
  );
  const data = teamQuery.data;
  const usage = data?.usage;
  const quotaReached = usage ? usage.remainingSeats <= 0 : false;
  const totalPages = data ? Math.max(1, Math.ceil(data.totalMembers / data.limit)) : 1;

  const copyDevUrl = async () => {
    if (!devInviteInfo) return;
    await navigator.clipboard.writeText(`${window.location.origin}${devInviteInfo.acceptUrl}`);
    setCopiedToken(true);
    setTimeout(() => setCopiedToken(false), 2000);
  };

  const openMemberDetail = (member: TeamMemberSummary) => {
    setSelectedMemberId(member.id);
    setEditingProfile(false);
    editForm.reset({
      name: member.name,
      phone: member.phone || '',
      avatarUrl: member.avatarUrl || '',
    });
  };

  return (
    <div className="mx-auto w-full min-w-0 max-w-6xl space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">{t('team.title')}</h1>
          <p className="text-sm text-slate-500 dark:text-slate-400">{t('team.subtitle')}</p>
        </div>

        {perms.has(STUDIO_PERMISSIONS.TEAM_INVITE) && (
          <Button
            disabled={quotaReached}
            onClick={() => {
              setActionError(null);
              setShowInvite((v) => !v);
            }}
          >
            <MailPlus className="h-4 w-4" />
            <span>{t('team.inviteMember')}</span>
          </Button>
        )}
      </div>

      {/* KPIs & Quota */}
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-5">
        <Card className="p-4">
          <div className="flex items-center justify-between text-xs text-slate-500">
            <span>{t('team.totalMembers')}</span>
            <Users className="h-4 w-4" />
          </div>
          <p className="mt-2 text-2xl font-bold">{data?.totalMembers ?? 0}</p>
        </Card>
        <Card className="p-4">
          <div className="flex items-center justify-between text-xs text-slate-500">
            <span>{t('team.activeMembers')}</span>
            <CheckCircle2 className="h-4 w-4 text-emerald-500" />
          </div>
          <p className="mt-2 text-2xl font-bold">{usage?.activeCount ?? 0}</p>
        </Card>
        <Card className="p-4">
          <div className="flex items-center justify-between text-xs text-slate-500">
            <span>{t('team.pendingInvites')}</span>
            <Clock className="h-4 w-4 text-amber-500" />
          </div>
          <p className="mt-2 text-2xl font-bold">{usage?.invitedCount ?? 0}</p>
        </Card>
        <Card className="p-4">
          <div className="flex items-center justify-between text-xs text-slate-500">
            <span>{t('team.suspendedMembers')}</span>
            <PauseCircle className="h-4 w-4 text-red-500" />
          </div>
          <p className="mt-2 text-2xl font-bold">{usage?.suspendedCount ?? 0}</p>
        </Card>
        <Card className="p-4">
          <div className="flex items-center justify-between text-xs text-slate-500">
            <span>{t('team.quotaLabel')}</span>
            <Shield className="h-4 w-4 text-sky-500" />
          </div>
          <p className="mt-2 text-2xl font-bold">
            {usage ? `${usage.occupiedSeats} / ${usage.maxTeamMembers}` : '—'}
          </p>
        </Card>
      </div>

      {quotaReached && (
        <div className="flex items-center gap-3 rounded-xl border border-amber-300 bg-amber-50 p-4 text-sm text-amber-900 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-200">
          <AlertTriangle className="h-5 w-5 shrink-0" />
          <span>{t('team.quotaReached')}</span>
        </div>
      )}

      {actionError && (
        <div className="rounded-xl border border-red-300 bg-red-50 p-3 text-sm text-red-700 dark:border-red-900 dark:bg-red-950/40 dark:text-red-300">
          {actionError}
        </div>
      )}

      {devInviteInfo && (
        <Card className="border-sky-300 bg-sky-50/70 p-4 dark:border-sky-800 dark:bg-sky-950/30">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="min-w-0 space-y-1">
              <p className="text-xs font-semibold text-sky-900 dark:text-sky-200">
                {t('team.devInviteNotice')}
              </p>
              <code className="block break-all rounded bg-white/80 px-2 py-1 text-xs text-slate-800 dark:bg-slate-900 dark:text-slate-200">
                {devInviteInfo.acceptUrl}
              </code>
            </div>
            <div className="flex items-center gap-2">
              <Button variant="outline" size="sm" onClick={() => void copyDevUrl()}>
                <Copy className="h-3.5 w-3.5" />
                <span>{copiedToken ? 'Copied' : 'Copy URL'}</span>
              </Button>
              <Link to={devInviteInfo.acceptUrl}>
                <Button size="sm">{t('team.openAcceptPage')}</Button>
              </Link>
              <Button variant="ghost" size="sm" onClick={() => setDevInviteInfo(null)}>
                <X className="h-4 w-4" />
              </Button>
            </div>
          </div>
        </Card>
      )}

      {/* Invite Member Form */}
      {showInvite && (
        <Card className="p-6">
          <h2 className="mb-4 text-lg font-semibold">{t('team.inviteMember')}</h2>
          <form
            onSubmit={inviteForm.handleSubmit((vals) => createInviteMutation.mutate(vals))}
            className="grid gap-4 sm:grid-cols-2"
          >
            <Input
              label={t('team.inviteName')}
              placeholder="Rohan Verma"
              error={inviteForm.formState.errors.name?.message}
              {...inviteForm.register('name')}
            />
            <Input
              label={t('team.inviteEmail')}
              type="email"
              placeholder="rohan@studio.test"
              error={inviteForm.formState.errors.email?.message}
              {...inviteForm.register('email')}
            />
            <Input
              label={t('team.invitePhone')}
              placeholder="+919876543210"
              error={inviteForm.formState.errors.phone?.message}
              {...inviteForm.register('phone')}
            />
            <div className="space-y-1.5">
              <label
                htmlFor="invite-role-select"
                className="block text-sm font-medium text-slate-700 dark:text-slate-200"
              >
                {t('team.inviteRole')}
              </label>
              <select
                id="invite-role-select"
                className="flex h-10 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-950"
                {...inviteForm.register('roleId')}
              >
                <option value="">Select a role...</option>
                {assignableRoles.map((r) => (
                  <option key={r.id} value={r.id}>
                    {r.name}
                  </option>
                ))}
              </select>
              {inviteForm.formState.errors.roleId && (
                <p className="text-xs text-red-600">{inviteForm.formState.errors.roleId.message}</p>
              )}
            </div>
            <div className="flex items-end justify-end gap-2 sm:col-span-2">
              <Button variant="outline" onClick={() => setShowInvite(false)}>
                {t('app.cancel')}
              </Button>
              <Button type="submit" disabled={createInviteMutation.isPending}>
                {createInviteMutation.isPending ? t('team.sendingInvite') : t('team.sendInvite')}
              </Button>
            </div>
          </form>
        </Card>
      )}

      {/* Search & Filters */}
      <Card className="p-4">
        <div className="grid gap-3 sm:grid-cols-3">
          <div className="relative">
            <Search className="pointer-events-none absolute left-3 top-3 h-4 w-4 text-slate-400" />
            <input
              type="text"
              value={search}
              onChange={(e) => {
                setSearch(e.target.value);
                setPage(1);
              }}
              placeholder={t('team.searchPlaceholder')}
              className="flex h-10 w-full rounded-lg border border-slate-300 bg-white pl-9 pr-3 text-sm dark:border-slate-700 dark:bg-slate-950"
            />
          </div>
          <select
            aria-label={t('team.colRole')}
            value={roleFilter}
            onChange={(e) => {
              setRoleFilter(e.target.value);
              setPage(1);
            }}
            className="flex h-10 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm dark:border-slate-700 dark:bg-slate-950"
          >
            <option value="">{t('team.allRoles')}</option>
            {roles.map((r) => (
              <option key={r.id} value={r.id}>
                {r.name}
              </option>
            ))}
          </select>
          <select
            aria-label={t('team.colStatus')}
            value={statusFilter}
            onChange={(e) => {
              setStatusFilter(e.target.value);
              setPage(1);
            }}
            className="flex h-10 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm dark:border-slate-700 dark:bg-slate-950"
          >
            <option value="">{t('team.allStatuses')}</option>
            <option value="active">{t('team.statusActive')}</option>
            <option value="suspended">{t('team.statusSuspended')}</option>
            <option value="removed">{t('team.statusRemoved')}</option>
          </select>
        </div>
      </Card>

      {/* Team Members Table */}
      <Card className="min-w-0 overflow-hidden">
        {teamQuery.isLoading ? (
          <div className="space-y-3 p-6">
            {[1, 2, 3].map((i) => (
              <div key={i} className="h-12 animate-pulse rounded-lg bg-slate-100 dark:bg-slate-800" />
            ))}
          </div>
        ) : teamQuery.error ? (
          <div className="p-6 text-sm text-red-600">{(teamQuery.error as Error).message}</div>
        ) : !data || data.members.length === 0 ? (
          <div className="p-8 text-center text-sm text-slate-500">{t('team.emptyMembers')}</div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-slate-200 bg-slate-50 text-xs uppercase text-slate-500 dark:border-slate-800 dark:bg-slate-900/50">
                <tr>
                  <th className="px-4 py-3">{t('team.colMember')}</th>
                  <th className="px-4 py-3">{t('team.colRole')}</th>
                  <th className="px-4 py-3">{t('team.colStatus')}</th>
                  <th className="px-4 py-3">{t('team.colLastLogin')}</th>
                  <th className="px-4 py-3 text-right">{t('team.colActions')}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                {data.members.map((member) => {
                  const isSelf = member.userId === actor?.id;
                  return (
                    <tr key={member.id}>
                      <td className="px-4 py-3">
                        <div className="font-medium">{member.name}</div>
                        <div className="text-xs text-slate-500">{member.email}</div>
                      </td>
                      <td className="px-4 py-3">
                        <Badge tone="info">{member.roleName}</Badge>
                      </td>
                      <td className="px-4 py-3">
                        <Badge
                          tone={
                            member.status === 'active'
                              ? 'success'
                              : member.status === 'suspended'
                                ? 'warning'
                                : 'danger'
                          }
                        >
                          {member.status}
                        </Badge>
                      </td>
                      <td className="px-4 py-3 text-xs text-slate-500">
                        {member.lastLoginAt
                          ? new Date(member.lastLoginAt).toLocaleString()
                          : t('team.neverLoggedIn')}
                      </td>
                      <td className="px-4 py-3 text-right">
                        <div className="inline-flex flex-wrap items-center justify-end gap-1.5">
                          <Button
                            variant="ghost"
                            size="sm"
                            onClick={() => openMemberDetail(member)}
                          >
                            <Eye className="h-3.5 w-3.5" />
                            <span>{t('team.details')}</span>
                          </Button>
                          {!isSelf &&
                            member.status !== 'removed' &&
                            perms.has(STUDIO_PERMISSIONS.TEAM_ASSIGN_ROLES) && (
                              <Button
                                variant="outline"
                                size="sm"
                                onClick={() => {
                                  setRoleDialogMember(member);
                                  setSelectedRoleId(member.roleId);
                                }}
                              >
                                {t('team.changeRole')}
                              </Button>
                            )}
                          {!isSelf &&
                            member.status === 'active' &&
                            perms.has(STUDIO_PERMISSIONS.TEAM_SUSPEND) && (
                              <Button
                                variant="outline"
                                size="sm"
                                onClick={() => setSuspendTarget(member)}
                              >
                                {t('team.suspend')}
                              </Button>
                            )}
                          {!isSelf &&
                            member.status === 'suspended' &&
                            perms.has(STUDIO_PERMISSIONS.TEAM_ACTIVATE) && (
                              <Button
                                variant="primary"
                                size="sm"
                                onClick={() => activateMutation.mutate(member.id)}
                              >
                                <UserCheck className="h-3.5 w-3.5" />
                                <span>{t('team.activate')}</span>
                              </Button>
                            )}
                          {!isSelf &&
                            member.status !== 'removed' &&
                            perms.has(STUDIO_PERMISSIONS.TEAM_REMOVE) && (
                              <Button
                                variant="danger"
                                size="sm"
                                onClick={() => setRemoveTarget(member)}
                              >
                                <UserMinus className="h-3.5 w-3.5" />
                                <span>{t('team.remove')}</span>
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

        {totalPages > 1 && (
          <div className="flex items-center justify-between border-t border-slate-200 px-4 py-3 text-xs dark:border-slate-800">
            <span>
              Page {page} / {totalPages}
            </span>
            <div className="flex gap-2">
              <Button
                variant="outline"
                size="sm"
                disabled={page <= 1}
                onClick={() => setPage((p) => p - 1)}
              >
                {t('app.previous')}
              </Button>
              <Button
                variant="outline"
                size="sm"
                disabled={page >= totalPages}
                onClick={() => setPage((p) => p + 1)}
              >
                {t('app.next')}
              </Button>
            </div>
          </div>
        )}
      </Card>

      {/* Invitations List */}
      {data && data.invitations.length > 0 && (
        <Card className="min-w-0 overflow-hidden">
          <div className="border-b border-slate-200 px-4 py-3 dark:border-slate-800">
            <h2 className="text-base font-semibold">{t('team.pendingSection')}</h2>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                {data.invitations.map((inv) => (
                  <tr key={inv.id}>
                    <td className="px-4 py-3">
                      <div className="font-medium">{inv.name}</div>
                      <div className="text-xs text-slate-500">{inv.email}</div>
                    </td>
                    <td className="px-4 py-3">
                      <Badge tone="info">{inv.roleName}</Badge>
                    </td>
                    <td className="px-4 py-3">
                      <Badge
                        tone={
                          inv.status === 'pending'
                            ? 'warning'
                            : inv.status === 'accepted'
                              ? 'success'
                              : 'danger'
                        }
                      >
                        {inv.status}
                      </Badge>
                    </td>
                    <td className="px-4 py-3 text-xs text-slate-500">
                      Expires {new Date(inv.expiresAt).toLocaleDateString()}
                    </td>
                    <td className="px-4 py-3 text-right">
                      {inv.status === 'pending' && perms.has(STUDIO_PERMISSIONS.TEAM_INVITE) && (
                        <div className="inline-flex items-center gap-2">
                          <Button
                            variant="outline"
                            size="sm"
                            onClick={() => resendMutation.mutate(inv.id)}
                          >
                            <RefreshCw className="h-3.5 w-3.5" />
                            <span>{t('team.resend')}</span>
                          </Button>
                          <Button
                            variant="danger"
                            size="sm"
                            onClick={() => revokeMutation.mutate(inv.id)}
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                            <span>{t('team.revoke')}</span>
                          </Button>
                        </div>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      )}

      {/* Member Details & Activity Drawer */}
      {selectedMemberId && (
        <div className="fixed inset-0 z-40 flex justify-end bg-black/40">
          <div className="h-full w-full max-w-md overflow-y-auto bg-white p-6 shadow-xl dark:bg-slate-900">
            <div className="mb-4 flex items-center justify-between">
              <h2 className="text-lg font-semibold">{t('team.memberDrawerTitle')}</h2>
              <Button variant="ghost" size="sm" onClick={() => setSelectedMemberId(null)}>
                <X className="h-4 w-4" />
              </Button>
            </div>

            {memberDetailQuery.isLoading ? (
              <div className="text-sm text-slate-500">{t('app.loading')}</div>
            ) : memberDetailQuery.data ? (
              <div className="space-y-5">
                <div className="space-y-1">
                  <div className="text-lg font-semibold">{memberDetailQuery.data.member.name}</div>
                  <div className="text-sm text-slate-500">{memberDetailQuery.data.member.email}</div>
                  <div className="flex flex-wrap gap-2 pt-2">
                    <Badge tone="info">{memberDetailQuery.data.member.roleName}</Badge>
                    <Badge
                      tone={
                        memberDetailQuery.data.member.status === 'active' ? 'success' : 'warning'
                      }
                    >
                      {memberDetailQuery.data.member.status}
                    </Badge>
                  </div>
                </div>

                <div className="space-y-1 rounded-lg border border-slate-200 p-3 text-xs dark:border-slate-800">
                  <div>
                    <strong>{t('team.createdAt')}:</strong>{' '}
                    {new Date(memberDetailQuery.data.member.createdAt).toLocaleString()}
                  </div>
                  {memberDetailQuery.data.member.createdByName && (
                    <div>
                      <strong>{t('team.createdBy')}:</strong>{' '}
                      {memberDetailQuery.data.member.createdByName}
                    </div>
                  )}
                  <div>
                    <strong>{t('team.colLastLogin')}:</strong>{' '}
                    {memberDetailQuery.data.member.lastLoginAt
                      ? new Date(memberDetailQuery.data.member.lastLoginAt).toLocaleString()
                      : t('team.neverLoggedIn')}
                  </div>
                </div>

                {perms.has(STUDIO_PERMISSIONS.TEAM_UPDATE) &&
                  memberDetailQuery.data.member.status !== 'removed' && (
                    <div>
                      {!editingProfile ? (
                        <Button variant="outline" size="sm" onClick={() => setEditingProfile(true)}>
                          {t('team.editProfileTitle')}
                        </Button>
                      ) : (
                        <form
                          onSubmit={editForm.handleSubmit((vals) =>
                            updateProfileMutation.mutate({
                              memberId: memberDetailQuery.data.member.id,
                              input: vals,
                            })
                          )}
                          className="space-y-3 rounded-lg border border-slate-200 p-3 dark:border-slate-800"
                        >
                          <Input
                            label={t('team.inviteName')}
                            error={editForm.formState.errors.name?.message}
                            {...editForm.register('name')}
                          />
                          <Input
                            label={t('team.invitePhone')}
                            error={editForm.formState.errors.phone?.message}
                            {...editForm.register('phone')}
                          />
                          <Input
                            label={t('team.avatarUrl')}
                            error={editForm.formState.errors.avatarUrl?.message}
                            {...editForm.register('avatarUrl')}
                          />
                          <div className="flex justify-end gap-2">
                            <Button
                              variant="outline"
                              size="sm"
                              onClick={() => setEditingProfile(false)}
                            >
                              {t('app.cancel')}
                            </Button>
                            <Button type="submit" size="sm" disabled={updateProfileMutation.isPending}>
                              {t('app.save')}
                            </Button>
                          </div>
                        </form>
                      )}
                    </div>
                  )}

                <div className="space-y-2">
                  <h3 className="text-sm font-semibold">{t('team.activityHistory')}</h3>
                  {memberDetailQuery.data.activity.length === 0 ? (
                    <p className="text-xs text-slate-500">{t('team.noActivity')}</p>
                  ) : (
                    <div className="space-y-2">
                      {memberDetailQuery.data.activity.map((entry) => (
                        <div
                          key={entry.id}
                          className="rounded-lg border border-slate-200 p-2.5 text-xs dark:border-slate-800"
                        >
                          <div className="flex items-center justify-between font-medium">
                            <span>{entry.action}</span>
                            <Badge tone={entry.outcome === 'success' ? 'success' : 'danger'}>
                              {entry.outcome}
                            </Badge>
                          </div>
                          <div className="mt-1 text-slate-500">
                            {new Date(entry.createdAt).toLocaleString()}
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            ) : null}
          </div>
        </div>
      )}

      {/* Assign Role Dialog */}
      {roleDialogMember && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <Card className="w-full max-w-md space-y-4 p-6">
            <h2 className="text-lg font-semibold">
              {t('team.assignRoleTitle')} — {roleDialogMember.name}
            </h2>
            <select
              aria-label={t('team.assignRoleTitle')}
              value={selectedRoleId}
              onChange={(e) => setSelectedRoleId(e.target.value)}
              className="flex h-10 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm dark:border-slate-700 dark:bg-slate-950"
            >
              {assignableRoles.map((r) => (
                <option key={r.id} value={r.id}>
                  {r.name}
                </option>
              ))}
            </select>
            <div className="flex justify-end gap-2">
              <Button variant="outline" onClick={() => setRoleDialogMember(null)}>
                {t('app.cancel')}
              </Button>
              <Button
                disabled={assignRoleMutation.isPending || !selectedRoleId}
                onClick={() =>
                  assignRoleMutation.mutate({
                    memberId: roleDialogMember.id,
                    roleId: selectedRoleId,
                  })
                }
              >
                {t('app.save')}
              </Button>
            </div>
          </Card>
        </div>
      )}

      {/* Suspend Confirmation Dialog */}
      {suspendTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <Card className="w-full max-w-md space-y-4 p-6">
            <h2 className="text-lg font-semibold">
              {t('team.confirmSuspendTitle')} — {suspendTarget.name}
            </h2>
            <p className="text-sm text-slate-600 dark:text-slate-300">
              {t('team.confirmSuspendBody')}
            </p>
            <div className="flex justify-end gap-2">
              <Button variant="outline" onClick={() => setSuspendTarget(null)}>
                {t('app.cancel')}
              </Button>
              <Button
                variant="danger"
                disabled={suspendMutation.isPending}
                onClick={() => suspendMutation.mutate(suspendTarget.id)}
              >
                {t('team.suspend')}
              </Button>
            </div>
          </Card>
        </div>
      )}

      {/* Remove Confirmation Dialog */}
      {removeTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <Card className="w-full max-w-md space-y-4 p-6">
            <h2 className="text-lg font-semibold">
              {t('team.confirmRemoveTitle')} — {removeTarget.name}
            </h2>
            <p className="text-sm text-slate-600 dark:text-slate-300">
              {t('team.confirmRemoveBody')}
            </p>
            <div className="flex justify-end gap-2">
              <Button variant="outline" onClick={() => setRemoveTarget(null)}>
                {t('app.cancel')}
              </Button>
              <Button
                variant="danger"
                disabled={removeMutation.isPending}
                onClick={() => removeMutation.mutate(removeTarget.id)}
              >
                {t('team.remove')}
              </Button>
            </div>
          </Card>
        </div>
      )}
    </div>
  );
}
