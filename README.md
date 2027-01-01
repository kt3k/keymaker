# Keymaker

A web page that makes keys and passwords inside your browser and stores them in GitHub Actions Secrets.

**https://kt3k.github.io/keymaker/**

- [Random string](https://kt3k.github.io/keymaker/random/): 32 random bytes
- [Android upload key](https://kt3k.github.io/keymaker/android/): the key that signs apps for Google Play

There is no server. Values are encrypted with GitHub's public key before they are sent. The design notes are in [idea.md](idea.md) (Japanese).

> Automatic storing is experimental. If it does not work, open the "By hand" tab, copy the values and paste them into GitHub.

## Pre-filled links

Add parameters to the URL to open the page with the form filled in. This is handy when you ask someone else to register a secret, or when an AI coding session asks you to. Whoever made the link never sees the value.

| Parameter | Meaning | Pages |
|---|---|---|
| `repo` | Repository to store the secret in (`owner/repo`) | both |
| `names` | Secret name. For Android, four names separated by commas | both |
| `format` | `base64url` (default), `base64` or `hex` | `/random/` |
| `app` | App name. It becomes the certificate's name, which is public | `/android/` |
| `lang` | `en` or `ja`. Defaults to the browser's language | both |

All of them are optional. URL-encode spaces and non-ASCII characters. **Never put a secret value in the URL.**

Secret names may contain only letters, digits and `_`, and cannot start with a digit or `GITHUB_`.

## Examples

Replace `owner/repo` with your own repository.

### Session signing key

```
https://kt3k.github.io/keymaker/random/?repo=owner/repo&names=SESSION_SECRET
```

Pass it from Actions to your server's environment when you deploy. If nothing else uses the value, you don't need a backup.

### Shared secret for calling your own API on a schedule

```
https://kt3k.github.io/keymaker/random/?repo=owner/repo&names=CRON_SECRET&format=hex
```

```yaml
on:
  schedule:
    - cron: '17 3 * * *'
jobs:
  call:
    runs-on: ubuntu-latest
    steps:
      - run: curl -fsS -X POST -H "Authorization: Bearer $CRON_SECRET" https://example.com/api/cleanup
        env:
          CRON_SECRET: ${{ secrets.CRON_SECRET }}
```

Your API needs the same value. Pass it from Actions when you deploy, or copy it from the backup.

### Data encryption key (AES-256)

```
https://kt3k.github.io/keymaker/random/?repo=owner/repo&names=ENCRYPTION_KEY&format=base64
```

It decodes to exactly 32 bytes. **Save the backup: if you lose this key, you cannot decrypt your data.** GitHub never shows a stored secret again.

### Webhook secret

```
https://kt3k.github.io/keymaker/random/?repo=owner/repo&names=WEBHOOK_SECRET&format=hex
```

Save the backup, because you also have to paste the value into the sender's settings.

### Android upload key

```
https://kt3k.github.io/keymaker/android/?repo=owner/repo&app=My%20App
```

This stores four secrets: `ANDROID_KEYSTORE_BASE64`, `ANDROID_KEYSTORE_PASSWORD`, `ANDROID_KEY_ALIAS` and `ANDROID_KEY_PASSWORD`. When it is done, the page shows an example workflow step that signs your app.

To use other names, list them in the same order:

```
https://kt3k.github.io/keymaker/android/?repo=owner/repo&app=My%20App&names=KEYSTORE,STORE_PASSWORD,KEY_ALIAS,KEY_PASSWORD
```

### Requests from an AI coding session

Put this in `CLAUDE.md` or `AGENTS.md`, and the AI can ask you to register a secret without seeing its value:

```markdown
When you need a new random secret, do not generate it yourself. Give me this link and ask me to register it:
https://kt3k.github.io/keymaker/random/?repo=owner/repo&names=<SECRET_NAME>
Never ask for the value. Once I say it is done, use the secret by its name.
```

## If someone sends you a link

Check that **the repository shown on the page is yours** before you go on.

## Development

You need Node.js 22.18 or later. `npm test` also needs Java (`keytool`, `jarsigner`) and OpenSSL.

```
npm ci
npm run dev
npm test
npx playwright install chromium
npm run build && npm run e2e
```

A push to `main` is published to GitHub Pages once the tests pass.
