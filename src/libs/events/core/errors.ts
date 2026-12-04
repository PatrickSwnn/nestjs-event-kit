export class UndecodableEventError extends Error {
  constructor(
    message: string,
    readonly cause?: unknown,
  ) {
    super(message);
    this.name = 'UndecodableEventError';
  }
}

export class NonRetryableError extends Error {
  constructor(
    message: string,
    readonly cause?: unknown,
  ) {
    super(message);
    this.name = 'NonRetryableError';
  }
}

export class InvalidEventPayloadError extends Error {
  constructor(
    readonly eventType: string,
    readonly reason: string,
  ) {
    super(`Invalid payload for event "${eventType}": ${reason}`);
    this.name = 'InvalidEventPayloadError';
  }
}
