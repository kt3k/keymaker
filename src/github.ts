import { fromBase64, toBase64, utf8 } from './bytes.ts';
import { seal } from './sealedbox.ts';

export interface Secret {
  name: string;
  value: string;
}

const API = 'https://api.github.com';

export function isRepo(s: string): boolean {
  const m = /^[A-Za-z0-9][A-Za-z0-9_-]*\/([A-Za-z0-9._-]+)$/.exec(s);
  return m !== null && m[1] !== '.' && m[1] !== '..';
}

export const isSecretName = (s: string): boolean =>
  /^[A-Za-z_][A-Za-z0-9_]*$/.test(s) && !/^GITHUB_/i.test(s);

/** Only fine-grained tokens: a classic one would reach every repository. */
export const isFineGrainedToken = (s: string): boolean => /^github_pat_[A-Za-z0-9_]+$/.test(s);

export function newTokenUrl(repo: string): string {
  const q = new URLSearchParams({
    name: `Keymaker ${new Date().toISOString().slice(0, 16)}`,
    description: `Stores secrets in ${repo}. Safe to delete.`,
    target_name: repo.split('/')[0],
    expires_in: '1',
    secrets: 'write',
  });
  return `https://github.com/settings/personal-access-tokens/new?${q}`;
}
export const TOKENS_URL = 'https://github.com/settings/personal-access-tokens';
export const newSecretUrl = (repo: string) =>
  `https://github.com/${repo}/settings/secrets/actions/new`;

/** status 0: the browser got no answer (offline, or CORS refused it). */
export class GitHubError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

async function request(
  method: string,
  path: string,
  token: string | null,
  body?: unknown,
): Promise<Response> {
  const headers: Record<string, string> = { Accept: 'application/vnd.github+json' };
  if (token) headers.Authorization = `Bearer ${token}`;
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  try {
    return await fetch(API + path, {
      method,
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
      cache: 'no-store',
      credentials: 'omit',
      referrerPolicy: 'no-referrer',
    });
  } catch {
    throw new GitHubError(0, `${method} ${path}: no response`);
  }
}

const fail = (r: Response, what: string) => new GitHubError(r.status, `${what}: HTTP ${r.status}`);

/** The names that are already taken in the repository. */
export async function findExisting(
  repo: string,
  token: string,
  names: string[],
): Promise<string[]> {
  const found: string[] = [];
  for (const name of names) {
    const r = await request('GET', `/repos/${repo}/actions/secrets/${name}`, token);
    if (r.ok) found.push(name);
    else if (r.status !== 404) throw fail(r, name);
  }
  return found;
}

export interface PublicKey {
  key_id: string;
  key: string;
}

/** Also proves that the token reaches the repository, so a later 404 means "no such secret". */
export async function getPublicKey(repo: string, token: string): Promise<PublicKey> {
  const r = await request('GET', `/repos/${repo}/actions/secrets/public-key`, token);
  if (!r.ok) throw fail(r, 'public-key');
  return r.json();
}

export async function putSecret(
  repo: string,
  token: string,
  publicKey: PublicKey,
  secret: Secret,
): Promise<void> {
  const r = await request('PUT', `/repos/${repo}/actions/secrets/${secret.name}`, token, {
    encrypted_value: toBase64(seal(utf8(secret.value), fromBase64(publicKey.key))),
    key_id: publicKey.key_id,
  });
  if (!r.ok) throw fail(r, secret.name);
}

/** True only once GitHub has been seen to refuse the token. */
export async function revokeToken(
  repo: string,
  token: string,
  waits: number[] = [500, 1500, 3000, 5000],
): Promise<boolean> {
  try {
    // GitHub takes this call without authentication.
    const r = await request('POST', '/credentials/revoke', null, { credentials: [token] });
    if (!r.ok) return false;
    for (const ms of waits) {
      await new Promise((done) => setTimeout(done, ms));
      const check = await request('GET', `/repos/${repo}/actions/secrets/public-key`, token);
      if (check.status === 401) return true;
    }
  } catch {
    // Not known, which is not "revoked".
  }
  return false;
}
