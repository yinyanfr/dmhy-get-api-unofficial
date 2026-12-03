import { DMHYError } from './errors.js';

export const TOPIC_LIMITS = Object.freeze({
  slugLength: 512,
  encodedSlugLength: 2048,
  htmlBytes: 5 * 1024 * 1024,
  contentNodes: 5000,
  contentDepth: 32,
  contentTextLength: 200_000,
  files: 10_000,
  fileNodes: 100_000,
  fileDepth: 32,
  fileTextLength: 1_000_000,
  filePathLength: 4096,
});

/** Accept a full slug, optionally percent-encoded once; never a path or URL. */
export function normalizeTopicSlug(input: string): string {
  const invalid = () => new DMHYError('INVALID_QUERY', '资源 slug 无效');
  if (typeof input !== 'string' || input.length > TOPIC_LIMITS.encodedSlugLength) throw invalid();
  let decoded: string;
  try {
    decoded = decodeURIComponent(input);
  } catch {
    throw invalid();
  }
  if (
    decoded.length > TOPIC_LIMITS.slugLength ||
    !/^[1-9]\d{0,19}_[\p{L}\p{M}\p{N}_!().,'~+\-[\]]+$/u.test(decoded) ||
    decoded.includes('..') ||
    /\.html$/i.test(decoded)
  )
    throw invalid();
  const normalized = encodeURIComponent(decoded).replace(
    /[!'()*]/g,
    (char) => `%${char.charCodeAt(0).toString(16).toUpperCase()}`,
  );
  if (normalized.length > TOPIC_LIMITS.encodedSlugLength) throw invalid();
  return normalized;
}

export function topicURL(slug: string): URL {
  return new URL(`https://share.dmhy.org/topics/view/${normalizeTopicSlug(slug)}.html`);
}
