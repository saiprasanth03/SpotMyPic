export interface AIHealthStatus {
  provider: string;
  healthy: boolean;
  mode: 'mock' | 'managed' | 'self_hosted';
}

export interface IAIProvider {
  readonly name: string;
  healthCheck(): Promise<AIHealthStatus>;
  buildEventCollectionId(studioId: string, eventId: string): string;
}

export class MockAIProvider implements IAIProvider {
  readonly name = 'mock';

  async healthCheck(): Promise<AIHealthStatus> {
    return { provider: this.name, healthy: true, mode: 'mock' };
  }

  buildEventCollectionId(studioId: string, eventId: string): string {
    return `mock_studio_${studioId}_event_${eventId}`;
  }
}
