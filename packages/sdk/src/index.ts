import type {
  AdminDeviceSummary,
  AdminEventMonitorItem,
  AdminEventMonitorSummary,
  AdminStorageStudioRow,
  AdminStorageSummary,
  ApiErrorResponse,
  ApiSuccessResponse,
  AuthenticatedActor,
  BulkMediaActionResult,
  DesktopReleaseManifestDto,
  DeviceAuthorizedEventDto,
  DevicePairResponseData,
  DeviceRecentUploadMetadata,
  EventAccessLinkSummary,
  EventAssignmentSummary,
  EventMediaSummary,
  EventStatusHistoryEntry,
  EventSummary,
  EventUsageSummary,
  FormatCompatibilityEntry,
  LoginResponseData,
  MediaAccessGrantDto,
  MediaItemSummary,
  MemberActivityEntry,
  PermissionMetadata,
  PlatformBrandingConfig,
  PublicEventLandingDto,
  StorageUsageSummary,
  StudioDeviceSummary,
  StudioRoleSummary,
  StudioSummary,
  SubEventSummary,
  TeamInvitationSummary,
  TeamMemberSummary,
  TeamUsageSummary,
  UploadSessionInitResult,
  UploadSessionStatusSummary,
} from '@spotmypic/shared-types';
import type {
  AcceptInvitationInput,
  AdminEventsQuery,
  AdminStorageQuery,
  AssignMemberRoleInput,
  BulkMediaActionInput,
  CompleteUploadInput,
  CreateEventAssignmentInput,
  CreateEventInput,
  CreateEventQrLinkInput,
  CreateInvitationInput,
  CreateRoleInput,
  CreateStudioInput,
  CreateSubEventInput,
  DeviceHeartbeatInput,
  DeviceLogoutInput,
  DevicePairInput,
  DeviceRefreshInput,
  DeviceRegisterInput,
  EventListQuery,
  InitializeUploadInput,
  ListDevicesQuery,
  ListEventMediaQuery,
  LoginInput,
  MediaAccessRequestInput,
  ReorderSubEventsInput,
  RevokeDeviceInput,
  TransitionEventStatusInput,
  UpdateDeviceInput,
  UpdateEventAssignmentInput,
  UpdateEventInput,
  UpdateMediaMetadataInput,
  UpdateRoleInput,
  UpdateStudioInput,
  UpdateSubEventInput,
  UpdateTeamMemberInput,
} from '@spotmypic/validation';

export class ApiClientError extends Error {
  readonly code: string;
  readonly status: number;
  readonly details?: unknown;

  constructor(message: string, code: string, status: number, details?: unknown) {
    super(message);
    this.name = 'ApiClientError';
    this.code = code;
    this.status = status;
    this.details = details;
  }
}

export interface ApiClientOptions {
  baseUrl: string;
  getAccessToken?: () => string | null;
}

export interface CreateInvitationResponse {
  invitation: TeamInvitationSummary;
  devInvitation?: {
    token: string;
    acceptUrl: string;
  };
}

export class SpotMyPicApiClient {
  private readonly baseUrl: string;
  private readonly getAccessToken?: () => string | null;

  constructor(options: ApiClientOptions) {
    this.baseUrl = options.baseUrl.replace(/\/$/, '');
    this.getAccessToken = options.getAccessToken;
  }

  private async request<T>(path: string, init: RequestInit = {}): Promise<T> {
    const headers = new Headers(init.headers);
    if (!headers.has('Content-Type') && init.body) {
      headers.set('Content-Type', 'application/json');
    }
    const token = this.getAccessToken?.();
    if (token && !headers.has('Authorization')) {
      headers.set('Authorization', `Bearer ${token}`);
    }

    let res: Response;
    try {
      res = await fetch(`${this.baseUrl}${path}`, {
        ...init,
        headers,
      });
    } catch {
      throw new ApiClientError(
        'Unable to reach the API server. Ensure the backend service is running.',
        'API_UNREACHABLE',
        0
      );
    }

    const rawText = await res.text();
    let json: ApiSuccessResponse<T> | ApiErrorResponse | null = null;
    if (rawText) {
      try {
        json = JSON.parse(rawText) as ApiSuccessResponse<T> | ApiErrorResponse;
      } catch {
        json = null;
      }
    }

    if (!json) {
      throw new ApiClientError(
        res.status >= 500
          ? 'API backend server is unavailable or restarting. Please try again shortly.'
          : `Unexpected server response (${res.status})`,
        'API_UNREACHABLE',
        res.status
      );
    }

    if (!res.ok || !json.success) {
      const err = !json.success
        ? json.error
        : { code: 'HTTP_ERROR', message: `Request failed with ${res.status}` };
      throw new ApiClientError(err.message, err.code, res.status, err.details);
    }

    return json.data;
  }

  getBranding(): Promise<PlatformBrandingConfig> {
    return this.request<PlatformBrandingConfig>('/api/v1/branding');
  }

  getHealth(): Promise<{
    status: string;
    database: string;
    platformName: string;
    environment: string;
  }> {
    return this.request('/api/v1/health');
  }

  login(input: LoginInput): Promise<LoginResponseData> {
    return this.request<LoginResponseData>('/api/v1/auth/login', {
      method: 'POST',
      body: JSON.stringify(input),
    });
  }

  refresh(refreshToken: string): Promise<LoginResponseData> {
    return this.request<LoginResponseData>('/api/v1/auth/refresh', {
      method: 'POST',
      body: JSON.stringify({ refreshToken }),
    });
  }

  logout(refreshToken: string): Promise<{ loggedOut: boolean }> {
    return this.request<{ loggedOut: boolean }>('/api/v1/auth/logout', {
      method: 'POST',
      body: JSON.stringify({ refreshToken }),
    });
  }

  acceptInvitation(input: AcceptInvitationInput): Promise<LoginResponseData> {
    return this.request<LoginResponseData>('/api/v1/auth/invitations/accept', {
      method: 'POST',
      body: JSON.stringify(input),
    });
  }

  getMe(): Promise<AuthenticatedActor> {
    return this.request<AuthenticatedActor>('/api/v1/auth/me');
  }

  // Master Admin endpoints
  listStudios(params?: {
    page?: number;
    limit?: number;
    status?: string;
    search?: string;
  }): Promise<{
    items: StudioSummary[];
    total: number;
    page: number;
    limit: number;
  }> {
    const query = new URLSearchParams();
    if (params?.page) query.set('page', String(params.page));
    if (params?.limit) query.set('limit', String(params.limit));
    if (params?.status) query.set('status', params.status);
    if (params?.search) query.set('search', params.search);
    const qs = query.toString();
    return this.request(`/api/v1/admin/studios${qs ? `?${qs}` : ''}`);
  }

  createStudio(input: CreateStudioInput): Promise<{ studio: StudioSummary }> {
    return this.request<{ studio: StudioSummary }>('/api/v1/admin/studios', {
      method: 'POST',
      body: JSON.stringify(input),
    });
  }

  updateStudio(studioId: string, input: UpdateStudioInput): Promise<{ studio: StudioSummary }> {
    return this.request<{ studio: StudioSummary }>(
      `/api/v1/admin/studios/${encodeURIComponent(studioId)}`,
      {
        method: 'PATCH',
        body: JSON.stringify(input),
      }
    );
  }

  suspendStudio(studioId: string): Promise<{ studio: StudioSummary }> {
    return this.request<{ studio: StudioSummary }>(
      `/api/v1/admin/studios/${encodeURIComponent(studioId)}/suspend`,
      { method: 'POST' }
    );
  }

  activateStudio(studioId: string): Promise<{ studio: StudioSummary }> {
    return this.request<{ studio: StudioSummary }>(
      `/api/v1/admin/studios/${encodeURIComponent(studioId)}/activate`,
      { method: 'POST' }
    );
  }

  // Studio Team, Roles & Permissions (Phase 3)
  getStudioProfile(): Promise<{
    studio: {
      id: string;
      name: string;
      slug: string;
      status: string;
      branding: Record<string, unknown>;
      enabledFeatures: string[];
    };
    quotas: Record<string, number> | null;
    teamUsage: TeamUsageSummary;
  }> {
    return this.request('/api/v1/studio/profile');
  }

  getTeamUsage(): Promise<TeamUsageSummary> {
    return this.request('/api/v1/studio/usage/team');
  }

  listTeam(params?: {
    page?: number;
    limit?: number;
    search?: string;
    roleId?: string;
    status?: string;
  }): Promise<{
    members: TeamMemberSummary[];
    invitations: TeamInvitationSummary[];
    totalMembers: number;
    page: number;
    limit: number;
    usage: TeamUsageSummary;
  }> {
    const query = new URLSearchParams();
    if (params?.page) query.set('page', String(params.page));
    if (params?.limit) query.set('limit', String(params.limit));
    if (params?.search) query.set('search', params.search);
    if (params?.roleId) query.set('roleId', params.roleId);
    if (params?.status) query.set('status', params.status);
    const qs = query.toString();
    return this.request(`/api/v1/studio/team${qs ? `?${qs}` : ''}`);
  }

  getTeamMember(memberId: string): Promise<{
    member: TeamMemberSummary;
    activity: MemberActivityEntry[];
  }> {
    return this.request(`/api/v1/studio/team/${encodeURIComponent(memberId)}`);
  }

  createInvitation(input: CreateInvitationInput): Promise<CreateInvitationResponse> {
    return this.request<CreateInvitationResponse>('/api/v1/studio/team/invitations', {
      method: 'POST',
      body: JSON.stringify(input),
    });
  }

  resendInvitation(invitationId: string): Promise<CreateInvitationResponse> {
    return this.request<CreateInvitationResponse>(
      `/api/v1/studio/team/invitations/${encodeURIComponent(invitationId)}/resend`,
      { method: 'POST' }
    );
  }

  revokeInvitation(invitationId: string): Promise<{ revoked: boolean }> {
    return this.request<{ revoked: boolean }>(
      `/api/v1/studio/team/invitations/${encodeURIComponent(invitationId)}`,
      { method: 'DELETE' }
    );
  }

  updateTeamMember(
    memberId: string,
    input: UpdateTeamMemberInput
  ): Promise<{ member: TeamMemberSummary }> {
    return this.request<{ member: TeamMemberSummary }>(
      `/api/v1/studio/team/${encodeURIComponent(memberId)}`,
      {
        method: 'PATCH',
        body: JSON.stringify(input),
      }
    );
  }

  assignMemberRole(
    memberId: string,
    input: AssignMemberRoleInput
  ): Promise<{ member: TeamMemberSummary }> {
    return this.request<{ member: TeamMemberSummary }>(
      `/api/v1/studio/team/${encodeURIComponent(memberId)}/roles`,
      {
        method: 'POST',
        body: JSON.stringify(input),
      }
    );
  }

  suspendTeamMember(memberId: string): Promise<{ member: TeamMemberSummary }> {
    return this.request<{ member: TeamMemberSummary }>(
      `/api/v1/studio/team/${encodeURIComponent(memberId)}/suspend`,
      { method: 'POST' }
    );
  }

  activateTeamMember(memberId: string): Promise<{ member: TeamMemberSummary }> {
    return this.request<{ member: TeamMemberSummary }>(
      `/api/v1/studio/team/${encodeURIComponent(memberId)}/activate`,
      { method: 'POST' }
    );
  }

  removeTeamMember(memberId: string): Promise<{ removed: boolean }> {
    return this.request<{ removed: boolean }>(
      `/api/v1/studio/team/${encodeURIComponent(memberId)}`,
      { method: 'DELETE' }
    );
  }

  listRoles(params?: { search?: string; type?: 'all' | 'system' | 'custom' }): Promise<{
    roles: StudioRoleSummary[];
  }> {
    const query = new URLSearchParams();
    if (params?.search) query.set('search', params.search);
    if (params?.type) query.set('type', params.type);
    const qs = query.toString();
    return this.request(`/api/v1/studio/roles${qs ? `?${qs}` : ''}`);
  }

  getRole(roleId: string): Promise<{
    role: StudioRoleSummary;
    assignedMembers: TeamMemberSummary[];
  }> {
    return this.request(`/api/v1/studio/roles/${encodeURIComponent(roleId)}`);
  }

  createRole(input: CreateRoleInput): Promise<{ role: StudioRoleSummary }> {
    return this.request<{ role: StudioRoleSummary }>('/api/v1/studio/roles', {
      method: 'POST',
      body: JSON.stringify(input),
    });
  }

  updateRole(roleId: string, input: UpdateRoleInput): Promise<{ role: StudioRoleSummary }> {
    return this.request<{ role: StudioRoleSummary }>(
      `/api/v1/studio/roles/${encodeURIComponent(roleId)}`,
      {
        method: 'PATCH',
        body: JSON.stringify(input),
      }
    );
  }

  deleteRole(roleId: string): Promise<{ deleted: boolean }> {
    return this.request<{ deleted: boolean }>(
      `/api/v1/studio/roles/${encodeURIComponent(roleId)}`,
      { method: 'DELETE' }
    );
  }

  getPermissionsCatalog(): Promise<{
    permissions: PermissionMetadata[];
    categories: string[];
  }> {
    return this.request('/api/v1/studio/permissions');
  }

  // Phase 4 — Events, Sub-Events, Assignments & QR Access Links

  listEvents(params?: Partial<EventListQuery>): Promise<{
    events: EventSummary[];
    total: number;
    page: number;
    limit: number;
    usage: EventUsageSummary;
  }> {
    const query = new URLSearchParams();
    if (params?.page) query.set('page', String(params.page));
    if (params?.limit) query.set('limit', String(params.limit));
    if (params?.search) query.set('search', params.search);
    if (params?.status) query.set('status', params.status);
    if (params?.eventType) query.set('eventType', params.eventType);
    const qs = query.toString();
    return this.request(`/api/v1/studio/events${qs ? `?${qs}` : ''}`);
  }

  getEventUsage(): Promise<EventUsageSummary> {
    return this.request('/api/v1/studio/usage/events');
  }

  getEvent(eventId: string): Promise<{
    event: EventSummary;
    statusHistory: EventStatusHistoryEntry[];
  }> {
    return this.request(`/api/v1/studio/events/${encodeURIComponent(eventId)}`);
  }

  createEvent(input: CreateEventInput): Promise<{ event: EventSummary; usage: EventUsageSummary }> {
    return this.request('/api/v1/studio/events', {
      method: 'POST',
      body: JSON.stringify(input),
    });
  }

  updateEvent(eventId: string, input: UpdateEventInput): Promise<{ event: EventSummary }> {
    return this.request(`/api/v1/studio/events/${encodeURIComponent(eventId)}`, {
      method: 'PATCH',
      body: JSON.stringify(input),
    });
  }

  transitionEventStatus(
    eventId: string,
    input: TransitionEventStatusInput
  ): Promise<{ event: EventSummary; usage: EventUsageSummary }> {
    return this.request(`/api/v1/studio/events/${encodeURIComponent(eventId)}/status`, {
      method: 'POST',
      body: JSON.stringify(input),
    });
  }

  listSubEvents(eventId: string): Promise<{ subEvents: SubEventSummary[] }> {
    return this.request(`/api/v1/studio/events/${encodeURIComponent(eventId)}/sub-events`);
  }

  createSubEvent(
    eventId: string,
    input: CreateSubEventInput
  ): Promise<{ subEvent: SubEventSummary }> {
    return this.request(`/api/v1/studio/events/${encodeURIComponent(eventId)}/sub-events`, {
      method: 'POST',
      body: JSON.stringify(input),
    });
  }

  updateSubEvent(
    eventId: string,
    subEventId: string,
    input: UpdateSubEventInput
  ): Promise<{ subEvent: SubEventSummary }> {
    return this.request(
      `/api/v1/studio/events/${encodeURIComponent(eventId)}/sub-events/${encodeURIComponent(subEventId)}`,
      {
        method: 'PATCH',
        body: JSON.stringify(input),
      }
    );
  }

  reorderSubEvents(
    eventId: string,
    input: ReorderSubEventsInput
  ): Promise<{ subEvents: SubEventSummary[] }> {
    return this.request(
      `/api/v1/studio/events/${encodeURIComponent(eventId)}/sub-events/reorder`,
      {
        method: 'POST',
        body: JSON.stringify(input),
      }
    );
  }

  listEventAssignments(eventId: string): Promise<{ assignments: EventAssignmentSummary[] }> {
    return this.request(`/api/v1/studio/events/${encodeURIComponent(eventId)}/assignments`);
  }

  createEventAssignment(
    eventId: string,
    input: CreateEventAssignmentInput
  ): Promise<{ assignment: EventAssignmentSummary }> {
    return this.request(`/api/v1/studio/events/${encodeURIComponent(eventId)}/assignments`, {
      method: 'POST',
      body: JSON.stringify(input),
    });
  }

  updateEventAssignment(
    eventId: string,
    assignmentId: string,
    input: UpdateEventAssignmentInput
  ): Promise<{ assignment: EventAssignmentSummary }> {
    return this.request(
      `/api/v1/studio/events/${encodeURIComponent(eventId)}/assignments/${encodeURIComponent(assignmentId)}`,
      {
        method: 'PATCH',
        body: JSON.stringify(input),
      }
    );
  }

  removeEventAssignment(eventId: string, assignmentId: string): Promise<{ removed: boolean }> {
    return this.request(
      `/api/v1/studio/events/${encodeURIComponent(eventId)}/assignments/${encodeURIComponent(assignmentId)}`,
      { method: 'DELETE' }
    );
  }

  listEventQrLinks(eventId: string): Promise<{ links: EventAccessLinkSummary[] }> {
    return this.request(`/api/v1/studio/events/${encodeURIComponent(eventId)}/qr-links`);
  }

  createEventQrLink(
    eventId: string,
    input: CreateEventQrLinkInput
  ): Promise<{ link: EventAccessLinkSummary }> {
    return this.request(`/api/v1/studio/events/${encodeURIComponent(eventId)}/qr-links`, {
      method: 'POST',
      body: JSON.stringify(input),
    });
  }

  revokeEventQrLink(
    eventId: string,
    linkId: string,
    reason?: string
  ): Promise<{ link: EventAccessLinkSummary }> {
    return this.request(
      `/api/v1/studio/events/${encodeURIComponent(eventId)}/qr-links/${encodeURIComponent(linkId)}/revoke`,
      {
        method: 'POST',
        body: JSON.stringify({ reason }),
      }
    );
  }

  regenerateEventQrLink(
    eventId: string,
    linkId: string
  ): Promise<{ revokedLink: EventAccessLinkSummary; newLink: EventAccessLinkSummary }> {
    return this.request(
      `/api/v1/studio/events/${encodeURIComponent(eventId)}/qr-links/${encodeURIComponent(linkId)}/regenerate`,
      { method: 'POST' }
    );
  }

  async downloadQrAssetBlob(
    eventId: string,
    linkId: string,
    asset: 'png' | 'svg' | 'poster',
    options?: { format?: 'a4' | 'a5'; locale?: 'en' | 'te' | 'hi' }
  ): Promise<Blob> {
    const query = new URLSearchParams();
    if (options?.format) query.set('format', options.format);
    if (options?.locale) query.set('locale', options.locale);
    const qs = query.toString();
    const path = `/api/v1/studio/events/${encodeURIComponent(eventId)}/qr-links/${encodeURIComponent(linkId)}/${asset}${qs ? `?${qs}` : ''}`;
    const headers = new Headers();
    const token = this.getAccessToken?.();
    if (token) headers.set('Authorization', `Bearer ${token}`);
    const res = await fetch(`${this.baseUrl}${path}`, { headers });
    if (!res.ok) {
      throw new ApiClientError('Failed to download QR asset', 'QR_DOWNLOAD_FAILED', res.status);
    }
    return res.blob();
  }

  getPublicEventByToken(token: string): Promise<PublicEventLandingDto> {
    return this.request(`/api/v1/public/events/${encodeURIComponent(token)}`);
  }

  adminListEvents(params?: Partial<AdminEventsQuery>): Promise<{
    items: AdminEventMonitorItem[];
    total: number;
    page: number;
    limit: number;
  }> {
    const query = new URLSearchParams();
    if (params?.page) query.set('page', String(params.page));
    if (params?.limit) query.set('limit', String(params.limit));
    if (params?.search) query.set('search', params.search);
    if (params?.studioId) query.set('studioId', params.studioId);
    if (params?.status) query.set('status', params.status);
    if (params?.eventType) query.set('eventType', params.eventType);
    const qs = query.toString();
    return this.request(`/api/v1/admin/events${qs ? `?${qs}` : ''}`);
  }

  adminGetEventsSummary(): Promise<AdminEventMonitorSummary> {
    return this.request('/api/v1/admin/events/summary');
  }

  // Phase 5 — Uploads, Media Management & Storage Monitoring

  initializeUpload(input: InitializeUploadInput): Promise<UploadSessionInitResult> {
    return this.request('/api/v1/uploads/initialize', {
      method: 'POST',
      body: JSON.stringify(input),
    });
  }

  requestMultipartPartTarget(
    uploadId: string,
    partNumber: number
  ): Promise<{ method: 'PUT'; uploadUrl: string }> {
    return this.request(`/api/v1/uploads/${encodeURIComponent(uploadId)}/parts`, {
      method: 'POST',
      body: JSON.stringify({ partNumber }),
    });
  }

  completeUpload(
    uploadId: string,
    input: CompleteUploadInput = {}
  ): Promise<{ media: MediaItemSummary; upload: UploadSessionStatusSummary }> {
    return this.request(`/api/v1/uploads/${encodeURIComponent(uploadId)}/complete`, {
      method: 'POST',
      body: JSON.stringify(input),
    });
  }

  abortUpload(uploadId: string): Promise<{ aborted: boolean }> {
    return this.request(`/api/v1/uploads/${encodeURIComponent(uploadId)}/abort`, {
      method: 'POST',
    });
  }

  getUploadStatus(uploadId: string): Promise<UploadSessionStatusSummary> {
    return this.request(`/api/v1/uploads/${encodeURIComponent(uploadId)}/status`);
  }

  listEventMedia(
    eventId: string,
    params?: Partial<ListEventMediaQuery>
  ): Promise<{
    items: MediaItemSummary[];
    nextCursor?: string;
    hasMore: boolean;
    summary: EventMediaSummary;
  }> {
    const query = new URLSearchParams();
    if (params?.cursor) query.set('cursor', params.cursor);
    if (params?.limit) query.set('limit', String(params.limit));
    if (params?.tab) query.set('tab', params.tab);
    if (params?.mediaType) query.set('mediaType', params.mediaType);
    if (params?.subEventId) query.set('subEventId', params.subEventId);
    if (params?.uploadedByMembershipId) {
      query.set('uploadedByMembershipId', params.uploadedByMembershipId);
    }
    if (params?.processingStatus) query.set('processingStatus', params.processingStatus);
    if (params?.search) query.set('search', params.search);
    if (params?.sortBy) query.set('sortBy', params.sortBy);
    if (params?.sortDir) query.set('sortDir', params.sortDir);
    const qs = query.toString();
    return this.request(`/api/v1/events/${encodeURIComponent(eventId)}/media${qs ? `?${qs}` : ''}`);
  }

  getEventMediaSummary(eventId: string): Promise<EventMediaSummary> {
    return this.request(`/api/v1/events/${encodeURIComponent(eventId)}/media/summary`);
  }

  getMediaItem(eventId: string, mediaId: string): Promise<{ media: MediaItemSummary }> {
    return this.request(
      `/api/v1/events/${encodeURIComponent(eventId)}/media/${encodeURIComponent(mediaId)}`
    );
  }

  updateMediaItem(
    eventId: string,
    mediaId: string,
    input: UpdateMediaMetadataInput
  ): Promise<{ media: MediaItemSummary }> {
    return this.request(
      `/api/v1/events/${encodeURIComponent(eventId)}/media/${encodeURIComponent(mediaId)}`,
      {
        method: 'PATCH',
        body: JSON.stringify(input),
      }
    );
  }

  retryMediaProcessing(eventId: string, mediaId: string): Promise<{ media: MediaItemSummary }> {
    return this.request(
      `/api/v1/events/${encodeURIComponent(eventId)}/media/${encodeURIComponent(mediaId)}/retry-processing`,
      { method: 'POST' }
    );
  }

  unpublishMediaItem(eventId: string, mediaId: string): Promise<{ media: MediaItemSummary }> {
    return this.request(
      `/api/v1/events/${encodeURIComponent(eventId)}/media/${encodeURIComponent(mediaId)}/unpublish`,
      { method: 'POST' }
    );
  }

  deleteMediaCopy(
    eventId: string,
    mediaId: string
  ): Promise<{ deleted: boolean; freedBytes: number }> {
    return this.request(
      `/api/v1/events/${encodeURIComponent(eventId)}/media/${encodeURIComponent(mediaId)}`,
      { method: 'DELETE' }
    );
  }

  bulkEventMediaAction(
    eventId: string,
    input: BulkMediaActionInput
  ): Promise<BulkMediaActionResult> {
    return this.request(`/api/v1/events/${encodeURIComponent(eventId)}/media/bulk`, {
      method: 'POST',
      body: JSON.stringify(input),
    });
  }

  requestMediaAccess(
    mediaId: string,
    input: Partial<MediaAccessRequestInput> = {}
  ): Promise<MediaAccessGrantDto> {
    return this.request(`/api/v1/media/${encodeURIComponent(mediaId)}/access`, {
      method: 'POST',
      body: JSON.stringify(input),
    });
  }

  getMediaFormatMatrix(): Promise<{ formats: FormatCompatibilityEntry[]; ffprobeAvailable: boolean }> {
    return this.request('/api/v1/media/formats');
  }

  getStudioStorageUsage(): Promise<StorageUsageSummary> {
    return this.request('/api/v1/studio/usage/storage');
  }

  adminListStorage(params?: Partial<AdminStorageQuery>): Promise<{
    items: AdminStorageStudioRow[];
    total: number;
    page: number;
    limit: number;
  }> {
    const query = new URLSearchParams();
    if (params?.page) query.set('page', String(params.page));
    if (params?.limit) query.set('limit', String(params.limit));
    if (params?.search) query.set('search', params.search);
    const qs = query.toString();
    return this.request(`/api/v1/admin/storage${qs ? `?${qs}` : ''}`);
  }

  adminGetStorageSummary(): Promise<AdminStorageSummary> {
    return this.request('/api/v1/admin/storage/summary');
  }

  // Phase 6 — Desktop Auto Sync Device Authentication & Management
  pairDevice(input: DevicePairInput): Promise<DevicePairResponseData> {
    return this.request('/api/v1/devices/pair', {
      method: 'POST',
      body: JSON.stringify(input),
    });
  }

  registerDevice(input: DeviceRegisterInput): Promise<{
    device: StudioDeviceSummary;
    actor: AuthenticatedActor;
    tokens: { accessToken: string; refreshToken: string; expiresInSeconds: number };
  }> {
    return this.request('/api/v1/devices/register', {
      method: 'POST',
      body: JSON.stringify(input),
    });
  }

  refreshDeviceSession(input: DeviceRefreshInput): Promise<{
    device: StudioDeviceSummary;
    actor: AuthenticatedActor;
    tokens: { accessToken: string; refreshToken: string; expiresInSeconds: number };
  }> {
    return this.request('/api/v1/devices/refresh', {
      method: 'POST',
      body: JSON.stringify(input),
    });
  }

  deviceHeartbeat(
    input: DeviceHeartbeatInput
  ): Promise<{ device: StudioDeviceSummary; serverTime: string }> {
    return this.request('/api/v1/devices/heartbeat', {
      method: 'POST',
      body: JSON.stringify(input),
    });
  }

  logoutDevice(input: DeviceLogoutInput = {}): Promise<{ loggedOut: boolean }> {
    return this.request('/api/v1/devices/logout', {
      method: 'POST',
      body: JSON.stringify(input),
    });
  }

  getMyDevice(deviceId?: string): Promise<{ device: StudioDeviceSummary }> {
    const qs = deviceId ? `?deviceId=${encodeURIComponent(deviceId)}` : '';
    return this.request(`/api/v1/devices/me${qs}`);
  }

  getDeviceAuthorizedEvents(): Promise<{
    events: DeviceAuthorizedEventDto[];
    canUploadPhoto: boolean;
    canUploadVideo: boolean;
  }> {
    return this.request('/api/v1/devices/me/events');
  }

  getDeviceUsage(deviceId?: string): Promise<{
    storage: StorageUsageSummary;
    device: StudioDeviceSummary | null;
  }> {
    const qs = deviceId ? `?deviceId=${encodeURIComponent(deviceId)}` : '';
    return this.request(`/api/v1/devices/me/usage${qs}`);
  }

  listStudioDevices(params?: Partial<ListDevicesQuery>): Promise<{
    items: StudioDeviceSummary[];
    total: number;
    page: number;
    limit: number;
    usage: { activeDevices: number; maxDevices: number };
  }> {
    const query = new URLSearchParams();
    if (params?.page) query.set('page', String(params.page));
    if (params?.limit) query.set('limit', String(params.limit));
    if (params?.status) query.set('status', params.status);
    if (params?.search) query.set('search', params.search);
    const qs = query.toString();
    return this.request(`/api/v1/studio/devices${qs ? `?${qs}` : ''}`);
  }

  getStudioDevice(deviceId: string): Promise<{
    device: StudioDeviceSummary;
    recentUploads: DeviceRecentUploadMetadata[];
  }> {
    return this.request(`/api/v1/studio/devices/${encodeURIComponent(deviceId)}`);
  }

  updateStudioDevice(
    deviceId: string,
    input: UpdateDeviceInput
  ): Promise<{ device: StudioDeviceSummary }> {
    return this.request(`/api/v1/studio/devices/${encodeURIComponent(deviceId)}`, {
      method: 'PATCH',
      body: JSON.stringify(input),
    });
  }

  revokeStudioDevice(
    deviceId: string,
    input: RevokeDeviceInput = {}
  ): Promise<{ device: StudioDeviceSummary; abortedUploadsCount: number }> {
    return this.request(`/api/v1/studio/devices/${encodeURIComponent(deviceId)}/revoke`, {
      method: 'POST',
      body: JSON.stringify(input),
    });
  }

  getDesktopReleaseManifest(): Promise<DesktopReleaseManifestDto> {
    return this.request('/api/v1/studio/desktop-releases');
  }

  adminGetDeviceSummary(): Promise<AdminDeviceSummary> {
    return this.request('/api/v1/admin/devices/summary');
  }

  adminListDevices(params?: Partial<ListDevicesQuery>): Promise<{
    items: StudioDeviceSummary[];
    total: number;
    page: number;
    limit: number;
  }> {
    const query = new URLSearchParams();
    if (params?.page) query.set('page', String(params.page));
    if (params?.limit) query.set('limit', String(params.limit));
    if (params?.status) query.set('status', params.status);
    if (params?.search) query.set('search', params.search);
    if (params?.studioId) query.set('studioId', params.studioId);
    const qs = query.toString();
    return this.request(`/api/v1/admin/devices${qs ? `?${qs}` : ''}`);
  }
}
