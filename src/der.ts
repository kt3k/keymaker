// The few DER types that an X.509 certificate and a PKCS#12 file need.
import { concat, utf8, type Bytes } from './bytes.ts';

export function tlv(tag: number, ...content: Uint8Array[]): Bytes {
  const body = concat(...content);
  const len: number[] = [];
  if (body.length < 0x80) {
    len.push(body.length);
  } else {
    for (let n = body.length; n > 0; n >>>= 8) len.unshift(n & 0xff);
    len.unshift(0x80 | len.length);
  }
  return concat(Uint8Array.of(tag, ...len), body);
}

export const seq = (...c: Uint8Array[]) => tlv(0x30, ...c);
export const octets = (b: Uint8Array) => tlv(0x04, b);
export const bits = (b: Uint8Array) => tlv(0x03, Uint8Array.of(0), b);
export const nul = () => tlv(0x05);
export const utf8String = (s: string) => tlv(0x0c, utf8(s));
/** [n] EXPLICIT, or [n] IMPLICIT of a constructed type. */
export const ctx = (n: number, ...c: Uint8Array[]) => tlv(0xa0 | n, ...c);
/** [n] IMPLICIT of a primitive type. */
export const ctxPrimitive = (n: number, b: Uint8Array) => tlv(0x80 | n, b);

/** SET OF: DER wants the encoded elements in ascending order. */
export function setOf(...c: Uint8Array[]): Bytes {
  const order = (a: Uint8Array, b: Uint8Array) => {
    for (let i = 0; i < Math.min(a.length, b.length); i++) if (a[i] !== b[i]) return a[i] - b[i];
    return a.length - b.length;
  };
  return tlv(0x31, ...[...c].sort(order));
}

/** A non-negative INTEGER from big-endian bytes. */
export function uint(b: Uint8Array): Bytes {
  let i = 0;
  while (i < b.length - 1 && b[i] === 0) i++;
  const v = b.subarray(i);
  return v[0] & 0x80 ? tlv(0x02, Uint8Array.of(0), v) : tlv(0x02, v);
}

export const int = (n: number) => uint(Uint8Array.of(n >>> 24, n >>> 16, n >>> 8, n));

export function oid(dotted: string): Bytes {
  const [a, b, ...rest] = dotted.split('.').map(Number);
  const out = [a * 40 + b];
  for (let n of rest) {
    const group = [n & 0x7f];
    while ((n = Math.floor(n / 128)) > 0) group.unshift((n & 0x7f) | 0x80);
    out.push(...group);
  }
  return tlv(0x06, Uint8Array.from(out));
}

/** UTF-16BE, as BMPString and the PKCS#12 key derivation use it. */
export function utf16be(s: string): Bytes {
  const out = new Uint8Array(s.length * 2);
  for (let i = 0; i < s.length; i++) {
    out[2 * i] = s.charCodeAt(i) >>> 8;
    out[2 * i + 1] = s.charCodeAt(i) & 0xff;
  }
  return out;
}
export const bmpString = (s: string) => tlv(0x1e, utf16be(s));

/** RFC 5280: UTCTime through 2049, GeneralizedTime from 2050. */
export function time(d: Date): Bytes {
  const digits = d.toISOString().replace(/\.\d+Z$/, 'Z').replace(/[-:T]/g, '');
  return d.getUTCFullYear() < 2050 ? tlv(0x17, utf8(digits.slice(2))) : tlv(0x18, utf8(digits));
}
