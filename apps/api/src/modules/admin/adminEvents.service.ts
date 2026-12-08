import mongoose from 'mongoose';
import type {
  AdminEventMonitorItem,
  AdminEventMonitorSummary,
} from '@spotmypic/shared-types';
import type { AdminEventsQuery } from '@spotmypic/validation';
import { EventModel } from '../../models/event.model.js';
import { EventAccessLinkModel } from '../../models/eventAccessLink.model.js';
import { EventAssignmentModel } from '../../models/eventAssignment.model.js';
import { StudioModel } from '../../models/studio.model.js';
import { StudioQuotaModel } from '../../models/studioQuota.model.js';
import { SubEventModel } from '../../models/subEvent.model.js';

export class AdminEventsService {
  async listEvents(query: AdminEventsQuery): Promise<{
    items: AdminEventMonitorItem[];
    total: number;
    page: number;
    limit: number;
  }> {
    const filter: Record<string, unknown> = {};
    if (query.studioId && mongoose.isValidObjectId(query.studioId)) {
      filter.studioId = new mongoose.Types.ObjectId(query.studioId);
    }
    if (query.status) {
      filter.status = String(query.status);
    }
    if (query.eventType) {
      filter.eventType = String(query.eventType);
    }
    if (query.search) {
      const escaped = String(query.search).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      const regex = new RegExp(escaped, 'i');
      filter.$or = mongoose.trusted([
        { title: regex },
        { city: regex },
        { slug: regex },
        { customEventTypeLabel: regex },
      ]);
    }

    const skip = (query.page - 1) * query.limit;
    const [events, total] = await Promise.all([
      EventModel.find(filter).sort({ createdAt: -1 }).skip(skip).limit(query.limit).lean(),
      EventModel.countDocuments(filter),
    ]);

    if (events.length === 0) {
      return { items: [], total, page: query.page, limit: query.limit };
    }

    const studioIds = [...new Set(events.map((e) => e.studioId))];
    const eventIds = events.map((e) => e._id);

    const [studios, quotas, subCounts, assignCounts, qrCounts] = await Promise.all([
      StudioModel.find({ _id: mongoose.trusted({ $in: studioIds }) }).lean(),
      StudioQuotaModel.find({ studioId: mongoose.trusted({ $in: studioIds }) }).lean(),
      SubEventModel.aggregate<{ _id: mongoose.Types.ObjectId; count: number }>([
        { $match: { eventId: { $in: eventIds }, status: { $ne: 'archived' } } },
        { $group: { _id: '$eventId', count: { $sum: 1 } } },
      ]),
      EventAssignmentModel.aggregate<{ _id: mongoose.Types.ObjectId; count: number }>([
        { $match: { eventId: { $in: eventIds }, status: 'active' } },
        { $group: { _id: '$eventId', count: { $sum: 1 } } },
      ]),
      EventAccessLinkModel.aggregate<{ _id: mongoose.Types.ObjectId; count: number }>([
        { $match: { eventId: { $in: eventIds }, status: 'active' } },
        { $group: { _id: '$eventId', count: { $sum: 1 } } },
      ]),
    ]);

    const studioMap = new Map(studios.map((s) => [String(s._id), s]));
    const quotaMap = new Map(quotas.map((q) => [String(q.studioId), q]));
    const subMap = new Map(subCounts.map((c) => [String(c._id), c.count]));
    const assignMap = new Map(assignCounts.map((c) => [String(c._id), c.count]));
    const qrMap = new Map(qrCounts.map((c) => [String(c._id), c.count]));

    const items: AdminEventMonitorItem[] = events.map((e) => {
      const studio = studioMap.get(String(e.studioId));
      const quota = quotaMap.get(String(e.studioId));
      return {
        id: String(e._id),
        studioId: String(e.studioId),
        studioName: studio?.name ?? 'Unknown Studio',
        studioSlug: studio?.slug ?? 'unknown',
        studioStatus: studio?.status ?? 'active',
        title: e.title,
        slug: e.slug,
        eventType: e.eventType,
        customEventTypeLabel: e.customEventTypeLabel,
        status: e.status,
        city: e.city,
        startAt: e.startAt.toISOString(),
        endAt: e.endAt.toISOString(),
        subEventCount: subMap.get(String(e._id)) ?? 0,
        assignedTeamCount: assignMap.get(String(e._id)) ?? 0,
        activeQrCount: qrMap.get(String(e._id)) ?? 0,
        studioUsedEvents: quota?.usedEvents ?? 0,
        studioMaxEvents: quota?.maxEvents ?? 25,
        createdAt: e.createdAt.toISOString(),
      };
    });

    return { items, total, page: query.page, limit: query.limit };
  }

  async getSummary(): Promise<AdminEventMonitorSummary> {
    const [grouped, totalSubEvents, totalActiveQrLinks, studioDistinct] = await Promise.all([
      EventModel.aggregate<{ _id: string; count: number }>([
        { $group: { _id: '$status', count: { $sum: 1 } } },
      ]),
      SubEventModel.countDocuments({ status: mongoose.trusted({ $ne: 'archived' }) }),
      EventAccessLinkModel.countDocuments({ status: 'active' }),
      EventModel.distinct('studioId'),
    ]);

    const byStatus: Record<string, number> = {};
    let totalEvents = 0;
    for (const row of grouped) {
      byStatus[row._id] = row.count;
      totalEvents += row.count;
    }

    return {
      totalEvents,
      byStatus,
      totalSubEvents,
      totalActiveQrLinks,
      studiosWithEvents: studioDistinct.length,
    };
  }
}
