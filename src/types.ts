export type DMHYOrder = 'date-desc' | 'date-asc' | 'rel';

export interface DMHYQuery {
  keyword?: string;
  sort_id?: string | number;
  team_id?: string | number;
  user_id?: string | number;
  order?: DMHYOrder;
  page?: string | number;
}

export interface NormalizedQuery {
  keyword: string;
  sort_id: string;
  team_id: string;
  user_id: string;
  order: DMHYOrder;
  page: number;
}

export interface DMHYItem {
  /** Complete topic slug, preserving the 1.x ID convention. */
  id: string;
  title: string;
  group?: string;
  groupId?: string;
  time?: string;
  category?: string;
  categoryId?: string;
  uploader?: string;
  uploaderId?: string;
  seeder?: number;
  leecher?: number;
  completed?: number;
  size?: number;
  magnet?: string;
  color?: string;
}

export type EelItem = DMHYItem;

export interface SearchOption {
  value: string;
  label: string;
  color?: string;
}

export interface SearchOptions {
  categories: SearchOption[];
  groups: SearchOption[];
  orders: SearchOption[];
}

export interface ListMeta {
  fetchedAt: string;
  expiresAt: string;
  staleUntil: string;
  cache: 'hit' | 'miss' | 'coalesced' | 'stale';
  stale: boolean;
}

export interface ListResult {
  data: DMHYItem[];
  meta: ListMeta;
}

export type TopicContentTag =
  | 'paragraph'
  | 'container'
  | 'strong'
  | 'emphasis'
  | 'underline'
  | 'strike'
  | 'blockquote'
  | 'pre'
  | 'code'
  | 'unorderedList'
  | 'orderedList'
  | 'listItem'
  | 'heading';

/** Render as text/components, never as raw HTML. Images deliberately have no URL. */
export type TopicContentNode =
  | { type: 'text'; text: string }
  | { type: 'break' }
  | { type: 'element'; tag: TopicContentTag; children: TopicContentNode[] }
  | { type: 'link'; url: string; children: TopicContentNode[] }
  | { type: 'image'; alt: string; status: 'unsupported' };

export interface TopicFile {
  /** Display-only upstream relative path; never use it as a local filesystem path. */
  path: string;
  name: string;
  size?: number;
}

export interface DMHYTopic extends DMHYItem {
  /** Fixed-origin canonical URL, with the complete encoded slug. */
  url: string;
  description: TopicContentNode[];
  /** Absent if missing or names are incomplete; [] only for a recognized empty list. */
  files?: TopicFile[];
  /** The entire list is omitted if any file/directory name is missing. Invalid markup still throws. */
  filesUnavailableReason?: 'missing-name';
  /** Lowercase 40-character hexadecimal BTIH, when a valid magnet is available. */
  infoHash?: string;
  torrent?: { url: string; access: 'members-only' | 'unknown' };
  imagePolicy: 'unsupported';
}

export interface TopicResult {
  data: DMHYTopic;
  meta: ListMeta;
}

export interface OptionsResult {
  data: SearchOptions;
  meta: { source: 'static'; snapshot: string };
}

export interface CallOptions {
  signal?: AbortSignal;
}

export interface DMHYClient {
  getList(query?: DMHYQuery, options?: CallOptions): Promise<ListResult>;
  getTopic(slug: string, options?: CallOptions): Promise<TopicResult>;
  getOptions(): Promise<OptionsResult>;
  close(): Promise<void>;
}
