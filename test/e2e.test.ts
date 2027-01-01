// Runs the built pages. BROWSER=webkit picks another engine.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { after, before, beforeEach, afterEach, test } from 'node:test';
import sodium from 'libsodium-wrappers';
import * as playwright from 'playwright';
import { preview, type PreviewServer } from 'vite';

await sodium.ready;
const pair = sodium.crypto_box_keypair();
const engine = (process.env.BROWSER ?? 'chromium') as 'chromium' | 'webkit';
const PORT = 4179;
const ORIGIN = `http://localhost:${PORT}`;
let server: PreviewServer;
let browser: playwright.Browser;
let context: playwright.BrowserContext;
let page: playwright.Page;
let outside: string[]; // requests that left the page's origin
let errors: string[] = [];

before(async () => {
  server = await preview({ preview: { port: PORT, strictPort: true, host: 'localhost' } });
  browser = await playwright[engine].launch({ executablePath: process.env.BROWSER_PATH });
});
after(async () => {
  await browser?.close();
  await server?.close();
});
beforeEach(async () => {
  context = await browser.newContext({ ...playwright.devices['iPhone 13'], locale: 'en-US' });
  context.setDefaultTimeout(10_000);
  page = await context.newPage();
  outside = [];
  errors = [];
  page.on('request', (r) => {
    if (!r.url().startsWith(ORIGIN) && !r.url().startsWith('blob:')) outside.push(`${r.method()} ${r.url()}`);
  });
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => {
    if (m.type() === 'error' && !m.text().includes('Failed to load resource')) errors.push(m.text());
  });
});
afterEach(async () => {
  await context.close();
  assert.deepEqual(errors, []);
});

const nothingSent = () => assert.equal(outside.join('\n'), '');
const click = (name: string) => page.getByRole('button', { name, exact: true }).click();

async function saveAndCheck(): Promise<string> {
  const waiting = page.waitForEvent('download');
  await click('Save the backup');
  const text = readFileSync(await (await waiting).path(), 'utf8');
  const pick = (body: string) =>
    page.locator('input[type=file]').setInputFiles({ name: 'b.txt', mimeType: 'text/plain', buffer: Buffer.from(body) });
  await pick('something else');
  await page.getByText('That is not the backup file.').waitFor();
  assert.equal(await page.getByText('3. Store in GitHub').count(), 0);
  await pick(text);
  await page.getByText('3. Store in GitHub').waitFor();
  return text;
}

/** Stands in for api.github.com. */
async function fakeGitHub(state: { secrets: Record<string, string>; revoked: boolean; failPut?: string }) {
  await page.route('https://api.github.com/**', async (route) => {
    const r = route.request();
    const cors = {
      'access-control-allow-origin': '*',
      'access-control-allow-headers': 'authorization, content-type, accept',
      'access-control-allow-methods': 'GET, POST, PUT',
    };
    const reply = (status: number, json: unknown = {}) => route.fulfill({ status, json, headers: cors });
    if (r.method() === 'OPTIONS') return reply(200);
    const path = new URL(r.url()).pathname;
    if (path === '/credentials/revoke') {
      assert.equal(r.headers().authorization, undefined);
      state.revoked = true;
      return reply(202);
    }
    if (state.revoked) return reply(401);
    const name = path.replace('/repos/o/r/actions/secrets/', '');
    if (name === 'public-key') return reply(200, { key_id: '1', key: Buffer.from(pair.publicKey).toString('base64') });
    if (r.method() === 'GET') return reply(name in state.secrets ? 200 : 404);
    if (state.failPut === name) {
      state.failPut = undefined;
      return reply(500);
    }
    const sealed = Buffer.from(r.postDataJSON().encrypted_value, 'base64');
    state.secrets[name] = sodium.to_string(sodium.crypto_box_seal_open(sealed, pair.publicKey, pair.privateKey));
    return reply(201);
  });
}

test('home leads to both pages', async () => {
  await page.goto(ORIGIN);
  assert.match((await page.getByRole('link', { name: 'Examples' }).getAttribute('href'))!, /README\.md#examples$/);
  await page.getByText('Android upload key').click();
  await page.getByRole('heading', { name: 'Make an Android upload key' }).waitFor();
  nothingSent();
});

test('android: made, backed up, stored, token revoked', async () => {
  const state = { secrets: {} as Record<string, string>, revoked: false, failPut: 'ANDROID_KEY_ALIAS' };
  await fakeGitHub(state);
  await page.goto(`${ORIGIN}/android/?repo=o/r&app=Demo`);
  await page.getByText('The link you opened').waitFor();
  await click('Make');
  const backup = await saveAndCheck();
  nothingSent();

  await page.getByLabel('Token').fill('ghp_classic');
  await click('Store');
  await page.getByText('starts with github_pat_').waitFor();
  nothingSent();

  await page.getByLabel('Token').fill('github_pat_x');
  await click('Store');
  await page.getByText('Stored 2 of 4.').waitFor();
  await click('Try again');
  await page.getByRole('heading', { name: 'Done' }).waitFor();

  assert.equal(state.revoked, true);
  assert.equal(await page.getByText('may still be valid').count(), 0);
  assert.equal(Object.keys(state.secrets).length, 4);
  for (const [name, value] of Object.entries(state.secrets)) assert.ok(backup.includes(`${name}=${value}\n`), name);
  assert.ok(outside.every((r) => r.includes(' https://api.github.com/')), outside.join('\n'));
  assert.equal(await page.evaluate(() => localStorage.length + sessionStorage.length), 0);
  if (process.env.SCREENSHOT) await page.screenshot({ path: process.env.SCREENSHOT, fullPage: true });
});

test('an existing secret is not overwritten without asking', async () => {
  const state = { secrets: { TOKEN: 'old' } as Record<string, string>, revoked: false };
  await fakeGitHub(state);
  await page.goto(`${ORIGIN}/random/?repo=o/r&names=TOKEN&format=hex`);
  await click('Make');
  await click('Go on without checking a backup');
  await page.getByLabel('Token').fill('github_pat_x');
  await click('Store');
  await page.getByText('These secrets already exist: TOKEN').waitFor();
  assert.equal(state.secrets.TOKEN, 'old');
  await click('Overwrite');
  await page.getByRole('heading', { name: 'Done' }).waitFor();
  assert.match(state.secrets.TOKEN, /^[0-9a-f]{64}$/);
});

test('android: the backup can be skipped', async () => {
  await page.goto(`${ORIGIN}/android/?app=Demo`);
  await click('Make');
  await click('Go on without checking a backup');
  await page.getByText('3. Store in GitHub').waitFor();
  nothingSent();
});

test('by hand, without a repository or any request', async () => {
  await page.goto(`${ORIGIN}/random/`);
  await click('Make');
  await saveAndCheck();
  await click('I pasted them all');
  await page.getByRole('heading', { name: 'Done' }).waitFor();
  nothingSent();
});

test('the policy blocks other hosts, and a frame shows no form', async () => {
  await page.goto(`${ORIGIN}/random/`);
  const blocked = await page.evaluate(() => fetch('https://example.com/').then(() => false, () => true));
  assert.ok(blocked);
  errors = errors.filter((e: string) => !e.includes('example.com'));
  const host = await context.newPage();
  await host.route(`${ORIGIN}/frame-test`, (r) =>
    r.fulfill({ contentType: 'text/html', body: `<iframe src="${ORIGIN}/random/"></iframe>` }));
  await host.goto(`${ORIGIN}/frame-test`);
  const frame = host.frameLocator('iframe');
  await frame.getByText('Open Keymaker').waitFor();
  assert.equal(await frame.getByRole('button').count(), 0);
});
