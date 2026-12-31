import { randomBytes, toBase64, toBase64Url, toHex, type Bytes } from './bytes.ts';
import type { Secret } from './github.ts';
import { createKeystore } from './keystore.ts';

export interface Made {
  secrets: Secret[];
  /** An extra file to offer next to the backup. */
  file?: { name: string; bytes: Bytes };
}

/** One thing Keymaker can make. Everything after `make` is shared by all kinds. */
export interface Kind {
  id: 'android' | 'random';
  /** Default secret names, in the order in which `make` takes them. */
  names: string[];
  /** Whether losing the value hurts, so that the backup cannot be skipped. */
  backupRequired: boolean;
  make(names: string[], options: Record<string, string>): Promise<Made>;
}

export const kinds: Record<Kind['id'], Kind> = {
  android: {
    id: 'android',
    names: [
      'ANDROID_KEYSTORE_BASE64',
      'ANDROID_KEYSTORE_PASSWORD',
      'ANDROID_KEY_ALIAS',
      'ANDROID_KEY_PASSWORD',
    ],
    backupRequired: true,
    async make(names, { app }) {
      const alias = 'upload';
      // Hex: a leading "-" or a symbol could trip a command line.
      const password = toHex(randomBytes(24));
      const bytes = await createKeystore({ commonName: app, alias, password });
      const values = [toBase64(bytes), password, alias, password];
      return {
        secrets: names.map((name, i) => ({ name, value: values[i] })),
        file: { name: 'upload.p12', bytes },
      };
    },
  },
  random: {
    id: 'random',
    names: ['MY_SECRET'],
    backupRequired: false,
    async make(names, { format }) {
      const b = randomBytes(32);
      const value = format === 'hex' ? toHex(b) : format === 'base64' ? toBase64(b) : toBase64Url(b);
      return { secrets: [{ name: names[0], value }] };
    },
  },
};

export function backupText(repo: string, secrets: Secret[]): string {
  return [
    '# Keymaker backup / 控え',
    '# Keep this file private. / 他人に見せないでください。',
    ...(repo ? [`# ${repo}`] : []),
    `# ${new Date().toISOString()}`,
    ...secrets.map((s) => `${s.name}=${s.value}`),
    '',
  ].join('\n');
}
