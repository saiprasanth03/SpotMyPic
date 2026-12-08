import { Router } from 'express';
import type { PlatformBrandingConfig, PublicEventLandingDto } from '@spotmypic/shared-types';
import { EventModel } from '../../models/event.model.js';
import { EventAccessLinkModel } from '../../models/eventAccessLink.model.js';
import { StudioModel } from '../../models/studio.model.js';
import { SubEventModel } from '../../models/subEvent.model.js';
import { sha256Hex } from '../../utils/password.js';
import { sendOk } from '../../utils/response.js';

export function createPublicEventRouter(branding: PlatformBrandingConfig): Router {
  const router = Router();

  router.get('/events/:token', async (req, res, next) => {
    try {
      const rawToken = String(req.params.token || '').trim();
      if (!rawToken || rawToken.length < 16) {
        const dto: PublicEventLandingDto = {
          linkStatus: 'not_found',
          platformName: branding.platformName,
        };
        sendOk(res, dto);
        return;
      }

      const tokenHash = sha256Hex(rawToken);
      const link = await EventAccessLinkModel.findOne({ tokenHash });
      if (!link) {
        const dto: PublicEventLandingDto = {
          linkStatus: 'not_found',
          platformName: branding.platformName,
        };
        sendOk(res, dto);
        return;
      }

      const [studio, event, subEvent] = await Promise.all([
        StudioModel.findById(link.studioId).lean(),
        EventModel.findById(link.eventId).lean(),
        link.subEventId ? SubEventModel.findById(link.subEventId).lean() : null,
      ]);

      if (!event || !studio) {
        const dto: PublicEventLandingDto = {
          linkStatus: 'not_found',
          platformName: branding.platformName,
        };
        sendOk(res, dto);
        return;
      }

      const basePublicInfo: Omit<PublicEventLandingDto, 'linkStatus'> = {
        platformName: branding.platformName,
        studioName: studio.name,
        studioBranding: {
          primaryColor: event.brandingConfig?.primaryColor || studio.branding?.primaryColor || branding.primaryColor,
          accentColor: event.brandingConfig?.accentColor || studio.branding?.secondaryColor || branding.accentColor,
          studioLogoUrl: event.brandingConfig?.studioLogoUrl || studio.branding?.logoUrl,
        },
        eventId: String(event._id),
        eventTitle: event.title,
        eventType: event.eventType,
        customEventTypeLabel: event.customEventTypeLabel,
        eventStatus: event.status,
        description: event.description,
        venueName: event.venueName,
        city: event.city,
        timezone: event.timezone,
        startAt: event.startAt.toISOString(),
        endAt: event.endAt.toISOString(),
        hostsDisplayNames: (event.hosts ?? []).map((h) => h.name),
        subEvent: subEvent
          ? {
              id: String(subEvent._id),
              title: subEvent.title,
              location: subEvent.location,
              startAt: subEvent.startAt?.toISOString(),
              endAt: subEvent.endAt?.toISOString(),
              status: subEvent.status,
            }
          : undefined,
        brandingConfig: {
          primaryColor: event.brandingConfig?.primaryColor,
          accentColor: event.brandingConfig?.accentColor,
          coverImageUrl: event.brandingConfig?.coverImageUrl,
          welcomeMessage: event.brandingConfig?.welcomeMessage,
          hostSignature: event.brandingConfig?.hostSignature,
          customFooterNote: event.brandingConfig?.customFooterNote,
        },
      };

      if (studio.status !== 'active') {
        sendOk(res, {
          ...basePublicInfo,
          linkStatus: 'studio_suspended',
        } satisfies PublicEventLandingDto);
        return;
      }

      if (link.status === 'revoked') {
        sendOk(res, {
          ...basePublicInfo,
          linkStatus: 'revoked',
        } satisfies PublicEventLandingDto);
        return;
      }

      const isLinkExpired =
        link.status === 'expired' || (link.expiresAt !== undefined && link.expiresAt < new Date());
      if (isLinkExpired) {
        if (link.status === 'active') {
          link.status = 'expired';
          await link.save();
        }
        sendOk(res, {
          ...basePublicInfo,
          linkStatus: 'expired',
        } satisfies PublicEventLandingDto);
        return;
      }

      // Valid QR link -> track scan count safely
      await EventAccessLinkModel.updateOne(
        { _id: link._id },
        { $inc: { scanCount: 1 }, $set: { lastScannedAt: new Date() } }
      );

      let statusNotice =
        'Guest selfie discovery, OTP login, and personalized media galleries will become available in upcoming phases.';
      if (event.status === 'live') {
        statusNotice =
          'This event is live! Event check-in is active; personalized AI photo matching and guest downloads are planned for Phases 7-9.';
      } else if (event.status === 'scheduled' || event.status === 'draft') {
        statusNotice =
          'This event is upcoming. Gallery media capture and personalized photo delivery will open once live media sync is enabled.';
      } else if (event.status === 'paused') {
        statusNotice = 'Guest gallery access for this event is temporarily paused by the studio.';
      } else if (event.status === 'expired' || event.status === 'archived' || event.status === 'cancelled') {
        statusNotice = `This event is currently "${event.status}". Public guest access is unavailable.`;
      }

      sendOk(res, {
        ...basePublicInfo,
        linkStatus: 'valid',
        accessCapabilities: {
          guestAccessMode: event.galleryConfig?.guestAccessMode ?? 'hybrid',
          selfieRequired: event.galleryConfig?.selfieRequired ?? false,
          galleryAvailable: false,
          statusNotice,
          aiDiscoveryPlannedPhase: 'Phase 7 & 8',
          otpLoginPlannedPhase: 'Phase 7',
        },
      } satisfies PublicEventLandingDto);
    } catch (err) {
      next(err);
    }
  });

  return router;
}
