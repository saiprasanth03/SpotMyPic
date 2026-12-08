import type { Logger } from 'pino';

export interface IOtpProvider {
  readonly name: string;
  sendOtp(phoneE164: string, code: string, locale: string): Promise<{ messageId: string }>;
}

export class MockOtpProvider implements IOtpProvider {
  readonly name = 'mock';
  private readonly logger: Logger;
  private readonly nodeEnv: string;

  constructor(logger: Logger, nodeEnv: string) {
    this.logger = logger;
    this.nodeEnv = nodeEnv;
  }

  async sendOtp(phoneE164: string, code: string, locale: string): Promise<{ messageId: string }> {
    if (this.nodeEnv === 'production') {
      throw new Error('MockOtpProvider cannot be used in production');
    }
    this.logger.debug(
      { phoneE164, locale, devOnlyOtpCode: code },
      'Mock OTP dispatched (development/test only)'
    );
    return { messageId: `mock-otp-${Date.now()}` };
  }
}
