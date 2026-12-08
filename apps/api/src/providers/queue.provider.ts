import { SQSClient, SendMessageCommand } from '@aws-sdk/client-sqs';

export interface QueueMessage<T = unknown> {
  id: string;
  queue: string;
  payload: T;
  enqueuedAt: string;
}

export interface IQueueProvider {
  readonly name: 'local' | 'sqs';
  enqueue<T>(queue: string, payload: T): Promise<QueueMessage<T>>;
  getPendingCount(queue: string): number;
}

export class LocalQueueProvider implements IQueueProvider {
  readonly name = 'local' as const;
  private readonly queues = new Map<string, QueueMessage[]>();

  async enqueue<T>(queue: string, payload: T): Promise<QueueMessage<T>> {
    const message: QueueMessage<T> = {
      id: `${queue}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
      queue,
      payload,
      enqueuedAt: new Date().toISOString(),
    };
    const list = this.queues.get(queue) ?? [];
    list.push(message);
    this.queues.set(queue, list);
    return message;
  }

  getPendingCount(queue: string): number {
    return this.queues.get(queue)?.length ?? 0;
  }
}

export class SqsQueueProvider implements IQueueProvider {
  readonly name = 'sqs' as const;
  private readonly queueUrl: string;
  private readonly client: SQSClient;

  constructor(region: string, queueUrl: string, client?: SQSClient) {
    this.queueUrl = queueUrl;
    this.client = client ?? new SQSClient({ region });
  }

  async enqueue<T>(queue: string, payload: T): Promise<QueueMessage<T>> {
    const out = await this.client.send(
      new SendMessageCommand({
        QueueUrl: this.queueUrl,
        MessageBody: JSON.stringify({ queue, payload }),
      })
    );
    return {
      id: out.MessageId || `sqs-${Date.now()}`,
      queue,
      payload,
      enqueuedAt: new Date().toISOString(),
    };
  }

  getPendingCount(): number {
    return 0;
  }
}
