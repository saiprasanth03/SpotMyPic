import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import fsSync from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { SpotMyPicApiClient, ApiClientError } from '@spotmypic/sdk';
import type {
  AuthenticatedActor,
  DeviceAuthorizedEventDto,
  DevicePairResponseData,
  StorageUsageSummary,
  StudioDeviceSummary,
} from '@spotmypic/shared-types';
import type { DiagnosticLogger } from '../diagnostics/logger.js';

export interface StoredDeviceVault {
  deviceId: string;
  studioId: string;
  userId: string;
  accessToken: string;
  refreshToken: string;
  deviceSummary: StudioDeviceSummary;
  actor: AuthenticatedActor;
}

export interface SecretCipherAdapter {
  isOsBacked(): boolean;
  encryptString(plaintext: string): Buffer;
  decryptString(ciphertext: Buffer): string;
}

/**
 * Fallback AES-256-GCM vault cipher for non-Electron unit tests (when running directly inside Vitest Node).
 * Inside Electron Main, `ElectronSafeStorageAdapter` wraps Electron's `safeStorage` (DPAPI on Windows / Keychain on macOS).
 */
export class MachineFallbackCipherAdapter implements SecretCipherAdapter {
  private readonly key: Buffer;

  constructor(vaultSaltDir: string) {
    const material = `${os.hostname()}|${os.userInfo().username}|${path.resolve(vaultSaltDir)}|lumina-sync-v1`;
    this.key = crypto.scryptSync(material, 'spotmypic-desktop-vault', 32);
  }

  isOsBacked(): boolean {
    return false;
  }

  encryptString(plaintext: string): Buffer {
    const iv = crypto.randomBytes(12);
    const cipher = crypto.createCipheriv('aes-256-gcm', this.key, iv);
    const enc = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
    const tag = cipher.getAuthTag();
    return Buffer.concat([Buffer.from('LGCM'), iv, tag, enc]);
  }

  decryptString(ciphertext: Buffer): string {
    if (ciphertext.subarray(0, 4).toString('ascii') !== 'LGCM' || ciphertext.length < 32) {
      throw new Error('Invalid vault cipher header');
    }
    const iv = ciphertext.subarray(4, 16);
    const tag = ciphertext.subarray(16, 32);
    const payload = ciphertext.subarray(32);
    const decipher = crypto.createDecipheriv('aes-256-gcm', this.key, iv);
    decipher.setAuthTag(tag);
    return Buffer.concat([decipher.update(payload), decipher.final()]).toString('utf8');
  }
}

export class DeviceAuthManager {
  private readonly vaultPath: string;
  private readonly cipher: SecretCipherAdapter;
  private readonly logger?: DiagnosticLogger;
  private apiBaseUrl: string;
  private vault: StoredDeviceVault | null = null;
  private refreshPromise: Promise<void> | null = null;
  private heartbeatTimer: NodeJS.Timeout | null = null;
  revokedReason: string | null = null;

  constructor(params: {
    appDataRoot: string;
    apiBaseUrl: string;
    cipher?: SecretCipherAdapter;
    logger?: DiagnosticLogger;
  }) {
    this.vaultPath = path.join(path.resolve(params.appDataRoot), 'device-vault.enc');
    this.apiBaseUrl = params.apiBaseUrl.replace(/\/$/, '');
    this.cipher = params.cipher ?? new MachineFallbackCipherAdapter(params.appDataRoot);
    this.logger = params.logger;
  }

  setApiBaseUrl(url: string): void {
    this.apiBaseUrl = url.replace(/\/$/, '');
  }

  isOsSecureStorageAvailable(): boolean {
    return this.cipher.isOsBacked();
  }

  getClient(): SpotMyPicApiClient {
    return new SpotMyPicApiClient({
      baseUrl: this.apiBaseUrl,
      getAccessToken: () => this.vault?.accessToken ?? null,
    });
  }

  getState(): {
    authenticated: boolean;
    revokedReason: string | null;
    osSecureStorage: boolean;
    device: StudioDeviceSummary | null;
    actor: AuthenticatedActor | null;
  } {
    return {
      authenticated: Boolean(this.vault) && !this.revokedReason,
      revokedReason: this.revokedReason,
      osSecureStorage: this.cipher.isOsBacked(),
      device: this.vault?.deviceSummary ?? null,
      actor: this.vault?.actor ?? null,
    };
  }

  getAccessToken(): string | null {
    return this.vault?.accessToken ?? null;
  }

  getApiBaseUrl(): string {
    return this.apiBaseUrl;
  }

  private async persistVault(): Promise<void> {
    if (!this.vault) return;
    await fs.mkdir(path.dirname(this.vaultPath), { recursive: true });
    const encrypted = this.cipher.encryptString(JSON.stringify(this.vault));
    await fs.writeFile(this.vaultPath, encrypted);
  }

  async loadStoredSession(): Promise<boolean> {
    if (!fsSync.existsSync(this.vaultPath)) return false;
    try {
      const raw = await fs.readFile(this.vaultPath);
      const parsed = JSON.parse(this.cipher.decryptString(raw)) as StoredDeviceVault;
      if (parsed?.deviceId && parsed?.accessToken && parsed?.refreshToken) {
        this.vault = parsed;
        return true;
      }
    } catch (err) {
      this.logger?.warn('device-auth', 'Failed to decrypt stored device credentials; pairing required', {
        error: (err as Error).message,
      });
    }
    return false;
  }

  async pair(params: {
    email: string;
    password: string;
    deviceName: string;
    studioId?: string;
    studioSlug?: string;
    appVersion?: string;
  }): Promise<DevicePairResponseData> {
    const client = new SpotMyPicApiClient({ baseUrl: this.apiBaseUrl });
    const fingerprint = crypto
      .createHash('sha256')
      .update(`${os.hostname()}|${process.platform}|${os.arch()}`)
      .digest('hex');

    const res = await client.pairDevice({
      email: params.email,
      password: params.password,
      studioId: params.studioId,
      studioSlug: params.studioSlug,
      deviceName: params.deviceName,
      platform:
        process.platform === 'win32' || process.platform === 'darwin' || process.platform === 'linux'
          ? process.platform
          : 'unknown',
      osVersion: `${os.platform()} ${os.release()}`,
      appVersion: params.appVersion ?? '0.1.0',
      deviceFingerprintHash: fingerprint,
      existingDeviceId: this.vault?.deviceId,
    });

    if (res.requiresStudioSelection) {
      return res;
    }

    if (res.device && res.actor && res.tokens) {
      this.revokedReason = null;
      this.vault = {
        deviceId: res.device.deviceId,
        studioId: res.device.studioId,
        userId: res.actor.id,
        accessToken: res.tokens.accessToken,
        refreshToken: res.tokens.refreshToken,
        deviceSummary: res.device,
        actor: res.actor,
      };
      await this.persistVault();
      this.logger?.info('device-auth', 'Device paired securely', {
        deviceId: res.device.deviceId,
        studioId: res.device.studioId,
      });
    }

    return res;
  }

  async refreshSession(): Promise<void> {
    if (!this.vault) throw new Error('Device not paired');
    if (this.refreshPromise) return this.refreshPromise;

    this.refreshPromise = (async () => {
      try {
        const client = new SpotMyPicApiClient({ baseUrl: this.apiBaseUrl });
        const refreshed = await client.refreshDeviceSession({
          refreshToken: this.vault!.refreshToken,
          deviceId: this.vault!.deviceId,
        });
        this.revokedReason = null;
        this.vault = {
          deviceId: refreshed.device.deviceId,
          studioId: refreshed.device.studioId,
          userId: refreshed.actor.id,
          accessToken: refreshed.tokens.accessToken,
          refreshToken: refreshed.tokens.refreshToken,
          deviceSummary: refreshed.device,
          actor: refreshed.actor,
        };
        await this.persistVault();
      } catch (err) {
        if (
          err instanceof ApiClientError &&
          ['DEVICE_REVOKED', 'DEVICE_SUSPENDED', 'STUDIO_SUSPENDED', 'MEMBERSHIP_INACTIVE', 'SESSION_REVOKED'].includes(
            err.code
          )
        ) {
          this.revokedReason = err.message;
          this.logger?.warn('device-auth', 'Device authorization revoked or suspended on refresh', {
            code: err.code,
          });
        }
        throw err;
      } finally {
        this.refreshPromise = null;
      }
    })();

    return this.refreshPromise;
  }

  async executeAuthorized<T>(fn: (client: SpotMyPicApiClient) => Promise<T>): Promise<T> {
    if (!this.vault) {
      throw new Error('Device not paired');
    }
    try {
      return await fn(this.getClient());
    } catch (err) {
      if (err instanceof ApiClientError) {
        if (
          ['DEVICE_REVOKED', 'DEVICE_SUSPENDED', 'STUDIO_SUSPENDED', 'MEMBERSHIP_INACTIVE'].includes(
            err.code
          )
        ) {
          this.revokedReason = err.message;
          throw err;
        }
        if (err.status === 401 || err.code === 'TOKEN_INVALID') {
          await this.refreshSession();
          return fn(this.getClient());
        }
      }
      throw err;
    }
  }

  async sendHeartbeat(params: { activeEventId?: string | null; pendingUploadCount: number }): Promise<StudioDeviceSummary> {
    const res = await this.executeAuthorized((client) =>
      client.deviceHeartbeat({
        deviceId: this.vault?.deviceId,
        appVersion: '0.1.0',
        osVersion: `${os.platform()} ${os.release()}`,
        activeEventId: params.activeEventId ?? null,
        pendingUploadCount: params.pendingUploadCount,
      })
    );
    if (this.vault) {
      this.vault.deviceSummary = res.device;
      await this.persistVault();
    }
    return res.device;
  }

  startHeartbeatLoop(getStatus: () => { activeEventId?: string | null; pendingUploadCount: number }): void {
    this.stopHeartbeatLoop();
    this.heartbeatTimer = setInterval(() => {
      if (!this.vault || this.revokedReason) return;
      void this.sendHeartbeat(getStatus()).catch(() => {});
    }, 60_000);
    this.heartbeatTimer.unref?.();
  }

  stopHeartbeatLoop(): void {
    if (this.heartbeatTimer) {
      clearInterval(this.heartbeatTimer);
      this.heartbeatTimer = null;
    }
  }

  async fetchAuthorizedEvents(): Promise<{
    events: DeviceAuthorizedEventDto[];
    canUploadPhoto: boolean;
    canUploadVideo: boolean;
  }> {
    return this.executeAuthorized((client) => client.getDeviceAuthorizedEvents());
  }

  async fetchStorageUsage(): Promise<{ storage: StorageUsageSummary; device: StudioDeviceSummary | null }> {
    return this.executeAuthorized((client) => client.getDeviceUsage(this.vault?.deviceId));
  }

  async logout(): Promise<void> {
    this.stopHeartbeatLoop();
    if (this.vault) {
      try {
        await this.getClient().logoutDevice({
          refreshToken: this.vault.refreshToken,
          deviceId: this.vault.deviceId,
        });
      } catch {
        // Ignore network errors on local logout
      }
    }
    this.vault = null;
    this.revokedReason = null;
    await fs.rm(this.vaultPath, { force: true }).catch(() => {});
  }
}
