import fs from 'node:fs/promises';
import fsSync from 'node:fs';
import os from 'node:os';
import path from 'node:path';

export type DiagnosticLevel = 'debug' | 'info' | 'warn' | 'error';

export interface DiagnosticEntry {
  timestamp: string;
  level: DiagnosticLevel;
  component: string;
  message: string;
  meta?: Record<string, unknown>;
}

const SENSITIVE_KEY_REGEX =
  /^(password|pass|token|accessToken|refreshToken|authorization|secret|awsSecret|awsAccessKey|signedUrl|uploadUrl|url)$/i;

const SECRET_STRING_PATTERNS: Array<[RegExp, string]> = [
  [/Bearer\s+[A-Za-z0-9._-]+/gi, 'Bearer [REDACTED]'],
  [/([?&](?:token|signature|X-Amz-Signature|X-Amz-Credential|X-Amz-Security-Token)=)[^&\s]+/gi, '$1[REDACTED]'],
  [/eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}/g, '[JWT_REDACTED]'],
  [/AKIA[0-9A-Z]{16}/g, '[AWS_KEY_REDACTED]'],
];

export function redactString(input: string, redactHomePath = false): string {
  let out = input;
  for (const [pattern, replacement] of SECRET_STRING_PATTERNS) {
    out = out.replace(pattern, replacement);
  }
  if (redactHomePath) {
    const home = os.homedir();
    if (home && home.length > 3) {
      out = out.split(home).join('~');
    }
  }
  return out;
}

export function sanitizeDiagnosticMeta(
  value: unknown,
  redactHomePath = false,
  depth = 0
): unknown {
  if (depth > 5) return '[MAX_DEPTH]';
  if (value === null || value === undefined) return value;
  if (typeof value === 'string') return redactString(value, redactHomePath);
  if (typeof value === 'number' || typeof value === 'boolean') return value;
  if (value instanceof Error) {
    return {
      name: value.name,
      message: redactString(value.message, redactHomePath),
    };
  }
  if (Array.isArray(value)) {
    return value.slice(0, 50).map((v) => sanitizeDiagnosticMeta(v, redactHomePath, depth + 1));
  }
  if (typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      if (SENSITIVE_KEY_REGEX.test(k)) {
        out[k] = '[REDACTED]';
      } else {
        out[k] = sanitizeDiagnosticMeta(v, redactHomePath, depth + 1);
      }
    }
    return out;
  }
  return String(value);
}

export class DiagnosticLogger {
  private readonly logsDir: string;
  private readonly logFile: string;
  private readonly ringBuffer: DiagnosticEntry[] = [];
  private readonly maxRingEntries = 400;
  private readonly maxFileBytes = 5 * 1024 * 1024;

  constructor(logsDir: string) {
    this.logsDir = path.resolve(logsDir);
    this.logFile = path.join(this.logsDir, 'desktop-sync.log');
    fsSync.mkdirSync(this.logsDir, { recursive: true });
  }

  private write(level: DiagnosticLevel, component: string, message: string, meta?: Record<string, unknown>) {
    const entry: DiagnosticEntry = {
      timestamp: new Date().toISOString(),
      level,
      component,
      message: redactString(message),
      meta: meta ? (sanitizeDiagnosticMeta(meta) as Record<string, unknown>) : undefined,
    };

    this.ringBuffer.push(entry);
    if (this.ringBuffer.length > this.maxRingEntries) {
      this.ringBuffer.shift();
    }

    const line = JSON.stringify(entry) + '\n';
    void this.appendLine(line);
  }

  private async appendLine(line: string): Promise<void> {
    try {
      await fs.mkdir(this.logsDir, { recursive: true });
      if (fsSync.existsSync(this.logFile)) {
        const st = await fs.stat(this.logFile).catch(() => null);
        if (st && st.size >= this.maxFileBytes) {
          const rotated = path.join(this.logsDir, 'desktop-sync.prev.log');
          await fs.rm(rotated, { force: true }).catch(() => {});
          await fs.rename(this.logFile, rotated).catch(() => {});
        }
      }
      await fs.appendFile(this.logFile, line, 'utf8');
    } catch {
      // Diagnostic logging must never crash sync pipeline
    }
  }

  debug(component: string, message: string, meta?: Record<string, unknown>) {
    this.write('debug', component, message, meta);
  }

  info(component: string, message: string, meta?: Record<string, unknown>) {
    this.write('info', component, message, meta);
  }

  warn(component: string, message: string, meta?: Record<string, unknown>) {
    this.write('warn', component, message, meta);
  }

  error(component: string, message: string, meta?: Record<string, unknown>) {
    this.write('error', component, message, meta);
  }

  getRecentEntries(limit = 150): DiagnosticEntry[] {
    return this.ringBuffer.slice(-limit).reverse();
  }

  exportSanitizedReport(diagnosticsSummary: Record<string, unknown>): string {
    const payload = {
      exportedAt: new Date().toISOString(),
      privacyNotice:
        'Tokens, passwords, signed URLs, and personal home-directory prefixes have been automatically redacted.',
      environment: sanitizeDiagnosticMeta(diagnosticsSummary, true),
      recentEntries: this.ringBuffer.map((e) => sanitizeDiagnosticMeta(e, true)),
    };
    return JSON.stringify(payload, null, 2);
  }

  getLogsDirectory(): string {
    return this.logsDir;
  }
}
