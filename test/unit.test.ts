import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, afterEach, before, describe, test } from 'node:test';
import sodium from 'libsodium-wrappers';
import { fromBase64, toBase64, utf8 } from '../src/bytes.ts';
import * as d from '../src/der.ts';
import * as gh from '../src/github.ts';
import { kinds } from '../src/kinds.ts';
import { seal } from '../src/sealedbox.ts';

await sodium.ready;

describe('der', () => {
  const hex = (b: Uint8Array) => Buffer.from(b).toString('hex');
  test('lengths, integers, OIDs and times', () => {
    assert.equal(hex(d.octets(new Uint8Array(200))).slice(0, 6), '0481c8');
    assert.equal(hex(d.octets(new Uint8Array(300))).slice(0, 8), '0482012c');
    assert.equal(hex(d.int(0)), '020100');
    assert.equal(hex(d.int(128)), '02020080');
    assert.equal(hex(d.oid('1.2.840.113549.1.1.11')), '06092a864886f70d01010b');
    assert.equal(hex(d.time(new Date('2049-12-31T23:59:59Z'))).slice(0, 4), '170d');
    assert.equal(hex(d.time(new Date('2050-01-01T00:00:00Z'))).slice(0, 4), '180f');
  });
});

test('libsodium opens the sealed box', () => {
  const pair = sodium.crypto_box_keypair();
  const sealed = seal(utf8('秘密 secret'), pair.publicKey);
  const opened = sodium.crypto_box_seal_open(sealed, pair.publicKey, pair.privateKey);
  assert.equal(sodium.to_string(opened), '秘密 secret');
});

describe('Android keystore, read by the real tools', () => {
  const dir = mkdtempSync(join(tmpdir(), 'keymaker-'));
  const p12 = join(dir, 'upload.p12');
  let password = '';
  const java = { LC_ALL: 'C.UTF-8', ...process.env, JAVA_TOOL_OPTIONS: '-Duser.language=en' };
  before(async () => {
    const made = await kinds.android.make(kinds.android.names, { app: '鍵 "屋", CN=x' });
    const [keystore, storePassword, alias, keyPassword] = made.secrets.map((s) => s.value);
    assert.equal(alias, 'upload');
    assert.equal(storePassword, keyPassword);
    assert.doesNotMatch(keystore, /\s/);
    password = storePassword;
    writeFileSync(p12, fromBase64(keystore));
  });
  after(() => rmSync(dir, { recursive: true }));

  test('keytool lists it', () => {
    const args = ['-list', '-v', '-keystore', p12, '-storetype', 'PKCS12', '-storepass', password];
    const out = execFileSync('keytool', args, { env: java, encoding: 'utf8' });
    assert.match(out, /Alias name: upload/);
    assert.match(out, /PrivateKeyEntry/);
    assert.match(out, /SHA256withRSA/);
    assert.match(out, /2048-bit RSA key/);
    assert.match(out, /Version: 3/);
    const [, from, until] = /Valid from: (.+) until: (.+)/.exec(out)!;
    assert.equal(Math.round((Date.parse(until) - Date.parse(from)) / 86400_000), 10000);
  });

  test('a wrong password does not open it', () => {
    const args = ['-list', '-keystore', p12, '-storepass', 'wrong-password'];
    assert.notEqual(spawnSync('keytool', args, { env: java }).status, 0);
  });

  test('openssl checks the MAC, the key and the certificate signature', () => {
    const pem = execFileSync('openssl', ['pkcs12', '-in', p12, '-nodes', '-passin', `pass:${password}`]);
    const file = join(dir, 'all.pem');
    writeFileSync(file, pem);
    execFileSync('openssl', ['verify', '-check_ss_sig', '-CAfile', file, file]);
    const subject = execFileSync(
      'openssl',
      ['x509', '-in', file, '-noout', '-subject', '-nameopt', 'multiline,utf8,-esc_msb'],
      { encoding: 'utf8' },
    );
    assert.match(subject, /鍵 "屋", CN=x/);
  });

  test('jarsigner signs with it and verifies', () => {
    const jar = join(dir, 'app.jar');
    execFileSync('jar', ['cf', jar, '-C', dir, 'upload.p12'], { env: java });
    execFileSync('jarsigner', ['-keystore', p12, '-storetype', 'PKCS12', '-storepass', password, jar, 'upload'], { env: java });
    const out = execFileSync('jarsigner', ['-verify', jar], { env: java, encoding: 'utf8' });
    assert.match(out, /jar verified/);
  });
});

test('random secrets are 32 bytes and differ', async () => {
  const make = async (format: string) =>
    (await kinds.random.make(['X'], { format })).secrets[0].value;
  assert.match(await make('hex'), /^[0-9a-f]{64}$/);
  assert.match(await make('base64url'), /^[A-Za-z0-9_-]{43}$/);
  assert.equal(fromBase64(await make('base64')).length, 32);
  assert.notEqual(await make('hex'), await make('hex'));
});

describe('github', () => {
  const real = globalThis.fetch;
  afterEach(() => {
    globalThis.fetch = real;
  });
  const mock = (f: (method: string, path: string, init: RequestInit) => Response) => {
    globalThis.fetch = async (url, init) =>
      f(init!.method!, String(url).replace('https://api.github.com', ''), init!);
  };

  test('checks what goes into a URL', () => {
    for (const ok of ['kt3k/keymaker', 'a/.github', 'a-b/c.d_e']) assert.ok(gh.isRepo(ok), ok);
    for (const bad of ['', 'a', 'a/..', 'a/.', '../a', 'a/b/c', 'a/b?x', 'a/b#', 'a /b'])
      assert.ok(!gh.isRepo(bad), bad);
    for (const ok of ['A', '_x1']) assert.ok(gh.isSecretName(ok), ok);
    for (const bad of ['', '1A', 'A-B', 'GITHUB_X', 'a/b']) assert.ok(!gh.isSecretName(bad), bad);
    assert.ok(!gh.isFineGrainedToken('ghp_abc'));
  });

  test('sends a value that only the repository key opens', async () => {
    const pair = sodium.crypto_box_keypair();
    let sent: any;
    mock((method, path, init) => {
      assert.equal(`${method} ${path}`, 'PUT /repos/o/r/actions/secrets/N');
      sent = JSON.parse(init.body as string);
      return new Response(null, { status: 201 });
    });
    await gh.putSecret('o/r', 't', { key_id: '7', key: toBase64(pair.publicKey) }, { name: 'N', value: 'v' });
    assert.equal(sent.key_id, '7');
    const opened = sodium.crypto_box_seal_open(fromBase64(sent.encrypted_value), pair.publicKey, pair.privateKey);
    assert.equal(sodium.to_string(opened), 'v');
  });

  test('tells "exists", "missing" and "failed" apart', async () => {
    mock((_, path) => new Response('{}', { status: path.endsWith('/A') ? 200 : 404 }));
    assert.deepEqual(await gh.findExisting('o/r', 't', ['A', 'B']), ['A']);
    mock(() => new Response('{}', { status: 403 }));
    await assert.rejects(gh.findExisting('o/r', 't', ['A']), { status: 403 });
  });

  test('says "revoked" only after GitHub refuses the token', async () => {
    let checks = 0;
    mock((method, _, init) => {
      if (method === 'POST') {
        assert.equal(new Headers(init.headers).get('authorization'), null);
        return new Response(null, { status: 202 });
      }
      return new Response('{}', { status: ++checks < 2 ? 200 : 401 });
    });
    assert.equal(await gh.revokeToken('o/r', 't', [0, 0]), true);
    mock(() => new Response('{}', { status: 202 }));
    assert.equal(await gh.revokeToken('o/r', 't', [0]), false);
    mock(() => {
      throw new TypeError('CORS');
    });
    assert.equal(await gh.revokeToken('o/r', 't', [0]), false);
  });
});
