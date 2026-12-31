// Makes what `keytool -genkeypair -storetype PKCS12 -keyalg RSA -keysize 2048` makes:
// an RSA key and its self-signed certificate in a PKCS#12 file (RFC 7292).
import { hmac } from '@noble/hashes/hmac.js';
import { sha256 } from '@noble/hashes/sha2.js';
import { concat, randomBytes, utf8, type Bytes } from './bytes.ts';
import * as d from './der.ts';

const OID = {
  sha256: '2.16.840.1.101.3.4.2.1',
  sha256WithRSA: '1.2.840.113549.1.1.11',
  commonName: '2.5.4.3',
  subjectKeyId: '2.5.29.14',
  data: '1.2.840.113549.1.7.1',
  encryptedData: '1.2.840.113549.1.7.6',
  pbes2: '1.2.840.113549.1.5.13',
  pbkdf2: '1.2.840.113549.1.5.12',
  hmacSha256: '1.2.840.113549.2.9',
  aes256cbc: '2.16.840.1.101.3.4.1.42',
  shroudedKeyBag: '1.2.840.113549.1.12.10.1.2',
  certBag: '1.2.840.113549.1.12.10.1.3',
  x509Certificate: '1.2.840.113549.1.9.22.1',
  friendlyName: '1.2.840.113549.1.9.20',
  localKeyId: '1.2.840.113549.1.9.21',
};
const ITERATIONS = 10000; // what Java 17 uses
const DAY = 86400_000;

export interface KeystoreOptions {
  commonName: string;
  alias: string;
  password: string; // ASCII
  days?: number;
}

export async function createKeystore(o: KeystoreOptions): Promise<Bytes> {
  const pair = await crypto.subtle.generateKey(
    {
      name: 'RSASSA-PKCS1-v1_5',
      modulusLength: 2048,
      publicExponent: Uint8Array.of(1, 0, 1),
      hash: 'SHA-256',
    },
    true,
    ['sign', 'verify'],
  );
  const cert = await selfSignedCertificate(pair, o.commonName, o.days ?? 10000);
  const pkcs8 = new Uint8Array(await crypto.subtle.exportKey('pkcs8', pair.privateKey));
  return pkcs12(pkcs8, cert, o.alias, o.password);
}

async function selfSignedCertificate(
  pair: CryptoKeyPair,
  commonName: string,
  days: number,
): Promise<Bytes> {
  const spki = new Uint8Array(await crypto.subtle.exportKey('spki', pair.publicKey));
  const algorithm = d.seq(d.oid(OID.sha256WithRSA), d.nul());
  const name = d.seq(d.setOf(d.seq(d.oid(OID.commonName), d.utf8String(commonName))));
  const now = Math.floor(Date.now() / 1000) * 1000;
  const serial = randomBytes(16);
  serial[0] = (serial[0] & 0x7f) | 0x40; // positive, never zero, fixed length

  const tbs = d.seq(
    d.ctx(0, d.int(2)), // v3
    d.uint(serial),
    algorithm,
    name,
    d.seq(d.time(new Date(now)), d.time(new Date(now + days * DAY))),
    name,
    spki,
    d.ctx(
      3,
      d.seq(d.seq(d.oid(OID.subjectKeyId), d.octets(d.octets(sha256(spki).subarray(0, 20))))),
    ),
  );
  const signature = await crypto.subtle.sign('RSASSA-PKCS1-v1_5', pair.privateKey, tbs);
  return d.seq(tbs, algorithm, d.bits(new Uint8Array(signature)));
}

async function pkcs12(
  pkcs8: Bytes,
  cert: Bytes,
  alias: string,
  password: string,
): Promise<Bytes> {
  const attributes = d.setOf(
    d.seq(d.oid(OID.friendlyName), d.setOf(d.bmpString(alias))),
    d.seq(d.oid(OID.localKeyId), d.setOf(d.octets(sha256(cert).subarray(0, 20)))),
  );

  const key = await encrypt(pkcs8, password);
  const keyBag = d.seq(
    d.oid(OID.shroudedKeyBag),
    d.ctx(0, d.seq(key.algorithm, d.octets(key.ciphertext))),
    attributes,
  );
  const certBag = d.seq(
    d.oid(OID.certBag),
    d.ctx(0, d.seq(d.oid(OID.x509Certificate), d.ctx(0, d.octets(cert)))),
    attributes,
  );
  const certs = await encrypt(d.seq(certBag), password);

  const data = (content: Uint8Array) => d.seq(d.oid(OID.data), d.ctx(0, d.octets(content)));
  const authenticatedSafe = d.seq(
    data(d.seq(keyBag)),
    d.seq(
      d.oid(OID.encryptedData),
      d.ctx(
        0,
        d.seq(
          d.int(0),
          d.seq(d.oid(OID.data), certs.algorithm, d.ctxPrimitive(0, certs.ciphertext)),
        ),
      ),
    ),
  );

  const salt = randomBytes(20);
  const mac = hmac(sha256, macKey(password, salt, ITERATIONS), authenticatedSafe);
  return d.seq(
    d.int(3),
    data(authenticatedSafe),
    d.seq(
      d.seq(d.seq(d.oid(OID.sha256), d.nul()), d.octets(mac)),
      d.octets(salt),
      d.int(ITERATIONS),
    ),
  );
}

/** PBES2: PBKDF2 with HMAC-SHA256, then AES-256-CBC. */
async function encrypt(plaintext: Bytes, password: string) {
  const salt = randomBytes(20);
  const iv = randomBytes(16);
  const base = await crypto.subtle.importKey('raw', utf8(password), 'PBKDF2', false, ['deriveKey']);
  const key = await crypto.subtle.deriveKey(
    { name: 'PBKDF2', hash: 'SHA-256', salt, iterations: ITERATIONS },
    base,
    { name: 'AES-CBC', length: 256 },
    false,
    ['encrypt'],
  );
  const ciphertext = new Uint8Array(
    await crypto.subtle.encrypt({ name: 'AES-CBC', iv }, key, plaintext),
  );
  const algorithm = d.seq(
    d.oid(OID.pbes2),
    d.seq(
      d.seq(
        d.oid(OID.pbkdf2),
        d.seq(
          d.octets(salt),
          d.int(ITERATIONS),
          d.int(32),
          d.seq(d.oid(OID.hmacSha256), d.nul()),
        ),
      ),
      d.seq(d.oid(OID.aes256cbc), d.octets(iv)),
    ),
  );
  return { algorithm, ciphertext };
}

/** RFC 7292 appendix B.2 with ID 3. SHA-256 gives the whole 32-byte key in one round. */
function macKey(password: string, salt: Uint8Array, iterations: number): Uint8Array {
  const block = 64;
  const fill = (b: Uint8Array) =>
    Uint8Array.from({ length: Math.ceil(b.length / block) * block }, (_, i) => b[i % b.length]);
  let a: Uint8Array = concat(
    new Uint8Array(block).fill(3),
    fill(salt),
    fill(d.utf16be(password + '\0')),
  );
  for (let i = 0; i < iterations; i++) a = sha256(a);
  return a;
}
