# Keymaker

Android アプリのアップロード鍵を**ブラウザの中だけで作り**、GitHub Actions の Secrets への登録まで済ませる Web ページ。スマホだけで完結する。

この文書は、実装を始める前のアイデアのまとめ。「未確認」と書いたことは、まだ試していない。

## 背景

- 鍵を作るには、ふつう Java の `keytool` が要る。PC がないと難しい。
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
4. 通信先は `api.github.com` だけに、CSP で絞る。
5. 名前やメールアドレスの入力を求めない。

## 使い方の流れ

1. **作る**: アプリ名と、登録先のリポジトリ(`owner/repo`)を入れて、ボタンを押す。鍵とパスワードをブラウザの中で作る。
2. **控えを保存する**: 鍵とパスワードを端末に保存する。保存したと確認するまで、次へ進めない。閉じると二度と取り出せないことを、はっきり伝える。
3. **GitHub に入れる**: 次のどちらかを選ぶ。
   - **自動**: 短命のトークンを貼ると、4つの Secrets を登録し、最後にトークンを無効にする。
   - **手動**: 4つの値を、それぞれ「コピー」ボタンで写して、GitHub の画面に貼る。トークンは要らない。

登録する Secrets(名前は変えられる):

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

## 最初に確かめること

どちらも**未確認**。小さな確認用ページを作り、スマホの実機で試す。結果で、自動登録の形が決まる。

- [ ] ブラウザから、公開鍵の取得と Secrets の登録(`PUT`)を直接呼べるか(CORS)。GitHub の説明では、[API 全般はどのサイトからでも呼べる](https://docs.github.com/en/rest/using-the-rest-api/using-cors-and-jsonp-to-make-cross-origin-requests)。呼べなければ、手動だけにする。
- [ ] ブラウザから `POST /credentials/revoke` を呼べ、Fine-grained token が無効になるか。説明ページによって、対応するトークンの種類が食い違っていた。認証を付けずに呼ぶ必要がありそう。呼べなければ、トークンの削除画面へのリンクを出す。
- [ ] トークン作成画面の URL パラメーターの正確な名前と、期限に指定できる範囲。
- [ ] 組織のリポジトリで使えるか。組織の設定で、承認が要る場合や、禁止されている場合がある。そのときは手動に案内する。

試すときは、使い捨てのリポジトリと、ダミーの値を使う。

## 鍵の中身

`keytool -genkeypair -storetype PKCS12 -alias upload -keyalg RSA -keysize 2048 -validity 10000` と同じように使えるものを作る。

- **鍵**: RSA 2048。Web Crypto で作る。
- **証明書**: 自己署名の X.509 v3、SHA256withRSA。有効期間は 10000 日。名前(CN)はアプリ名。
- **ファイル**: PKCS12。Java 17 で読める暗号方式にする(PBES2、PBKDF2 と HMAC-SHA256、AES-256-CBC)。ファイル全体の改ざん検知(MAC)も、Java が受け付ける形にする。手間がかかるのはここ。
- **パスワード**: `crypto.getRandomValues` で作る。利用者には決めさせない。

ASN.1 や暗号化は、既存のライブラリ(`@peculiar/x509`、`pkijs`、`node-forge`、`tweetnacl` など)を使うか、小さく自作するかを選ぶ。どちらでも、読んで確かめられる量に保つ。ライブラリは版を固定し、ページに同梱する。

## 機能の範囲

最初に作る:

- Android のアップロード鍵の作成
- 控えの保存
- Secrets への自動登録と、手動のコピー
- Secrets の名前の変更
- リポジトリ名と Secrets の名前を、URL で入力済みにする
- 使い方に合わせた GitHub Actions の設定例(鍵を戻して署名するところ)
- 日本語と英語

作らない:

- iOS の証明書
- 鍵の保管、アカウント
- GitLab など、他のサービスへの登録
- 既存の鍵の解析や変換

## 安全のための決まり

- **上書きの前に必ず確認する。** 同じ名前の Secret があるかを先に調べる。動いている鍵を消す事故を防ぐ。
- **保存しない。** 鍵、パスワード、トークンを `localStorage`、`sessionStorage`、IndexedDB、URL、ログに書かない。`github.io` の同じアカウントのページは、オリジンを共有する点にも注意する。
- **CSP** は `default-src 'none'` から始めて、要るものだけを足す。GitHub Pages では応答ヘッダーを変えられないので、`<meta>` で書く。
- クリップボードに秘密の値が残ることを伝え、使ったあとに消す方法を案内する。
- 失敗したら、どこまで登録できたかと、トークンが無効になったかを示す。確かめていないことを「できた」と書かない。
- 鍵をなくしても、Play App Signing を使っていれば、[Play Console でアップロード鍵を取り替えられる](https://support.google.com/googleplay/android-developer/answer/9842756)ことを書いておく。

## 確かめ方

CI で毎回、実際に鍵を作り、本物の道具に通す。

- `keytool -list -v` で読め、別名、有効期間、鍵の長さが合う
- `jarsigner` で署名でき、検証も通る。`apksigner` でも同じ
- 暗号化した Secrets の値を、テスト用の秘密鍵で元に戻せる
- 鍵を作ってから控えを保存するまで、通信が1つも起きない。登録中の通信先は `api.github.com` だけ
- 間違ったパスワードでは開けない

手で確かめる: iPhone の Safari と Android の Chrome で、控えのファイルを保存でき、最後まで進める。

## 技術と公開

- TypeScript と Vite。1ページだけ。
- GitHub Pages に Actions から公開する(`https://kt3k.github.io/keymaker/` になる見込み)。
- ページのタイトルには用途の言葉を入れて、検索で見つかるようにする。例:「Keymaker – Android upload key generator」。
- 見た目の案: 中世の鍵職人の工房。使いやすさを優先し、飾りは控えめにする。

## 進める順

1. 「最初に確かめること」の確認用ページ
2. 鍵の作成と、`keytool`、`jarsigner` を使ったテスト
3. 控えの保存と、手動のコピー(ここで公開できる)
4. 自動登録とトークンの無効化
5. 見た目、英語、設定例

## 決まっていないこと

- ライセンス
- ライブラリを使うか、自作するか
- 確認用ページの結果が悪かったときに、自動登録をあきらめるか、別の形を探すか
