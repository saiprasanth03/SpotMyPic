export function assertTrustedIpcSender(senderUrl: string | undefined): void {
  if (!senderUrl) {
    throw new Error('Missing IPC sender frame URL');
  }
  const devUrl = process.env.LUMINASYNC_RENDERER_URL || 'http://localhost:5174';
  const ok = senderUrl.startsWith('file://') || senderUrl.startsWith(devUrl);
  if (!ok) {
    throw new Error(`Untrusted IPC sender blocked: ${senderUrl}`);
  }
}
