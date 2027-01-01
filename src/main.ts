import * as gh from './github.ts';
import { backupText, kinds, type Kind, type Made } from './kinds.ts';
import { button, copyButton, download, field, h, link } from './ui.ts';

const app = document.querySelector<HTMLElement>('#app')!;
const page = document.body.dataset.page!;
const query = new URLSearchParams(location.search);

function header(title: string, lead: string) {
  return h(
    'header',
    {},
    h(
      'nav',
      {},
      h('a', { href: page === 'home' ? './' : '../', class: 'brand' }, 'Keymaker'),
    ),
    h('h1', {}, title),
    h('p', {}, lead),
  );
}

const footer = () =>
  h(
    'footer',
    {},
    'What you make stays in this browser and goes to GitHub only encrypted. No server, no analytics, no third-party scripts.',
    ' ',
    link('https://github.com/kt3k/keymaker', 'Source code'),
  );

function home() {
  const card = (href: string, title: string, text: string) =>
    h('a', { href, class: 'card' }, h('strong', {}, title), h('span', {}, text));
  app.append(
    header(
      'Make secrets where you are',
      'Make keys and passwords inside your browser and store them in GitHub Actions Secrets.',
    ),
    card(
      './random/',
      'Random string',
      'For webhook secrets, session signing and so on',
    ),
    card(
      './android/',
      'Android upload key',
      'The key that signs apps for Google Play',
    ),
    h('p', {}, link('https://github.com/kt3k/keymaker/blob/main/README.md#examples', 'Examples of what to use it for')),
    footer(),
  );
}

function explain(e: unknown): string {
  const status = e instanceof gh.GitHubError ? e.status : -1;
  const detail = e instanceof Error ? ` (${e.message})` : '';
  const text =
    status === 0
      ? 'No answer from GitHub. Check your connection. If it keeps happening, use “By hand”.'
      : status === 401
        ? 'The token is wrong or no longer valid.'
        : status === 403 || status === 404
          ? 'This token cannot write the repository’s secrets. Check the selected repository and permission. An organization may have to approve the token.'
          : 'Something failed.';
  return text + detail;
}

function maker(kind: Kind) {
  const android = kind.id === 'android';
  app.append(
    android
      ? header(
          'Make an Android upload key',
          'No PC and no keytool needed.',
        )
      : header(
          'Make a random string',
          '32 bytes (256 bits) of randomness.',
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
      ? h('p', { class: 'warn' }, 'The link you opened filled in these values. Check that the repository is yours.')
      : '',
    field(
      'Repository',
      repoInput,
      'May be empty if you will paste the values by hand.',
    ),
    ...(android
      ? [field('App name', appInput, 'Becomes the certificate’s name, which is public.')]
      : [field('Format', format)]),
    android
      ? h(
          'details',
          { open: query.has('names') },
          h('summary', {}, 'Secret names'),
          ...nameInputs.map((n, i) => field(kind.names[i], n)),
        )
      : field('Secret name', nameInputs[0]),
    button(
      'Make',
      async () => {
        const repo = repoInput.value.trim();
        const names = nameInputs.map((n) => n.value.trim());
        const appName = appInput.value.trim();
        const bad = names.find((n) => !gh.isSecretName(n));
        error.textContent =
          repo && !gh.isRepo(repo)
            ? 'Write the repository as owner/repo.'
            : android && !appName
              ? 'Enter the app name.'
              : bad !== undefined
                ? `“${bad}” cannot be a secret name.`
                : new Set(names.map((n) => n.toUpperCase())).size < names.length
                  ? 'Two names are the same.'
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
  section('1. Make', form);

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
          ? 'The backup is saved correctly.'
          : 'That is not the backup file.';
        if (ok) next();
      },
    });
    section(
      '2. Save a backup (optional)',
      h('p', { class: 'warn' }, 'Once you close this page, the values are gone for good, and GitHub never shows a stored secret again. Save a backup if you need them anywhere else. It holds them in plain text, so keep it somewhere safe, such as a password manager.'),
      h(
        'div',
        { class: 'row' },
        button('Save the backup', () => download(filename, content, 'text/plain'), 'primary'),
        made.file
          ? button('Also save the key file (.p12)', () =>
              download(made.file!.name, made.file!.bytes, 'application/x-pkcs12'),
            )
          : '',
      ),
      field(
        'Pick the saved backup to check it',
        picker,
        'The file is not sent anywhere. If it matches, you go on to the next step.',
      ),
      result,
      button('Go on without checking a backup', next),
      android
        ? h(
            'p',
            {},
            h('small', {}, 'With Play App Signing, a lost upload key ',
              link('https://support.google.com/googleplay/android-developer/answer/9842756', 'can be replaced in Play Console'), '.'),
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
      ...(repo ? [tab('Automatic (experimental)', () => automatic(repo, made))] : []),
      tab('By hand', () => manual(repo, made)),
    ];
    section(
      '3. Store in GitHub',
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
      h('p', {}, 'Paste each name and value into GitHub’s “New secret” page.'),
      repo ? h('p', {}, link(gh.newSecretUrl(repo), 'Open the New secret page', 'button')) : '',
      ...made.secrets.map((s) =>
        h(
          'div',
          { class: 'secret' },
          h('code', {}, s.name),
          h('div', { class: 'row' }, copyButton('Copy name', () => s.name), copyButton('Copy value', () => s.value)),
        ),
      ),
      h('p', {}, 'The secret stays on your clipboard. Clear it when done, and clear any clipboard history your keyboard app keeps.'),
      h(
        'div',
        { class: 'row' },
        copyButton('Overwrite the clipboard', () => ' '),
        button('I pasted them all', () => finish(repo, made, null), 'primary'),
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

    const start = button('Store', () => run(false), 'primary');
    const revokeButton = () => button('Stop and revoke the token', revoke);

    async function revoke() {
      const value = token.value.trim();
      say('Revoking the token…');
      const revoked = await gh.revokeToken(repo, value);
      token.value = '';
      token.disabled = false;
      actions.replaceChildren(start);
      if (revoked) say('The token is revoked.');
      else
        log.append(
          h('li', { class: 'error' }, 'Could not confirm that the token is revoked. ',
            link(gh.TOKENS_URL, 'Delete it on GitHub')),
        );
      return revoked;
    }

    async function run(overwrite: boolean) {
      const value = token.value.trim();
      problem.textContent = '';
      if (!gh.isFineGrainedToken(value)) {
        problem.textContent = 'Paste a token that starts with github_pat_.';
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
            problem.textContent = `These secrets already exist: ${existing.join(', ')}. Overwriting cannot be undone.`;
            actions.replaceChildren(
              button('Overwrite', () => run(true), 'danger'),
              revokeButton(),
            );
            return;
          }
        }
        for (const s of made.secrets) {
          if (stored.has(s.name)) continue;
          await gh.putSecret(repo, value, key, s);
          stored.add(s.name);
          say(`Stored ${s.name}.`);
        }
      } catch (e) {
        problem.textContent =
          explain(e) +
          ' ' +
          `Stored ${stored.size} of ${names.length}.`;
        token.disabled = false;
        actions.replaceChildren(
          button('Try again', () => run(overwrite), 'primary'),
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
        h('li', {}, link(gh.newTokenUrl(repo), 'Create a token on GitHub', 'button')),
        h('li', {}, 'Under “Only select repositories”, choose only ', h('strong', {}, repo)),
        h('li', {}, 'Check that the permission is “Secrets: Read and write” and that it expires in 1 day, then generate'),
        h('li', {}, 'Paste the token below'),
      ),
      field('Token', token, 'Never saved. It is revoked when the secrets are stored.'),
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
      'Secrets made with Keymaker:',
      ...(repo ? [repo] : []),
      ...names.map((n) => `- ${n}`),
    ].join('\n');
    section(
      'Done',
      revoked === null
        ? h('p', {}, 'Check that GitHub lists these names.')
        : h('p', {}, 'Stored in GitHub.'),
      revoked === false
        ? h('p', { class: 'error' }, 'The token may still be valid. ',
            link(gh.TOKENS_URL, 'Delete it on GitHub'))
        : '',
      h('pre', {}, report),
      copyButton('Copy as a report (no values)', () => report),
      ...(android ? [h('h3', {}, 'Workflow example'), h('pre', {}, workflow(names))] : []),
      h('p', {}, h('small', {}, 'Close this tab when you are done.')),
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
  app.append(h('p', {}, link(location.href, 'Open Keymaker')));
} else if (page === 'android' || page === 'random') {
  maker(kinds[page]);
} else {
  home();
}
