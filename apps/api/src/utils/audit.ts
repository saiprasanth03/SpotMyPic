import { AuditLogModel } from '../models/auditLog.model.js';
import { sha256Hex } from './password.js';

export interface RecordAuditParams {
  studioId: string | null;
  actorType: string;
  actorId: string;
  action: string;
  resourceType: string;
  resourceId?: string;
  outcome: 'success' | 'denied' | 'error';
  requestId?: string;
  ipAddress?: string;
  metadata?: Record<string, unknown>;
}

export async function recordAudit(params: RecordAuditParams): Promise<void> {
  await AuditLogModel.create({
    studioId: params.studioId,
    actorType: params.actorType,
    actorId: params.actorId,
    action: params.action,
    resourceType: params.resourceType,
    resourceId: params.resourceId,
    outcome: params.outcome,
    requestId: params.requestId,
    ipAddressHash: params.ipAddress ? sha256Hex(params.ipAddress) : undefined,
    metadata: params.metadata,
  });
}
