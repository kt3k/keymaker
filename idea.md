# Keymaker

鍵やパスワードなどの秘密の値を**ブラウザの中だけで作り**、誰にも見せずに GitHub Actions の Secrets に入れる Web ページ。スマホだけで完結する。

最初に作れるのは、**ランダムな文字列**と **Android のアップロード鍵**の2種類。

この文書は、考え方と決めたことのまとめ。「未確認」と書いたことは、まだ試していない。

## 考え方

- 「作る部分」と「登録する部分」を分ける。控えの保存、暗号化、登録、トークンの無効化は、どの種類でも同じものを使う。種類ごとに違うのは、値の作り方と、Secrets の名前だけ。
- **ここで作ったものだけを扱う。** 手元にある API キーなどを貼って登録する機能は付けない。GitHub の画面でできるうえ、偽のリンクで秘密を入力させる手口に使われやすい。
- 種類ごとに入口のページを分ける(`/random/`、`/android/`)。用途が伝わりやすく、検索でも見つかりやすい。
- 種類は必要になってから足す。増やすほど、読んで確かめにくくなる。

| 種類 | 用途 | 状態 |
|---|---|---|
| ランダムな文字列(32 バイト) | Webhook の secret、セッションの署名、暗号化のキー | 最初に作る |
| Android のアップロード鍵 | Google Play に出すアプリの署名 | 最初に作る |
| 署名用の鍵ペア(RSA / EC / Ed25519) | JWT の署名など | 候補 |
| VAPID 鍵 | Web Push | 候補 |
| SSH 鍵 | デプロイ | 候補。OpenSSH 形式への変換が要る |

鍵ペアを足すときは、公開鍵を画面に出して写せるようにする。

## 背景

- 秘密の値は、AI との会話にも、AI が動く環境にも残したくない。手元で作って直接 Secrets に入れられれば、どちらにも残らない。
- Android の鍵を作るには、ふつう Java の `keytool` が要る。PC がないと難しい。
- [Pyro](https://github.com/kt3kstudio/pyro) では、スマホから Google Cloud Shell で[スクリプト](https://github.com/kt3kstudio/pyro/blob/main/app/android/make-key.sh)を動かして作った。できたが、次の点が気になった。
  - スマホのブラウザは Cloud Shell の対象外で、接続が切れやすい。
  - `gh` のログインで、全リポジトリを読み書きできる広い許可を渡すことになる。
- 鍵を作るだけのページはすでにある([atools](https://www.atools.live/en-us/tools/android-sign-cert)、[Capawesome](https://capawesome.io/tools/android-keystore-generator/) など)。見た範囲では、Secrets への登録まで面倒を見て、外部への通信をブラウザの設定で禁止しているページはなかった。

### 使うはずだった場面

このアイデアは、Pyro を Google Play に出す準備の途中で生まれた。Keymaker がそのときあれば、次のように使えた。代表的な使い方として残しておく。

- **状況**: 手元はスマホだけ。コードの変更とワークフローの実行は、クラウドで動く AI のコーディングセッション(Claude Code)に任せている。ワークフロー [`android release`](https://github.com/kt3kstudio/pyro/blob/main/.github/workflows/android-release.yml) はもうあり、足りないのは署名鍵と4つの Secrets だけ。
- **困りごと**: 鍵とパスワードは、会話に貼りたくないし、AI にも見せたくない。セッションの環境で鍵を作ると、秘密の値がそこに残る。だから、鍵作りだけは本人が手元でする必要があった。

| 手順 | 実際にしたこと | Keymaker があれば |
|---|---|---|
| 鍵を作る | Cloud Shell を開き、つなぎ直して、スクリプトを貼る | ページを開いてボタンを押す |
| GitHub の許可 | `gh` に、全リポジトリの読み書きを許可する | 1つのリポジトリの Secrets だけ、数分だけ許可する |
| Secrets の登録 | スクリプトが登録する | ページが登録する |
| 控え | Cloud Shell から別にダウンロードする | 途中で必ず端末に保存する |
| そのあと | AI に「できた」と伝え、`android release` を動かしてもらう | 同じ |

ここから言えること:

- AI のセッションが「このページで鍵を作ってください」と**リンクを渡す**使い方が考えられる。リポジトリ名と Secrets の名前を URL で受け取り、入力済みにできると便利。URL に入れるのは秘密でない値だけにする。渡された登録先は、画面に大きく出して本人に確かめてもらう(他人が作ったリンクで、別のリポジトリに登録させられないように)。
- 終わったら、「登録した Secrets の名前」だけを写せると、そのまま AI に報告できる。値は含めない。

## 約束すること

1. 秘密鍵とパスワードは、平文ではブラウザの外に出ない。GitHub に送るのは、GitHub の公開鍵で暗号化したものだけ。
2. サーバーを持たない。静的なページだけで動く。
3. アクセス解析、広告、外部のスクリプトやフォントを入れない。
4. ページからの通信先は `api.github.com` だけに、CSP で絞る(ページの移動までは CSP で防げない)。
5. 名前やメールアドレスの入力を求めない。

## 使い方の流れ

1. **作る**: 登録先のリポジトリ(`owner/repo`)と、種類ごとの項目(Android ならアプリ名)を入れて、ボタンを押す。値をブラウザの中で作る。
2. **控えを保存する**: 値を1つのテキストファイル(`名前=値`)にして端末に保存する。ダウンロードが成功したかはページから分からないので、保存したファイルを選び直してもらい、中身が合うか確かめる。Android の鍵は、合うまで次へ進めない。作り直せるランダムな文字列は、控えなしでも進める。閉じると二度と取り出せないことを、はっきり伝える。
3. **GitHub に入れる**: 次のどちらかを選ぶ。
   - **自動**: 短命のトークンを貼ると、Secrets を登録し、最後にトークンを無効にする。
   - **手動**: 値を、それぞれ「コピー」ボタンで写して、GitHub の画面に貼る。トークンは要らない。

Android で登録する Secrets(名前は変えられる。ランダムな文字列では1つだけ):

| 名前 | 値 |
|---|---|
| `ANDROID_KEYSTORE_BASE64` | 鍵のファイルを Base64 にしたもの(改行なし) |
| `ANDROID_KEYSTORE_PASSWORD` | パスワード |
| `ANDROID_KEY_ALIAS` | `upload` |
| `ANDROID_KEY_PASSWORD` | 同じパスワード(PKCS12 では分けられないものとして扱う) |

## 短命トークンの仕組み

GitHub の Fine-grained personal access token を使う。

1. ページのボタンから、GitHub のトークン作成画面を開く。[URL で入力済みにできる](https://docs.github.com/en/authentication/keeping-your-account-and-data-secure/managing-your-personal-access-tokens)ので、名前、持ち主、期限(1日)、権限(Secrets の書き込み)を入れておく。対象のリポジトリは、利用者が1つだけ選ぶ。
2. 利用者が、できたトークンをページに貼る。トークンはメモリにだけ置く。
3. `GET /repos/{owner}/{repo}/actions/secrets/public-key` で公開鍵を取る。
4. 値を libsodium の sealed box で暗号化し、`PUT /repos/{owner}/{repo}/actions/secrets/{name}` で登録する。
5. [`POST /credentials/revoke`](https://docs.github.com/en/rest/credentials/revoke) でトークンを無効にする。登録が途中で失敗したときも、やり直さないなら無効にする。

うまくいけば、トークンが生きているのは数分になる。

### 「GitHub でログイン」にしない理由

GitHub App の利用者用トークンは、発行に[アプリの秘密の値が要る](https://docs.github.com/en/apps/creating-github-apps/authenticating-with-a-github-app/generating-a-user-access-token-for-a-github-app)。そのためのサーバーを挟むと、利用者のトークンがそこを通り、約束の 1 と 2 が弱くなる。

## 実機で確かめること

どれも**未確認**。自動登録は「試験中」と表示して公開し、スマホの実機で試す。応答がなければ手動を案内し、無効になったと確かめられなければ削除画面へのリンクを出すので、結果が悪くても最後まで進める。

- [ ] ブラウザから、公開鍵の取得と Secrets の登録(`PUT`)を直接呼べるか(CORS)。GitHub の説明では、[API 全般はどのサイトからでも呼べる](https://docs.github.com/en/rest/using-the-rest-api/using-cors-and-jsonp-to-make-cross-origin-requests)。呼べなければ、自動登録を外す。
- [ ] ブラウザから `POST /credentials/revoke` を呼べ、Fine-grained token が無効になるか。説明ページによって、対応するトークンの種類が食い違っていた。認証を付けずに呼ぶ必要がありそう。無効になったかは、同じトークンで API を呼び、401 が返るかで判断する。
- [ ] トークン作成画面の URL パラメーターが効くか。今は `name`、`description`、`target_name`、`expires_in=1`、`secrets=write` を使っている。対象のリポジトリは指定できない見込み。
- [ ] 組織のリポジトリで使えるか。組織の設定で、承認が要る場合や、禁止されている場合がある。そのときは手動に案内する。

試すときは、使い捨てのリポジトリと、ダミーの値を使う。

## Android の鍵の中身

`keytool -genkeypair -storetype PKCS12 -alias upload -keyalg RSA -keysize 2048 -validity 10000` と同じように使えるものを作る。

- **鍵**: RSA 2048。Web Crypto で作る。
- **証明書**: 自己署名の X.509 v3、SHA256withRSA。有効期間は 10000 日。名前(CN)はアプリ名。
- **ファイル**: PKCS12。Java 17 で読める暗号方式にする(PBES2、PBKDF2 と HMAC-SHA256、AES-256-CBC)。ファイル全体の改ざん検知(MAC)も、Java が受け付ける形にする。手間がかかるのはここ。
- **パスワード**: `crypto.getRandomValues` で作る。利用者には決めさせない。

ASN.1、証明書、PKCS12 の組み立ては小さく自作し(`src/der.ts`、`src/keystore.ts`)、暗号の計算は自作しない。Web Crypto と、`tweetnacl`、`@noble/hashes` を使う。ライブラリは版を固定し、ページに同梱する。

## 機能の範囲

最初に作る:

- ランダムな文字列の作成(`base64url`、`base64`、`hex`)
- Android のアップロード鍵の作成
- 控えの保存
- Secrets への自動登録と、手動のコピー
- Secrets の名前の変更
- 秘密でない項目を、URL で入力済みにする。例: `/random/?repo=owner/repo&names=WEBHOOK_SECRET&format=hex`、`/android/?repo=owner/repo&app=My%20App`(`names` はカンマ区切り)
- Android では、GitHub Actions の設定例(鍵を戻して署名するところ)
- 日本語と英語

作らない:

- iOS の証明書(Apple とのやり取りの間、秘密鍵を持っておく必要があり、「保存しない」とぶつかる)
- 既存の API キーなどを貼って登録すること
- 鍵の保管、アカウント
- GitLab など、他のサービスへの登録(通信先を1つに絞れなくなる)
- 既存の鍵の解析や変換

## 安全のための決まり

- **上書きの前に必ず確認する。** 同じ名前の Secret があるかを先に調べる。動いている鍵を消す事故を防ぐ。
- **保存しない。** 鍵、パスワード、トークンを `localStorage`、`sessionStorage`、IndexedDB、URL、ログに書かない。`github.io` の同じアカウントのページは、オリジンを共有する。ルートに置かれた Service Worker は、このページにも介入できる。`kt3k.github.io` には置かないか、専用のドメインに移す。
- **CSP** は `default-src 'none'` から始めて、要るものだけを足す。GitHub Pages では応答ヘッダーを変えられないので、`<meta>` で書く。`<meta>` では埋め込みを禁止できないので、iframe の中では動かないようにする。
- 自動登録で受け取るのは Fine-grained token だけにする。全リポジトリに届く classic token は断る。
- クリップボードに秘密の値が残ることを伝え、使ったあとに消す方法を案内する。
- 失敗したら、どこまで登録できたかと、トークンが無効になったかを示す。確かめていないことを「できた」と書かない。
- 鍵をなくしても、Play App Signing を使っていれば、[Play Console でアップロード鍵を取り替えられる](https://support.google.com/googleplay/android-developer/answer/9842756)ことを書いておく。

## 確かめ方

CI で毎回、実際に鍵を作り、本物の道具に通す。

- `keytool -list -v` で読め、別名、有効期間、鍵の長さが合う
- `jarsigner` で署名でき、検証も通る(`apksigner` はまだ試していない)
- 暗号化した Secrets の値を、テスト用の秘密鍵で元に戻せる
- 値を作ってから控えを保存するまで、通信が1つも起きない。登録中の通信先は `api.github.com` だけ
- 間違ったパスワードでは開けない
- 同じ名前の Secret があるとき、確認なしに上書きしない
- 画面の流れは、Chromium と WebKit の両方で通す

手で確かめる: iPhone の Safari と Android の Chrome で、控えのファイルを保存でき、最後まで進める。

## 技術と公開

- TypeScript と Vite。入口、`/random/`、`/android/` の3ページで、スクリプトは共通。
- GitHub Pages に Actions から公開する(`.github/workflows/pages.yml`)。`main` に入ると、テストが通ったときだけ `https://kt3k.github.io/keymaker/` に出る。
- ページのタイトルには用途の言葉を入れて、検索で見つかるようにする。例:「Keymaker – Android upload key generator」。
- 見た目の案: 中世の鍵職人の工房。使いやすさを優先し、飾りは控えめにする。

## 進める順

1. 共通の流れ(控え、手動のコピー、自動登録)とランダムな文字列 — 実装した
2. Android の鍵の作成と、`keytool`、`jarsigner` を使ったテスト — 実装した
3. 「実機で確かめること」を試し、自動登録の「試験中」を外すか、自動登録をやめるかを決める
4. 他の種類は、必要になったら足す

## 決まっていないこと

- ライセンス
- 専用のドメインに移すか
- 実機での結果が悪かったときに、自動登録をあきらめるか、別の形を探すか
