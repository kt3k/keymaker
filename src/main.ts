import * as gh from './github.ts';
import { backupText, kinds, type Kind, type Made } from './kinds.ts';
import { button, copyButton, download, field, h, lang, link, t } from './ui.ts';

const app = document.querySelector<HTMLElement>('#app')!;
const page = document.body.dataset.page!;
const query = new URLSearchParams(location.search);
document.documentElement.lang = lang;

function header(title: string, lead: string) {
  const other = new URLSearchParams(query);
  other.set('lang', lang === 'ja' ? 'en' : 'ja');
  return h(
    'header',
    {},
    h(
      'nav',
      {},
      h('a', { href: `${page === 'home' ? './' : '../'}?lang=${lang}`, class: 'brand' }, 'Keymaker'),
      h('a', { href: `?${other}` }, lang === 'ja' ? 'English' : '日本語'),
    ),
    h('h1', {}, title),
    h('p', {}, lead),
  );
}

const footer = () =>
  h(
    'footer',
    {},
    t(
      '作った値はこのブラウザの中だけにあり、GitHub へは暗号化して送ります。サーバー、アクセス解析、外部のスクリプトはありません。',
      'What you make stays in this browser and goes to GitHub only encrypted. No server, no analytics, no third-party scripts.',
    ),
    ' ',
    link('https://github.com/kt3k/keymaker', t('ソースコード', 'Source code')),
  );

function home() {
  const card = (href: string, title: string, text: string) =>
    h('a', { href: `${href}?lang=${lang}`, class: 'card' }, h('strong', {}, title), h('span', {}, text));
  app.append(
    header(
      t('秘密の値を、手元で作る', 'Make secrets where you are'),
      t(
        '鍵やパスワードをブラウザの中で作り、GitHub Actions の Secrets に入れます。',
        'Make keys and passwords inside your browser and store them in GitHub Actions Secrets.',
      ),
    ),
    card(
      './random/',
      t('ランダムな文字列', 'Random string'),
      t('Webhook の secret、セッションの署名など', 'For webhook secrets, session signing and so on'),
    ),
    card(
      './android/',
      t('Android のアップロード鍵', 'Android upload key'),
      t('Google Play に出すアプリの署名に使う鍵', 'The key that signs apps for Google Play'),
    ),
    h('p', {}, link('https://github.com/kt3k/keymaker/blob/main/README.md#examples', t('使い方の実例(英語)', 'Examples of what to use it for'))),
    footer(),
  );
}

function explain(e: unknown): string {
  const status = e instanceof gh.GitHubError ? e.status : -1;
  const detail = e instanceof Error ? ` (${e.message})` : '';
  const text =
    status === 0
      ? t(
          'GitHub から応答を受け取れませんでした。電波を確かめてください。続くようなら「手動」を使ってください。',
          'No answer from GitHub. Check your connection. If it keeps happening, use “By hand”.',
        )
      : status === 401
        ? t('トークンが正しくないか、もう無効です。', 'The token is wrong or no longer valid.')
        : status === 403 || status === 404
          ? t(
              'このトークンではリポジトリの Secrets に書き込めません。選んだリポジトリと権限を確かめてください。組織のリポジトリでは承認が要る場合があります。',
              'This token cannot write the repository’s secrets. Check the selected repository and permission. An organization may have to approve the token.',
            )
          : t('失敗しました。', 'Something failed.');
  return text + detail;
}

function maker(kind: Kind) {
  const android = kind.id === 'android';
  app.append(
    android
      ? header(
          t('Android のアップロード鍵を作る', 'Make an Android upload key'),
          t('PC も keytool も要りません。', 'No PC and no keytool needed.'),
        )
      : header(
          t('ランダムな文字列を作る', 'Make a random string'),
          t('32 バイト(256 ビット)の乱数です。', '32 bytes (256 bits) of randomness.'),
        ),
  );
  const steps = h('div');
  app.append(steps, footer());

  const section = (title: string, ...body: (Node | string)[]) => {
    const s = h('section', {}, h('h2', {}, title), ...body);
    steps.append(s);
    if (steps.children.length > 1) s.scrollIntoView({ behavior: 'smooth' });
    return s;
  };

  let unfinished = false;
  addEventListener('beforeunload', (e) => {
    if (unfinished) e.preventDefault();
  });

  // Only values that are not secret are read from the URL.
  const text = (value: string, props: Record<string, string> = {}) =>
    h('input', { value, autocapitalize: 'none', autocorrect: 'off', autocomplete: 'off', spellcheck: 'false', ...props });
  const askedNames = (query.get('names') ?? '').split(',');
  const nameInputs = kind.names.map((n, i) => text(askedNames[i] || n));
  const repoInput = text(query.get('repo') ?? '', { placeholder: 'owner/repo' });
  const appInput = text(query.get('app') ?? '', { placeholder: 'My App', maxlength: '64' });
  const format = h(
    'select',
    {},
    ...['base64url', 'base64', 'hex'].map((f) => h('option', { value: f, selected: query.get('format') === f }, f)),
  );

  const error = h('p', { class: 'error', role: 'alert' });
  const form = h(
    'fieldset',
    {},
    query.has('repo') || query.has('names')
      ? h('p', { class: 'warn' }, t(
          '登録先や名前は、開いたリンクで入力されています。自分のリポジトリかどうか確かめてください。',
          'The link you opened filled in these values. Check that the repository is yours.',
        ))
      : '',
    field(
      t('登録先のリポジトリ', 'Repository'),
      repoInput,
      t('手動で貼るだけなら、空でもかまいません。', 'May be empty if you will paste the values by hand.'),
    ),
    ...(android
      ? [field(t('アプリ名', 'App name'), appInput, t('証明書の名前になります。公開されます。', 'Becomes the certificate’s name, which is public.'))]
      : [field(t('形式', 'Format'), format)]),
    android
      ? h(
          'details',
          { open: query.has('names') },
          h('summary', {}, t('Secrets の名前', 'Secret names')),
          ...nameInputs.map((n, i) => field(kind.names[i], n)),
        )
      : field(t('Secret の名前', 'Secret name'), nameInputs[0]),
    button(
      t('作る', 'Make'),
      async () => {
        const repo = repoInput.value.trim();
        const names = nameInputs.map((n) => n.value.trim());
        const appName = appInput.value.trim();
        const bad = names.find((n) => !gh.isSecretName(n));
        error.textContent =
          repo && !gh.isRepo(repo)
            ? t('リポジトリは owner/repo の形で入れてください。', 'Write the repository as owner/repo.')
            : android && !appName
              ? t('アプリ名を入れてください。', 'Enter the app name.')
              : bad !== undefined
                ? t(`「${bad}」は Secret の名前に使えません。`, `“${bad}” cannot be a secret name.`)
                : new Set(names.map((n) => n.toUpperCase())).size < names.length
                  ? t('同じ名前が2つあります。', 'Two names are the same.')
                  : '';
        if (error.textContent) return;
        try {
          const made = await kind.make(names, { app: appName, format: format.value });
          form.disabled = true;
          unfinished = true;
          backup(repo, made);
        } catch (e) {
          error.textContent = explain(e);
        }
      },
      'primary',
    ),
    error,
  );
  section(t('1. 作る', '1. Make'), form);

  function backup(repo: string, made: Made) {
    const content = backupText(repo, made.secrets);
    const filename = `keymaker-${kind.id}${repo ? '-' + repo.replace('/', '-') : ''}.txt`;
    const result = h('p', { role: 'status' });
    let done = false;
    const next = () => {
      if (done) return;
      done = true;
      store(repo, made);
    };
    const picker = h('input', {
      type: 'file',
      change: async () => {
        const file = picker.files?.[0];
        if (!file) return;
        const ok = (await file.text()).replace(/\r\n/g, '\n') === content;
        result.className = ok ? 'ok' : 'error';
        result.textContent = ok
          ? t('控えは正しく保存されています。', 'The backup is saved correctly.')
          : t('保存した控えと違うファイルです。', 'That is not the backup file.');
        if (ok) next();
      },
    });
    section(
      t('2. 控えを保存する(任意)', '2. Save a backup (optional)'),
      h('p', { class: 'warn' }, t(
        'このページを閉じると、作った値は二度と取り出せません。GitHub に入れた値も、あとから読み出せません。ほかでも使う値なら、控えを保存してください。控えには秘密の値がそのまま入っています。パスワード管理アプリなど、安全な場所に置いてください。',
        'Once you close this page, the values are gone for good, and GitHub never shows a stored secret again. Save a backup if you need them anywhere else. It holds them in plain text, so keep it somewhere safe, such as a password manager.',
      )),
      h(
        'div',
        { class: 'row' },
        button(t('控えを保存', 'Save the backup'), () => download(filename, content, 'text/plain'), 'primary'),
        made.file
          ? button(t('鍵のファイルも保存 (.p12)', 'Also save the key file (.p12)'), () =>
              download(made.file!.name, made.file!.bytes, 'application/x-pkcs12'),
            )
          : '',
      ),
      field(
        t('保存した控えを選んで確かめる', 'Pick the saved backup to check it'),
        picker,
        t('ファイルはどこにも送りません。中身が合えば次へ進みます。', 'The file is not sent anywhere. If it matches, you go on to the next step.'),
      ),
      result,
      button(t('控えを確かめずに進む', 'Go on without checking a backup'), next),
      android
        ? h(
            'p',
            {},
            h('small', {}, t('Play App Signing を使っていれば、なくしたアップロード鍵は ', 'With Play App Signing, a lost upload key '),
              link('https://support.google.com/googleplay/android-developer/answer/9842756', t('Play Console で取り替えられます', 'can be replaced in Play Console')), t('。', '.')),
          )
        : '',
    );
  }

  function store(repo: string, made: Made) {
    const box = h('div');
    const tab = (label: string, body: () => HTMLElement) => {
      const content = body(); // built once, so switching tabs keeps what is running
      const b = h('button', { type: 'button', 'aria-pressed': 'false' }, label);
      b.addEventListener('click', () => {
        for (const x of tabs) x.setAttribute('aria-pressed', String(x === b));
        box.replaceChildren(content);
      });
      return b;
    };
    const tabs = [
      ...(repo ? [tab(t('自動(試験中)', 'Automatic (experimental)'), () => automatic(repo, made))] : []),
      tab(t('手動', 'By hand'), () => manual(repo, made)),
    ];
    section(
      t('3. GitHub に入れる', '3. Store in GitHub'),
      repo ? h('p', { class: 'target' }, repo) : '',
      h('div', { class: 'row tabs' }, ...tabs),
      box,
    );
    tabs[0].click();
  }

  function manual(repo: string, made: Made) {
    return h(
      'div',
      {},
      h('p', {}, t(
        'GitHub の「New secret」の画面に、名前と値を1つずつ貼ってください。',
        'Paste each name and value into GitHub’s “New secret” page.',
      )),
      repo ? h('p', {}, link(gh.newSecretUrl(repo), t('New secret の画面を開く', 'Open the New secret page'), 'button')) : '',
      ...made.secrets.map((s) =>
        h(
          'div',
          { class: 'secret' },
          h('code', {}, s.name),
          h('div', { class: 'row' }, copyButton(t('名前をコピー', 'Copy name'), () => s.name), copyButton(t('値をコピー', 'Copy value'), () => s.value)),
        ),
      ),
      h('p', {}, t(
        'クリップボードには秘密の値が残ります。貼り終えたら消してください。キーボードアプリなどの履歴に残っている場合は、そちらも消してください。',
        'The secret stays on your clipboard. Clear it when done, and clear any clipboard history your keyboard app keeps.',
      )),
      h(
        'div',
        { class: 'row' },
        copyButton(t('クリップボードを上書きする', 'Overwrite the clipboard'), () => ' '),
        button(t('全部貼り終えた', 'I pasted them all'), () => finish(repo, made, null), 'primary'),
      ),
    );
  }

  function automatic(repo: string, made: Made) {
    const names = made.secrets.map((s) => s.name);
    const token = text('', { type: 'password', placeholder: 'github_pat_…' });
    const log = h('ul', { class: 'log' });
    const actions = h('div', { class: 'row' });
    const problem = h('p', { class: 'error', role: 'alert' });
    const stored = new Set<string>();
    const say = (s: string) => log.append(h('li', {}, s));

    const start = button(t('登録する', 'Store'), () => run(false), 'primary');
    const revokeButton = () => button(t('やめてトークンを無効にする', 'Stop and revoke the token'), revoke);

    async function revoke() {
      const value = token.value.trim();
      say(t('トークンを無効にしています…', 'Revoking the token…'));
      const revoked = await gh.revokeToken(repo, value);
      token.value = '';
      token.disabled = false;
      actions.replaceChildren(start);
      if (revoked) say(t('トークンは無効になりました。', 'The token is revoked.'));
      else
        log.append(
          h('li', { class: 'error' }, t('トークンが無効になったか確かめられませんでした。', 'Could not confirm that the token is revoked. '),
            link(gh.TOKENS_URL, t('GitHub の画面で削除してください', 'Delete it on GitHub'))),
        );
      return revoked;
    }

    async function run(overwrite: boolean) {
      const value = token.value.trim();
      problem.textContent = '';
      if (!gh.isFineGrainedToken(value)) {
        problem.textContent = t(
          'github_pat_ で始まるトークンを貼ってください。',
          'Paste a token that starts with github_pat_.',
        );
        return;
      }
      actions.replaceChildren();
      token.disabled = true;
      try {
        const key = await gh.getPublicKey(repo, value);
        if (!overwrite) {
          const left = names.filter((n) => !stored.has(n));
          const existing = await gh.findExisting(repo, value, left);
          if (existing.length > 0) {
            problem.textContent = t(
              `同じ名前の Secret がもうあります: ${existing.join(', ')}。上書きすると、今の値は元に戻せません。`,
              `These secrets already exist: ${existing.join(', ')}. Overwriting cannot be undone.`,
            );
            actions.replaceChildren(
              button(t('上書きする', 'Overwrite'), () => run(true), 'danger'),
              revokeButton(),
            );
            return;
          }
        }
        for (const s of made.secrets) {
          if (stored.has(s.name)) continue;
          await gh.putSecret(repo, value, key, s);
          stored.add(s.name);
          say(t(`${s.name} を登録しました。`, `Stored ${s.name}.`));
        }
      } catch (e) {
        problem.textContent =
          explain(e) +
          ' ' +
          t(`登録できたのは ${stored.size} / ${names.length} 個です。`, `Stored ${stored.size} of ${names.length}.`);
        token.disabled = false;
        actions.replaceChildren(
          button(t('もう一度', 'Try again'), () => run(overwrite), 'primary'),
          revokeButton(),
        );
        return;
      }
      finish(repo, made, await revoke());
      actions.replaceChildren();
    }

    actions.append(start);
    return h(
      'div',
      {},
      h(
        'ol',
        {},
        h('li', {}, link(gh.newTokenUrl(repo), t('GitHub でトークンを作る', 'Create a token on GitHub'), 'button')),
        h('li', {}, t('「Only select repositories」で、', 'Under “Only select repositories”, choose only '), h('strong', {}, repo), t(' だけを選ぶ', '')),
        h('li', {}, t('権限が「Secrets: Read and write」、期限が1日になっているか確かめて作る', 'Check that the permission is “Secrets: Read and write” and that it expires in 1 day, then generate')),
        h('li', {}, t('できたトークンを、下に貼る', 'Paste the token below')),
      ),
      field(t('トークン', 'Token'), token, t('保存しません。登録が終わったら無効にします。', 'Never saved. It is revoked when the secrets are stored.')),
      problem,
      log,
      actions,
    );
  }

  let finished = false;
  function finish(repo: string, made: Made, revoked: boolean | null) {
    if (finished) return;
    finished = true;
    unfinished = false;
    const names = made.secrets.map((s) => s.name);
    const report = [
      t('Keymaker で作った Secrets:', 'Secrets made with Keymaker:'),
      ...(repo ? [repo] : []),
      ...names.map((n) => `- ${n}`),
    ].join('\n');
    section(
      t('できあがり', 'Done'),
      revoked === null
        ? h('p', {}, t('GitHub の画面に、次の名前が並んでいるか確かめてください。', 'Check that GitHub lists these names.'))
        : h('p', {}, t('GitHub に登録しました。', 'Stored in GitHub.')),
      revoked === false
        ? h('p', { class: 'error' }, t('トークンはまだ有効かもしれません。', 'The token may still be valid. '),
            link(gh.TOKENS_URL, t('GitHub の画面で削除してください', 'Delete it on GitHub')))
        : '',
      h('pre', {}, report),
      copyButton(t('報告用にコピー(値は含みません)', 'Copy as a report (no values)'), () => report),
      ...(android ? [h('h3', {}, t('ワークフローの例', 'Workflow example')), h('pre', {}, workflow(names))] : []),
      h('p', {}, h('small', {}, t('終わったら、このタブを閉じてください。', 'Close this tab when you are done.'))),
    );
  }
}

function workflow([keystore, storePassword, alias, keyPassword]: string[]): string {
  return `- name: Sign the app bundle
  env:
    KEYSTORE: \${{ secrets.${keystore} }}
    STORE_PASSWORD: \${{ secrets.${storePassword} }}
    KEY_ALIAS: \${{ secrets.${alias} }}
    KEY_PASSWORD: \${{ secrets.${keyPassword} }}
  run: |
    printf '%s' "$KEYSTORE" | base64 -d > "$RUNNER_TEMP/upload.p12"
    jarsigner -keystore "$RUNNER_TEMP/upload.p12" -storetype PKCS12 \\
      -storepass:env STORE_PASSWORD -keypass:env KEY_PASSWORD \\
      app/build/outputs/bundle/release/app-release.aab "$KEY_ALIAS"
    rm "$RUNNER_TEMP/upload.p12"`;
}

if (window.top !== window) {
  // A <meta> policy cannot forbid framing, so refuse to work inside a frame.
  app.append(h('p', {}, link(location.href, t('Keymaker を開く', 'Open Keymaker'))));
} else if (page === 'android' || page === 'random') {
  maker(kinds[page]);
} else {
  home();
}
