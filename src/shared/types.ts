export type LinkStatus = 'active' | 'expired';

export interface LinkInfo {
  slug: string;
  shortUrl: string;
  url: string;
  createdAt: number;
  expiresAt: number | null;
  hasPassword: boolean;
  status: LinkStatus;
}

export interface CreateLinkBody {
  url: string;
  alias?: string;
  password?: string;
  /** Epoch en milisegundos */
  expiresAt?: number | null;
}

export interface CreatedLink extends LinkInfo {
  /** Clave privada de gestión. Solo se entrega una vez. */
  manageKey: string;
}

export interface Bucket {
  key: string;
  clicks: number;
}

export interface Stats {
  link: LinkInfo;
  days: number;
  total: number;
  period: number;
  bots: number;
  lastClickAt: number | null;
  series: Bucket[];
  countries: Bucket[];
  devices: Bucket[];
  browsers: Bucket[];
  systems: Bucket[];
  referrers: Bucket[];
}

export interface ApiError {
  error: string;
  message: string;
}

export const ALIAS_PATTERN = /^[A-Za-z0-9_-]{3,32}$/;
export const PASSWORD_MIN = 4;
export const PASSWORD_MAX = 128;
export const URL_MAX = 2048;

export interface LinkSummary extends LinkInfo {
  clicks: number;
}
