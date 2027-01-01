# Keymaker

鍵やパスワードをブラウザの中だけで作り、GitHub Actions の Secrets に入れる Web ページ。

**https://kt3k.github.io/keymaker/**

- [ランダムな文字列](https://kt3k.github.io/keymaker/random/): 32 バイトの乱数
- [Android のアップロード鍵](https://kt3k.github.io/keymaker/android/): Google Play に出すアプリの署名に使う鍵

サーバーはなく、作った値は GitHub の公開鍵で暗号化してから送ります。考え方は [idea.md](idea.md) にあります。

> 自動登録は試験中です。うまくいかないときは、「手動」タブから値をコピーして GitHub の画面に貼ってください。

## 入力済みのリンクを作る

URL に項目を付けると、入力済みの画面が開きます。ほかの人に登録を頼むときや、AI のコーディングセッションから人に頼むときに使えます。作った値は、リンクを渡した側には見えません。

| 項目 | 内容 | 使えるページ |
|---|---|---|
| `repo` | 登録先のリポジトリ(`owner/repo`) | 両方 |
| `names` | Secret の名前。Android では4つをカンマで区切る | 両方 |
| `format` | `base64url`(既定)、`base64`、`hex` | `/random/` |
| `app` | アプリ名。証明書の名前になり、公開される | `/android/` |
| `lang` | `ja` か `en`。なければブラウザの設定に合わせる | 両方 |

どれも省けます。空白や日本語は URL エンコードしてください。**URL に秘密の値を入れないでください。**

Secret の名前に使えるのは英数字と `_` だけです。数字や `GITHUB_` では始められません。

## 実例

`owner/repo` は自分のリポジトリに置き換えてください。

### セッションの署名キー

```
https://kt3k.github.io/keymaker/random/?repo=owner/repo&names=SESSION_SECRET
```

デプロイのときに、Actions からサーバーの環境変数へ渡します。ほかで使わない値なら、控えは要りません。

### 定期実行から自分の API を呼ぶための合言葉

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

API の側にも同じ値が要ります。デプロイのときに Actions から渡すか、控えから写してください。

### データを暗号化するキー(AES-256)

```
https://kt3k.github.io/keymaker/random/?repo=owner/repo&names=ENCRYPTION_KEY&format=base64
```

Base64 を戻すと、ちょうど 32 バイトになります。**なくすとデータを復号できなくなるので、必ず控えを保存してください。** GitHub に入れた値は、あとから読み出せません。

### Webhook の secret

```
https://kt3k.github.io/keymaker/random/?repo=owner/repo&names=WEBHOOK_SECRET&format=hex
```

送る側の設定画面にも同じ値を貼るので、控えを保存しておきます。

### Android のアップロード鍵

```
https://kt3k.github.io/keymaker/android/?repo=owner/repo&app=My%20App
```

`ANDROID_KEYSTORE_BASE64`、`ANDROID_KEYSTORE_PASSWORD`、`ANDROID_KEY_ALIAS`、`ANDROID_KEY_PASSWORD` の4つを登録します。署名するワークフローの例は、登録が終わると画面に出ます。

名前を変えるときは、この順に並べます。

```
https://kt3k.github.io/keymaker/android/?repo=owner/repo&app=My%20App&names=KEYSTORE,STORE_PASSWORD,KEY_ALIAS,KEY_PASSWORD
```

### AI のコーディングセッションから頼む

`CLAUDE.md` や `AGENTS.md` に次のように書いておくと、AI が値を見ずに、人へ登録を頼めます。

```markdown
新しいランダムな秘密の値が要るときは、自分で作らず、次のリンクを渡して登録を頼むこと。
https://kt3k.github.io/keymaker/random/?repo=owner/repo&names=<Secret の名前>
値は聞かないこと。「できた」と返事が来たら、その名前の Secret を使うこと。
```

## リンクを受け取ったら

画面に出る**登録先のリポジトリが自分のものか**を確かめてから進めてください。

## 開発

Node.js 22.18 以上が要ります。`npm test` には Java(`keytool`、`jarsigner`)と OpenSSL も要ります。

```
npm ci
npm run dev
npm test
npx playwright install chromium
npm run build && npm run e2e
```

`main` に push すると、テストが通ったときだけ GitHub Pages に公開されます。
