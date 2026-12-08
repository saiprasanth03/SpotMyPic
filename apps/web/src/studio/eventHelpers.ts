import { BUILT_IN_EVENT_TYPES } from '@spotmypic/configuration';
import type { EventStatus, SubEventStatus } from '@spotmypic/shared-types';
import type { BadgeProps } from '@spotmypic/ui';

export const EVENT_STATUS_TONES: Record<EventStatus | SubEventStatus, NonNullable<BadgeProps['tone']>> = {
  draft: 'neutral',
  scheduled: 'info',
  live: 'success',
  paused: 'warning',
  completed: 'info',
  expired: 'warning',
  archived: 'neutral',
  cancelled: 'danger',
};

export function formatEventCategory(eventType: string, customLabel?: string): string {
  if (eventType === 'custom' && customLabel) {
    return customLabel;
  }
  const match = BUILT_IN_EVENT_TYPES.find((t) => t.key === eventType);
  return match ? match.label : eventType.replace(/_/g, ' ');
}

export function toLocalDateTimeInput(iso?: string): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB', 'TB'];
  const idx = Math.min(units.length - 1, Math.floor(Math.log(bytes) / Math.log(1024)));
  const val = bytes / Math.pow(1024, idx);
  return `${val >= 100 || idx === 0 ? Math.round(val) : val.toFixed(1)} ${units[idx]}`;
}
