import pino from 'pino';

export function createLogger(nodeEnv: string) {
  return pino({
    level: nodeEnv === 'test' ? 'silent' : nodeEnv === 'production' ? 'info' : 'debug',
    redact: {
      paths: [
        'req.headers.authorization',
        'req.body.password',
        'req.body.refreshToken',
        'req.body.otp',
        '*.passwordHash',
      ],
      censor: '[REDACTED]',
    },
  });
}
