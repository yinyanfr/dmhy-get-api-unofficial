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

export interface OptionsResult {
  data: SearchOptions;
  meta: { source: 'static'; snapshot: string };
}

export interface CallOptions {
  signal?: AbortSignal;
}

export interface DMHYClient {
  getList(query?: DMHYQuery, options?: CallOptions): Promise<ListResult>;
  getOptions(): Promise<OptionsResult>;
  close(): Promise<void>;
}
