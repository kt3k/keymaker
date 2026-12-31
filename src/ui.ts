const asked = new URLSearchParams(location.search).get('lang');
export const lang: 'ja' | 'en' =
  asked === 'ja' || asked === 'en' ? asked : navigator.language.startsWith('ja') ? 'ja' : 'en';
export const t = (ja: string, en: string): string => (lang === 'ja' ? ja : en);

type Child = Node | string | null | false;
type Props = Record<string, string | boolean | ((e: Event) => void)>;

/** Builds an element. Text is always set as text, never parsed as HTML. */
export function h<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  props: Props = {},
  ...children: Child[]
): HTMLElementTagNameMap[K] {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (typeof v === 'function') el.addEventListener(k, v);
    else if (typeof v === 'boolean') el.toggleAttribute(k, v);
    else el.setAttribute(k, v);
  }
  el.append(...children.filter((c): c is Node | string => c !== null && c !== false));
  return el;
}

export const link = (href: string, text: string, cls = '') =>
  h('a', { href, target: '_blank', rel: 'noopener noreferrer', class: cls }, text);

export function button(text: string, onclick: (b: HTMLButtonElement) => unknown, cls = '') {
  const b = h('button', { type: 'button', class: cls }, text);
  b.addEventListener('click', async () => {
    b.disabled = true;
    try {
      await onclick(b);
    } finally {
      b.disabled = false;
    }
  });
  return b;
}

export function copyButton(text: string, value: () => string) {
  return button(text, async (b) => {
    let ok = true;
    try {
      await navigator.clipboard.writeText(value());
    } catch {
      ok = false;
    }
    b.textContent = ok ? t('コピーしました', 'Copied') : t('コピーできませんでした', 'Could not copy');
    await new Promise((done) => setTimeout(done, 1200));
    b.textContent = text;
  });
}

export function field(label: string, input: HTMLElement, hint?: string) {
  return h('label', { class: 'field' }, h('span', {}, label), input, !!hint && h('small', {}, hint));
}

export function download(name: string, data: BlobPart, type: string) {
  const url = URL.createObjectURL(new Blob([data], { type }));
  h('a', { href: url, download: name }).click();
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}
