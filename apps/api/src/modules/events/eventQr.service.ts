import crypto from 'node:crypto';
import fs from 'node:fs';
import mongoose from 'mongoose';
import QRCode from 'qrcode';
import PDFDocument from 'pdfkit';
import {
  resolvePublicEventBaseUrl,
  type ApiEnvConfig,
} from '@spotmypic/configuration';
import { STUDIO_PERMISSIONS } from '@spotmypic/permissions';
import type {
  AuthenticatedActor,
  EventAccessLinkSummary,
  PlatformBrandingConfig,
  SupportedLocale,
} from '@spotmypic/shared-types';
import type { CreateEventQrLinkInput } from '@spotmypic/validation';
import {
  EventAccessLinkModel,
  type EventAccessLinkDocument,
} from '../../models/eventAccessLink.model.js';
import { StudioModel } from '../../models/studio.model.js';
import { SubEventModel } from '../../models/subEvent.model.js';
import { recordAudit } from '../../utils/audit.js';
import { ConflictError, NotFoundError, ValidationError } from '../../utils/errors.js';
import { sha256Hex } from '../../utils/password.js';
import { EventAccessPolicyService } from './eventAccess.service.js';

const POSTER_LABELS: Record<
  SupportedLocale,
  {
    headline: string;
    instructions: string;
    eventDate: string;
    venue: string;
    functionLabel: string;
    fallbackLabel: string;
    poweredBy: string;
  }
> = {
  en: {
    headline: 'Scan to View & Find Your Event Photos & Videos',
    instructions:
      'Open your phone camera or QR scanner and point it at this code to open the official guest event page.',
    eventDate: 'Date',
    venue: 'Venue',
    functionLabel: 'Sub-Event / Function',
    fallbackLabel: 'Direct Event Link',
    poweredBy: 'Powered by',
  },
  te: {
    headline: 'మీ ఈవెంట్ ఫోటోలు & వీడియోలను చూడటానికి స్కాన్ చేయండి',
    instructions:
      'ఈవెంట్ గ్యాలరీ పేజీని తెరవడానికి మీ ఫోన్ కెమెరాతో ఈ QR కోడ్‌ను స్కాన్ చేయండి.',
    eventDate: 'తేదీ',
    venue: 'వేదిక',
    functionLabel: 'ఉప-ఈవెంట్',
    fallbackLabel: 'నేరుగా లింక్',
    poweredBy: 'నిర్వహణ',
  },
  hi: {
    headline: 'अपने इवेंट की फ़ोटो और वीडियो देखने के लिए स्कैन करें',
    instructions:
      'आधिकारिक गेस्ट इवेंट पेज खोलने के लिए अपने फ़ोन के कैमरे से इस QR कोड को स्कैन करें।',
    eventDate: 'तिथि',
    venue: 'स्थान',
    functionLabel: 'सब-इवेंट / कार्यक्रम',
    fallbackLabel: 'सीधा लिंक',
    poweredBy: 'द्वारा संचालित',
  },
};

function resolvePosterFont(): { file?: string; family: string } {
  const winNirmala = 'C:\\Windows\\Fonts\\Nirmala.ttc';
  if (fs.existsSync(winNirmala)) {
    return { file: winNirmala, family: 'NirmalaUI' };
  }
  return { family: 'Helvetica' };
}

function toQrLinkSummary(
  doc: EventAccessLinkDocument,
  subTitle?: string
): EventAccessLinkSummary {
  return {
    id: String(doc._id),
    studioId: String(doc.studioId),
    eventId: String(doc.eventId),
    subEventId: doc.subEventId ? String(doc.subEventId) : undefined,
    subEventTitle: subTitle,
    linkType: doc.linkType,
    label: doc.label,
    token: doc.token,
    targetUrl: doc.targetUrl,
    status: doc.status,
    expiresAt: doc.expiresAt?.toISOString(),
    scanCount: doc.scanCount,
    lastScannedAt: doc.lastScannedAt?.toISOString(),
    revokedAt: doc.revokedAt?.toISOString(),
    revokedReason: doc.revokedReason,
    createdByUserId: String(doc.createdByUserId),
    createdAt: doc.createdAt.toISOString(),
    updatedAt: doc.updatedAt.toISOString(),
  };
}

export class EventQrService {
  private readonly accessPolicy = new EventAccessPolicyService();
  private readonly env: ApiEnvConfig;
  private readonly branding: PlatformBrandingConfig;

  constructor(env: ApiEnvConfig, branding: PlatformBrandingConfig) {
    this.env = env;
    this.branding = branding;
  }

  private buildTargetUrl(token: string): string {
    const base = resolvePublicEventBaseUrl(this.env);
    return `${base}/e/${token}`;
  }

  async listQrLinks(
    actor: AuthenticatedActor,
    eventId: string,
    requestId?: string,
    ipAddress?: string
  ): Promise<{ links: EventAccessLinkSummary[] }> {
    const event = await this.accessPolicy.assertCanAccessEvent(
      actor,
      eventId,
      STUDIO_PERMISSIONS.EVENTS_READ,
      { requestId, ipAddress, auditAction: 'qr.list' }
    );
    const studioId = actor.studioId!;

    const docs = await EventAccessLinkModel.find({ studioId, eventId: event._id }).sort({
      createdAt: -1,
    });
    const subIds = [...new Set(docs.map((d) => (d.subEventId ? String(d.subEventId) : null)).filter(Boolean))] as string[];
    const subs =
      subIds.length === 0
        ? []
        : await SubEventModel.find({
            studioId,
            _id: mongoose.trusted({ $in: subIds }),
          })
            .select('_id title')
            .lean();
    const subMap = new Map(subs.map((s) => [String(s._id), s.title]));

    return {
      links: docs.map((d) =>
        toQrLinkSummary(d, d.subEventId ? subMap.get(String(d.subEventId)) : undefined)
      ),
    };
  }

  async createQrLink(
    actor: AuthenticatedActor,
    eventId: string,
    input: CreateEventQrLinkInput,
    requestId?: string,
    ipAddress?: string
  ): Promise<{ link: EventAccessLinkSummary }> {
    const event = await this.accessPolicy.assertCanAccessEvent(
      actor,
      eventId,
      STUDIO_PERMISSIONS.QR_GENERATE,
      { subEventId: input.subEventId, requestId, ipAddress, auditAction: 'qr.create' }
    );
    const studioId = actor.studioId!;

    let subTitle: string | undefined;
    let subObjectId: mongoose.Types.ObjectId | undefined;
    if (input.linkType === 'sub_event_guest_qr' || input.subEventId) {
      if (!input.subEventId || !mongoose.isValidObjectId(input.subEventId)) {
        throw new ValidationError('A valid subEventId is required for a sub-event QR link.');
      }
      const sub = await SubEventModel.findOne({
        _id: input.subEventId,
        studioId,
        eventId: event._id,
      }).lean();
      if (!sub) {
        throw new NotFoundError('Sub-event not found in this event', 'SUBEVENT_NOT_FOUND');
      }
      subObjectId = sub._id;
      subTitle = sub.title;
    }

    const token = crypto.randomBytes(24).toString('base64url');
    const tokenHash = sha256Hex(token);
    const targetUrl = this.buildTargetUrl(token);

    const created = await EventAccessLinkModel.create({
      studioId,
      eventId: event._id,
      subEventId: subObjectId,
      linkType: input.subEventId ? 'sub_event_guest_qr' : input.linkType,
      label: input.label.trim(),
      token,
      tokenHash,
      targetUrl,
      status: 'active',
      expiresAt: input.expiresAt,
      createdByUserId: actor.id,
    });

    await recordAudit({
      studioId,
      actorType: actor.actorType,
      actorId: actor.id,
      action: 'qr.create',
      resourceType: 'event_access_link',
      resourceId: String(created._id),
      outcome: 'success',
      requestId,
      ipAddress,
      metadata: {
        eventId: String(event._id),
        subEventId: subObjectId ? String(subObjectId) : undefined,
        linkType: created.linkType,
      },
    });

    return { link: toQrLinkSummary(created, subTitle) };
  }

  async revokeQrLink(
    actor: AuthenticatedActor,
    eventId: string,
    linkId: string,
    reason?: string,
    requestId?: string,
    ipAddress?: string
  ): Promise<{ link: EventAccessLinkSummary }> {
    const event = await this.accessPolicy.assertCanAccessEvent(
      actor,
      eventId,
      STUDIO_PERMISSIONS.QR_REVOKE,
      { requestId, ipAddress, auditAction: 'qr.revoke' }
    );
    const studioId = actor.studioId!;

    if (!mongoose.isValidObjectId(linkId)) {
      throw new NotFoundError('QR link not found', 'QR_LINK_NOT_FOUND');
    }

    const link = await EventAccessLinkModel.findOne({
      _id: linkId,
      studioId,
      eventId: event._id,
    });
    if (!link) {
      throw new NotFoundError('QR link not found', 'QR_LINK_NOT_FOUND');
    }
    if (link.status === 'revoked') {
      throw new ConflictError('QR link is already revoked', 'QR_ALREADY_REVOKED');
    }

    link.status = 'revoked';
    link.revokedAt = new Date();
    link.revokedByUserId = new mongoose.Types.ObjectId(actor.id);
    link.revokedReason = reason?.trim() || 'Revoked by studio';
    await link.save();

    await recordAudit({
      studioId,
      actorType: actor.actorType,
      actorId: actor.id,
      action: 'qr.revoke',
      resourceType: 'event_access_link',
      resourceId: String(link._id),
      outcome: 'success',
      requestId,
      ipAddress,
      metadata: { eventId: String(event._id), reason: link.revokedReason },
    });

    return { link: toQrLinkSummary(link) };
  }

  async regenerateQrLink(
    actor: AuthenticatedActor,
    eventId: string,
    linkId: string,
    requestId?: string,
    ipAddress?: string
  ): Promise<{ revokedLink: EventAccessLinkSummary; newLink: EventAccessLinkSummary }> {
    const event = await this.accessPolicy.assertCanAccessEvent(
      actor,
      eventId,
      STUDIO_PERMISSIONS.QR_REVOKE,
      { requestId, ipAddress, auditAction: 'qr.regenerate' }
    );
    const studioId = actor.studioId!;

    if (!mongoose.isValidObjectId(linkId)) {
      throw new NotFoundError('QR link not found', 'QR_LINK_NOT_FOUND');
    }

    const existing = await EventAccessLinkModel.findOne({
      _id: linkId,
      studioId,
      eventId: event._id,
    });
    if (!existing) {
      throw new NotFoundError('QR link not found', 'QR_LINK_NOT_FOUND');
    }

    if (existing.status === 'active') {
      existing.status = 'revoked';
      existing.revokedAt = new Date();
      existing.revokedByUserId = new mongoose.Types.ObjectId(actor.id);
      existing.revokedReason = 'Superseded by regenerated QR token';
      await existing.save();
    }

    const token = crypto.randomBytes(24).toString('base64url');
    const replacement = await EventAccessLinkModel.create({
      studioId,
      eventId: event._id,
      subEventId: existing.subEventId,
      linkType: existing.linkType,
      label: existing.label,
      token,
      tokenHash: sha256Hex(token),
      targetUrl: this.buildTargetUrl(token),
      status: 'active',
      expiresAt: existing.expiresAt,
      createdByUserId: actor.id,
    });

    await recordAudit({
      studioId,
      actorType: actor.actorType,
      actorId: actor.id,
      action: 'qr.regenerate',
      resourceType: 'event_access_link',
      resourceId: String(replacement._id),
      outcome: 'success',
      requestId,
      ipAddress,
      metadata: { previousLinkId: String(existing._id), eventId: String(event._id) },
    });

    return {
      revokedLink: toQrLinkSummary(existing),
      newLink: toQrLinkSummary(replacement),
    };
  }

  private async getAuthorizedLinkForDownload(
    actor: AuthenticatedActor,
    eventId: string,
    linkId: string,
    requestId?: string,
    ipAddress?: string
  ) {
    const event = await this.accessPolicy.assertCanAccessEvent(
      actor,
      eventId,
      STUDIO_PERMISSIONS.QR_DOWNLOAD,
      { requestId, ipAddress, auditAction: 'qr.download' }
    );
    if (!mongoose.isValidObjectId(linkId)) {
      throw new NotFoundError('QR link not found', 'QR_LINK_NOT_FOUND');
    }
    const link = await EventAccessLinkModel.findOne({
      _id: linkId,
      studioId: actor.studioId!,
      eventId: event._id,
    }).lean();
    if (!link) {
      throw new NotFoundError('QR link not found', 'QR_LINK_NOT_FOUND');
    }
    return { event, link };
  }

  async getQrPngBuffer(
    actor: AuthenticatedActor,
    eventId: string,
    linkId: string,
    requestId?: string,
    ipAddress?: string
  ): Promise<{ buffer: Buffer; filename: string }> {
    const { event, link } = await this.getAuthorizedLinkForDownload(
      actor,
      eventId,
      linkId,
      requestId,
      ipAddress
    );
    const buffer = await QRCode.toBuffer(link.targetUrl, {
      type: 'png',
      width: 512,
      margin: 2,
      errorCorrectionLevel: 'M',
    });
    return { buffer, filename: `${event.slug}-qr.png` };
  }

  async getQrSvgString(
    actor: AuthenticatedActor,
    eventId: string,
    linkId: string,
    requestId?: string,
    ipAddress?: string
  ): Promise<{ svg: string; filename: string }> {
    const { event, link } = await this.getAuthorizedLinkForDownload(
      actor,
      eventId,
      linkId,
      requestId,
      ipAddress
    );
    const svg = await QRCode.toString(link.targetUrl, {
      type: 'svg',
      width: 512,
      margin: 2,
      errorCorrectionLevel: 'M',
    });
    return { svg, filename: `${event.slug}-qr.svg` };
  }

  async getQrPosterPdfBuffer(
    actor: AuthenticatedActor,
    eventId: string,
    linkId: string,
    format: 'a4' | 'a5',
    locale: SupportedLocale,
    requestId?: string,
    ipAddress?: string
  ): Promise<{ buffer: Buffer; filename: string }> {
    const { event, link } = await this.getAuthorizedLinkForDownload(
      actor,
      eventId,
      linkId,
      requestId,
      ipAddress
    );
    const [studio, subEvent] = await Promise.all([
      StudioModel.findById(actor.studioId!).lean(),
      link.subEventId ? SubEventModel.findById(link.subEventId).lean() : null,
    ]);

    const qrPng = await QRCode.toBuffer(link.targetUrl, {
      type: 'png',
      width: 600,
      margin: 2,
      errorCorrectionLevel: 'H',
    });

    const labels = POSTER_LABELS[locale] ?? POSTER_LABELS.en;
    const pageSize: [number, number] = format === 'a5' ? [419.53, 595.28] : [595.28, 841.89];
    const isA5 = format === 'a5';
    const primaryColor = event.brandingConfig?.primaryColor || studio?.branding?.primaryColor || this.branding.primaryColor;
    const accentColor = event.brandingConfig?.accentColor || studio?.branding?.secondaryColor || this.branding.accentColor;

    const doc = new PDFDocument({ size: pageSize, margin: isA5 ? 28 : 42 });
    const fontInfo = resolvePosterFont();
    const effectiveFont = locale === 'en' ? 'Helvetica' : fontInfo.file ? fontInfo.family : 'Helvetica';
    if (locale !== 'en' && fontInfo.file) {
      doc.font(fontInfo.file, fontInfo.family);
    } else {
      doc.font('Helvetica');
    }

    const chunks: Buffer[] = [];
    const bufferPromise = new Promise<Buffer>((resolve, reject) => {
      doc.on('data', (chunk: Buffer) => chunks.push(chunk));
      doc.on('end', () => resolve(Buffer.concat(chunks)));
      doc.on('error', reject);
    });

    const pageWidth = pageSize[0];
    const pageHeight = pageSize[1];
    const headerHeight = isA5 ? 78 : 108;

    // Header band
    doc.rect(0, 0, pageWidth, headerHeight).fill(primaryColor);
    doc
      .fillColor('#FFFFFF')
      .fontSize(isA5 ? 12 : 16)
      .text(studio?.name || this.branding.platformName, 32, isA5 ? 20 : 28, {
        align: 'center',
        width: pageWidth - 64,
      });
    doc
      .fillColor(accentColor)
      .fontSize(isA5 ? 9 : 11)
      .text(labels.headline, 32, isA5 ? 42 : 56, {
        align: 'center',
        width: pageWidth - 64,
      });

    // Event title
    let y = headerHeight + (isA5 ? 20 : 32);
    doc.font(effectiveFont).fillColor('#0F172A').fontSize(isA5 ? 18 : 26).text(event.title, 32, y, {
      align: 'center',
      width: pageWidth - 64,
    });
    y = doc.y + (isA5 ? 6 : 10);

    if (subEvent) {
      doc
        .fillColor(accentColor)
        .fontSize(isA5 ? 11 : 14)
        .text(`${labels.functionLabel}: ${subEvent.title}`, 32, y, {
          align: 'center',
          width: pageWidth - 64,
        });
      y = doc.y + (isA5 ? 8 : 12);
    }

    // Event date & venue details
    const dateFormatted = new Date(event.startAt).toLocaleDateString('en-IN', {
      day: '2-digit',
      month: 'short',
      year: 'numeric',
    });
    const venueParts = [event.venueName, event.city].filter(Boolean).join(', ');
    doc
      .fillColor('#475569')
      .fontSize(isA5 ? 10 : 12)
      .text(`${labels.eventDate}: ${dateFormatted}${venueParts ? `   |   ${labels.venue}: ${venueParts}` : ''}`, 32, y, {
        align: 'center',
        width: pageWidth - 64,
      });
    y = doc.y + (isA5 ? 16 : 26);

    // QR Code card box
    const qrSize = isA5 ? 190 : 270;
    const qrX = (pageWidth - qrSize) / 2;
    doc
      .roundedRect(qrX - 14, y - 14, qrSize + 28, qrSize + 28, 12)
      .lineWidth(1.5)
      .strokeColor('#CBD5E1')
      .stroke();
    doc.image(qrPng, qrX, y, { width: qrSize, height: qrSize });
    y += qrSize + (isA5 ? 24 : 34);

    // Scan instructions
    doc.fillColor('#334155').fontSize(isA5 ? 9.5 : 12).text(labels.instructions, 40, y, {
      align: 'center',
      width: pageWidth - 80,
    });
    y = doc.y + (isA5 ? 12 : 18);

    // Fallback link
    doc.fillColor('#64748B').fontSize(isA5 ? 8 : 9.5).text(`${labels.fallbackLabel}: ${link.targetUrl}`, 32, y, {
      align: 'center',
      width: pageWidth - 64,
    });

    // Footer bar
    doc
      .fillColor('#94A3B8')
      .fontSize(isA5 ? 8 : 9)
      .text(`${labels.poweredBy} ${this.branding.platformName}`, 32, pageHeight - (isA5 ? 26 : 34), {
        align: 'center',
        width: pageWidth - 64,
      });

    doc.end();
    const buffer = await bufferPromise;
    return { buffer, filename: `${event.slug}-poster-${format}-${locale}.pdf` };
  }
}
