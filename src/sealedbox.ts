// libsodium's crypto_box_seal, which GitHub asks for.
import { blake2b } from '@noble/hashes/blake2.js';
import nacl from 'tweetnacl';
import { concat, type Bytes } from './bytes.ts';

export function seal(message: Uint8Array, recipient: Uint8Array): Bytes {
  const ephemeral = nacl.box.keyPair();
  const nonce = blake2b(concat(ephemeral.publicKey, recipient), { dkLen: 24 });
  return concat(
    ephemeral.publicKey,
    nacl.box(message, nonce, recipient, ephemeral.secretKey),
  );
}
