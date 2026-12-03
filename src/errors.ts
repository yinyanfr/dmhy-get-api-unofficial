export type DMHYErrorCode =
  | 'INVALID_QUERY'
  | 'TOPIC_NOT_FOUND'
  | 'NETWORK_ERROR'
  | 'UPSTREAM_TIMEOUT'
  | 'UPSTREAM_STATUS'
  | 'UPSTREAM_BLOCKED'
  | 'RESPONSE_TOO_LARGE'
  | 'PARSE_ERROR'
  | 'OVERLOADED'
  | 'COOLDOWN'
  | 'ABORTED'
  | 'CLOSED';

export class DMHYError extends Error {
  constructor(
    public readonly code: DMHYErrorCode,
    message: string,
    public readonly retryAfterMs?: number,
    public readonly upstreamStatus?: number,
  ) {
    super(message);
    this.name = 'DMHYError';
  }
}

export function abortError(): DMHYError {
  return new DMHYError('ABORTED', '请求已取消');
}
