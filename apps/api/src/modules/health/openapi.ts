import type { PlatformBrandingConfig } from '@spotmypic/shared-types';

export function buildOpenApiSpec(branding: PlatformBrandingConfig) {
  return {
    openapi: '3.0.3',
    info: {
      title: `${branding.platformName} API`,
      version: '0.1.0',
      description: 'Multi-Tenant AI-Powered Real-Time Event Media Distribution Platform API',
    },
    servers: [{ url: '/api/v1' }],
    components: {
      securitySchemes: {
        bearerAuth: {
          type: 'http',
          scheme: 'bearer',
          bearerFormat: 'JWT',
        },
      },
    },
    paths: {
      '/health': {
        get: {
          summary: 'Health check',
          responses: { '200': { description: 'Healthy' } },
        },
      },
      '/branding': {
        get: {
          summary: 'Get centralized platform branding configuration',
          responses: { '200': { description: 'Branding config' } },
        },
      },
      '/auth/login': {
        post: {
          summary: 'Authenticate platform admin or studio user',
          responses: { '200': { description: 'Authenticated tokens & actor' }, '401': { description: 'Invalid credentials' } },
        },
      },
      '/auth/refresh': {
        post: {
          summary: 'Rotate refresh token',
          responses: { '200': { description: 'Fresh access & refresh tokens' }, '401': { description: 'Invalid or reused token' } },
        },
      },
      '/auth/logout': {
        post: {
          summary: 'Revoke refresh token family',
          responses: { '200': { description: 'Logged out' } },
        },
      },
      '/auth/invitations/accept': {
        post: {
          summary: 'Accept a single-use studio team invitation',
          responses: {
            '200': { description: 'Invitation accepted and session issued' },
            '410': { description: 'Invitation expired or revoked' },
          },
        },
      },
      '/auth/me': {
        get: {
          security: [{ bearerAuth: [] }],
          summary: 'Current authenticated actor',
          responses: { '200': { description: 'Actor details' } },
        },
      },
      '/admin/studios': {
        get: {
          security: [{ bearerAuth: [] }],
          summary: 'List studios (Master Admin)',
          responses: { '200': { description: 'Paginated studio list' } },
        },
        post: {
          security: [{ bearerAuth: [] }],
          summary: 'Onboard a new studio (Master Admin only)',
          responses: { '201': { description: 'Studio created' } },
        },
      },
      '/admin/studios/{studioId}': {
        patch: {
          security: [{ bearerAuth: [] }],
          summary: 'Update studio details and quotas (Master Admin only)',
          responses: { '200': { description: 'Studio updated' } },
        },
      },
      '/admin/studios/{studioId}/suspend': {
        post: {
          security: [{ bearerAuth: [] }],
          summary: 'Suspend a studio',
          responses: { '200': { description: 'Studio suspended' } },
        },
      },
      '/admin/studios/{studioId}/activate': {
        post: {
          security: [{ bearerAuth: [] }],
          summary: 'Activate a studio',
          responses: { '200': { description: 'Studio activated' } },
        },
      },
      '/studio/profile': {
        get: {
          security: [{ bearerAuth: [] }],
          summary: 'Get authenticated studio profile, quotas, and team usage (tenant-scoped)',
          responses: { '200': { description: 'Studio profile & quotas' } },
        },
      },
      '/studio/usage/team': {
        get: {
          security: [{ bearerAuth: [] }],
          summary: 'Get studio team seat usage against Master Admin quota',
          responses: { '200': { description: 'Team usage summary' } },
        },
      },
      '/studio/permissions': {
        get: {
          security: [{ bearerAuth: [] }],
          summary: 'List categorized studio permission registry',
          responses: { '200': { description: 'Permission metadata catalog' } },
        },
      },
      '/studio/team': {
        get: {
          security: [{ bearerAuth: [] }],
          summary: 'List studio team members and pending invitations',
          responses: { '200': { description: 'Paginated members and invitations' } },
        },
      },
      '/studio/team/invitations': {
        post: {
          security: [{ bearerAuth: [] }],
          summary: 'Invite a new studio team member (atomic quota enforced)',
          responses: { '201': { description: 'Invitation created' }, '403': { description: 'Quota exceeded or insufficient authority' } },
        },
      },
      '/studio/team/invitations/{invitationId}/resend': {
        post: {
          security: [{ bearerAuth: [] }],
          summary: 'Rotate token and extend expiry of a pending invitation',
          responses: { '200': { description: 'Invitation resent' } },
        },
      },
      '/studio/team/invitations/{invitationId}': {
        delete: {
          security: [{ bearerAuth: [] }],
          summary: 'Revoke a pending invitation and release quota slot',
          responses: { '200': { description: 'Invitation revoked' } },
        },
      },
      '/studio/team/{memberId}': {
        get: {
          security: [{ bearerAuth: [] }],
          summary: 'Get member details and activity audit log',
          responses: { '200': { description: 'Member details & activity' } },
        },
        patch: {
          security: [{ bearerAuth: [] }],
          summary: 'Update team member profile details',
          responses: { '200': { description: 'Member updated' } },
        },
        delete: {
          security: [{ bearerAuth: [] }],
          summary: 'Remove member from studio without deleting shared user account',
          responses: { '200': { description: 'Member removed' } },
        },
      },
      '/studio/team/{memberId}/roles': {
        post: {
          security: [{ bearerAuth: [] }],
          summary: 'Assign or change a member role within delegation authority',
          responses: { '200': { description: 'Role assigned' } },
        },
      },
      '/studio/team/{memberId}/suspend': {
        post: {
          security: [{ bearerAuth: [] }],
          summary: 'Suspend a team member and revoke active refresh sessions',
          responses: { '200': { description: 'Member suspended' } },
        },
      },
      '/studio/team/{memberId}/activate': {
        post: {
          security: [{ bearerAuth: [] }],
          summary: 'Reactivate a suspended team member',
          responses: { '200': { description: 'Member activated' } },
        },
      },
      '/studio/roles': {
        get: {
          security: [{ bearerAuth: [] }],
          summary: 'List predefined and custom studio roles',
          responses: { '200': { description: 'Roles with member counts' } },
        },
        post: {
          security: [{ bearerAuth: [] }],
          summary: 'Create a custom role (or clone a predefined role)',
          responses: { '201': { description: 'Custom role created' } },
        },
      },
      '/studio/roles/{roleId}': {
        get: {
          security: [{ bearerAuth: [] }],
          summary: 'Get role details and assigned members',
          responses: { '200': { description: 'Role details' } },
        },
        patch: {
          security: [{ bearerAuth: [] }],
          summary: 'Update a custom role (protected system roles blocked)',
          responses: { '200': { description: 'Role updated' } },
        },
        delete: {
          security: [{ bearerAuth: [] }],
          summary: 'Delete an unassigned custom role',
          responses: { '200': { description: 'Role deleted' } },
        },
      },
      '/studio/events': {
        get: {
          security: [{ bearerAuth: [] }],
          summary: 'List studio events (filtered to assigned events for event-scoped roles)',
          responses: { '200': { description: 'Events & quota usage' } },
        },
        post: {
          security: [{ bearerAuth: [] }],
          summary: 'Create a new studio event with atomic maxEvents quota reservation',
          responses: { '201': { description: 'Event created' } },
        },
      },
      '/studio/usage/events': {
        get: {
          security: [{ bearerAuth: [] }],
          summary: 'Get live event quota usage vs maxEvents',
          responses: { '200': { description: 'Event usage summary' } },
        },
      },
      '/studio/events/{eventId}': {
        get: {
          security: [{ bearerAuth: [] }],
          summary: 'Get event details and immutable status history',
          responses: { '200': { description: 'Event summary & history' } },
        },
        patch: {
          security: [{ bearerAuth: [] }],
          summary: 'Update event metadata, gallery, download, retention, or branding config',
          responses: { '200': { description: 'Updated event' } },
        },
      },
      '/studio/events/{eventId}/status': {
        post: {
          security: [{ bearerAuth: [] }],
          summary: 'Transition event status along explicit lifecycle state machine',
          responses: { '200': { description: 'Event status updated' } },
        },
      },
      '/studio/events/{eventId}/sub-events': {
        get: { security: [{ bearerAuth: [] }], summary: 'List sub-events', responses: { '200': { description: 'Sub-events list' } } },
        post: { security: [{ bearerAuth: [] }], summary: 'Create sub-event', responses: { '201': { description: 'Sub-event created' } } },
      },
      '/studio/events/{eventId}/sub-events/reorder': {
        post: { security: [{ bearerAuth: [] }], summary: 'Reorder sub-events', responses: { '200': { description: 'Sub-events reordered' } } },
      },
      '/studio/events/{eventId}/assignments': {
        get: { security: [{ bearerAuth: [] }], summary: 'List event team assignments', responses: { '200': { description: 'Assignments list' } } },
        post: { security: [{ bearerAuth: [] }], summary: 'Assign active studio member to event or sub-event', responses: { '201': { description: 'Member assigned' } } },
      },
      '/studio/events/{eventId}/qr-links': {
        get: { security: [{ bearerAuth: [] }], summary: 'List event QR access links', responses: { '200': { description: 'QR links list' } } },
        post: { security: [{ bearerAuth: [] }], summary: 'Generate opaque guest QR access link', responses: { '201': { description: 'QR link created' } } },
      },
      '/studio/events/{eventId}/qr-links/{linkId}/png': {
        get: { security: [{ bearerAuth: [] }], summary: 'Download QR code PNG', responses: { '200': { description: 'PNG image' } } },
      },
      '/studio/events/{eventId}/qr-links/{linkId}/svg': {
        get: { security: [{ bearerAuth: [] }], summary: 'Download QR code SVG', responses: { '200': { description: 'SVG vector' } } },
      },
      '/studio/events/{eventId}/qr-links/{linkId}/poster': {
        get: { security: [{ bearerAuth: [] }], summary: 'Download A4/A5 EN/TE/HI printable QR poster PDF', responses: { '200': { description: 'PDF document' } } },
      },
      '/public/events/{token}': {
        get: {
          summary: 'Fetch allowlisted public event landing page data for a QR token',
          responses: { '200': { description: 'Allowlisted PublicEventLandingDto' } },
        },
      },
      '/admin/events': {
        get: {
          security: [{ bearerAuth: [] }],
          summary: 'Master Admin cross-studio event monitoring list',
          responses: { '200': { description: 'Paginated cross-studio events' } },
        },
      },
      '/admin/events/summary': {
        get: {
          security: [{ bearerAuth: [] }],
          summary: 'Master Admin platform event summary counts',
          responses: { '200': { description: 'Event counts by status' } },
        },
      },
      '/admin/storage': {
        get: {
          security: [{ bearerAuth: [] }],
          summary: 'Master Admin per-studio storage quota and job health monitor',
          responses: { '200': { description: 'Paginated studio storage stats' } },
        },
      },
      '/admin/storage/summary': {
        get: {
          security: [{ bearerAuth: [] }],
          summary: 'Master Admin aggregate storage, queue, and media health summary',
          responses: { '200': { description: 'Platform storage summary' } },
        },
      },
      '/studio/usage/storage': {
        get: {
          security: [{ bearerAuth: [] }],
          summary: 'Get authenticated studio storage usage, reservations, and breakdown',
          responses: { '200': { description: 'Storage usage metrics' } },
        },
      },
      '/uploads/initialize': {
        post: {
          security: [{ bearerAuth: [] }],
          summary: 'Initialize upload session with atomic storage quota reservation',
          responses: { '201': { description: 'Signed upload target & session' } },
        },
      },
      '/uploads/{uploadId}/complete': {
        post: {
          security: [{ bearerAuth: [] }],
          summary: 'Verify uploaded bytes/signature/checksum and enqueue background processing',
          responses: { '200': { description: 'Media record & job queued' } },
        },
      },
      '/uploads/{uploadId}/abort': {
        post: {
          security: [{ bearerAuth: [] }],
          summary: 'Abort upload session and release reserved storage bytes',
          responses: { '200': { description: 'Session aborted' } },
        },
      },
      '/uploads/{uploadId}/status': {
        get: {
          security: [{ bearerAuth: [] }],
          summary: 'Get upload session status',
          responses: { '200': { description: 'Session status summary' } },
        },
      },
      '/events/{eventId}/media': {
        get: {
          security: [{ bearerAuth: [] }],
          summary: 'List event media with cursor pagination and filters',
          responses: { '200': { description: 'Cursor-paginated media items & summary' } },
        },
      },
      '/events/{eventId}/media/summary': {
        get: {
          security: [{ bearerAuth: [] }],
          summary: 'Get event media counts and storage stats',
          responses: { '200': { description: 'Event media summary' } },
        },
      },
      '/events/{eventId}/media/{mediaId}': {
        get: { security: [{ bearerAuth: [] }], summary: 'Get single media details', responses: { '200': { description: 'Media details' } } },
        patch: { security: [{ bearerAuth: [] }], summary: 'Update media metadata or sub-event assignment', responses: { '200': { description: 'Media updated' } } },
        delete: { security: [{ bearerAuth: [] }], summary: 'Safely delete platform-owned copies only', responses: { '200': { description: 'Deleted & quota released' } } },
      },
      '/events/{eventId}/media/{mediaId}/retry-processing': {
        post: { security: [{ bearerAuth: [] }], summary: 'Retry failed background processing job', responses: { '200': { description: 'Re-queued' } } },
      },
      '/events/{eventId}/media/{mediaId}/unpublish': {
        post: { security: [{ bearerAuth: [] }], summary: 'Unpublish media from guest visibility', responses: { '200': { description: 'Unpublished' } } },
      },
      '/events/{eventId}/media/bulk': {
        post: { security: [{ bearerAuth: [] }], summary: 'Bulk move sub-event, retry, unpublish, or delete platform copies', responses: { '200': { description: 'Bulk operation summary' } } },
      },
      '/media/{mediaId}/access': {
        post: { security: [{ bearerAuth: [] }], summary: 'Issue short-lived signed URL for viewing or downloading an authorized variant', responses: { '200': { description: 'Media access grant' } } },
      },
      '/media/formats': {
        get: { security: [{ bearerAuth: [] }], summary: 'Get supported media format compatibility matrix & FFprobe capability', responses: { '200': { description: 'Format compatibility matrix' } } },
      },
      '/devices/pair': {
        post: { summary: 'Authenticate & pair Desktop Auto Sync device with device-scoped tokens', responses: { '200': { description: 'Paired device or studio choices' } } },
      },
      '/devices/register': {
        post: { security: [{ bearerAuth: [] }], summary: 'Register a Desktop Auto Sync device for current authenticated user', responses: { '201': { description: 'Registered device session' } } },
      },
      '/devices/refresh': {
        post: { summary: 'Rotate refresh token and refresh device access token (blocks revoked devices)', responses: { '200': { description: 'Refreshed tokens' } } },
      },
      '/devices/heartbeat': {
        post: { security: [{ bearerAuth: [] }], summary: 'Report Desktop Auto Sync heartbeat, active event & pending upload count', responses: { '200': { description: 'Updated device summary' } } },
      },
      '/devices/logout': {
        post: { security: [{ bearerAuth: [] }], summary: 'Revoke device refresh tokens and mark device offline', responses: { '200': { description: 'Logged out' } } },
      },
      '/devices/me': {
        get: { security: [{ bearerAuth: [] }], summary: 'Get current authenticated device metadata', responses: { '200': { description: 'Device summary' } } },
      },
      '/devices/me/events': {
        get: { security: [{ bearerAuth: [] }], summary: 'List authorized studio events and upload capabilities for paired device', responses: { '200': { description: 'Authorized events & capabilities' } } },
      },
      '/devices/me/usage': {
        get: { security: [{ bearerAuth: [] }], summary: 'Get studio storage quota and paired device usage', responses: { '200': { description: 'Storage & device usage' } } },
      },
      '/studio/devices': {
        get: { security: [{ bearerAuth: [] }], summary: 'List studio registered Desktop Auto Sync devices', responses: { '200': { description: 'Paginated studio devices & quota' } } },
      },
      '/studio/devices/{deviceId}': {
        get: { security: [{ bearerAuth: [] }], summary: 'Inspect device health and recent upload metadata (no local paths)', responses: { '200': { description: 'Device details & recent uploads' } } },
        patch: { security: [{ bearerAuth: [] }], summary: 'Rename paired device label', responses: { '200': { description: 'Updated device' } } },
      },
      '/studio/devices/{deviceId}/revoke': {
        post: { security: [{ bearerAuth: [] }], summary: 'Revoke device credentials and abort pending upload sessions', responses: { '200': { description: 'Device revoked' } } },
      },
      '/studio/desktop-releases': {
        get: { security: [{ bearerAuth: [] }], summary: 'Inspect actual available Desktop Auto Sync installer builds & SHA-256 digests', responses: { '200': { description: 'Desktop release manifest' } } },
      },
      '/admin/devices/summary': {
        get: { security: [{ bearerAuth: [] }], summary: 'Master Admin platform device health metrics', responses: { '200': { description: 'Platform device metrics' } } },
      },
      '/admin/devices': {
        get: { security: [{ bearerAuth: [] }], summary: 'Master Admin list of registered studio devices', responses: { '200': { description: 'Paginated devices list' } } },
      },
    },
  };
}
