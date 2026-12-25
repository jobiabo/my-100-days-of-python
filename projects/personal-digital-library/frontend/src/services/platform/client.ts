import type { Services } from '../../app/services';
import { resolveApiBaseUrl } from '../api/client';

export interface Category {
  id: string;
  name: string;
}
export interface Book {
  id: string;
  title: string;
  author: string;
  description: string;
  language: string;
  categoryId: string;
  category: string;
  status: 'DRAFT' | 'PUBLISHED' | 'WITHDRAWN' | 'TAKEDOWN';
  featured: boolean;
  rightsBasis: string;
  rightsConfirmed?: boolean;
  coverUrl: string;
  contentHash: string;
  fileSize: number;
  fileVersion: number;
  pageCount: number;
  publishedAt: string | null;
  readers: number;
}
export interface Result<T> {
  items: T[];
  total: number;
  page: number;
  size: number;
}
export interface AdminUser {
  id: string;
  fullName: string;
  email: string;
  role: string;
  status: string;
  createdAt: string;
  lastLoginAt: string | null;
}
export interface Point {
  label: string;
  value: number;
}
export interface Overview {
  totals: Record<string, number>;
  registrations: Point[];
  activeUsers: Point[];
  engagement: Point[];
  recentUsers: AdminUser[];
  recentBooks: Book[];
}

export const platformUrl = (path: string) =>
  `${resolveApiBaseUrl(import.meta.env.VITE_API_BASE_URL)}/v1${path}`;

export async function platformRequest<T>(
  path: string,
  init: RequestInit = {},
  services?: Services,
): Promise<T> {
  const headers = new Headers(init.headers);
  headers.set('Accept', 'application/json');
  if (services) {
    const info = await services.auth.getSession(init.signal ?? undefined);
    if (!info.authenticated || info.user.id !== services.identity)
      throw new Error('Sign in to this account again to continue.');
    headers.set('X-CSRF-Token', info.csrfToken);
  }
  const response = await fetch(platformUrl(path), {
    ...init,
    headers,
    credentials: 'same-origin',
    cache: 'no-store',
  });
  if (!response.ok) {
    const data = (await response.json().catch(() => null)) as {
      error?: { message?: string };
    } | null;
    throw new Error(data?.error?.message ?? `Request failed (${response.status}).`);
  }
  return (await response.json()) as T;
}
export const jsonRequest = (method: string, body?: unknown): RequestInit => ({
  method,
  headers: { 'Content-Type': 'application/json' },
  ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
});
