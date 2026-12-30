import { t } from './i18n';
import MarkdownIt from 'markdown-it';
import DOMPurify from 'dompurify';
import katex from 'katex';
import { blobOf, isImage, mime, type Book } from './package';

const md = new MarkdownIt({ html: true, linkify: true, breaks: true });
// Parse formulas as tokens so dollar signs inside code are never converted.
md.inline.ruler.before('escape', 'math', (state, silent) => {
  if (state.src[state.pos] !== '$' || state.src[state.pos + 1] === '$') return false;
  const start = state.pos + 1; let end = start;
  while ((end = state.src.indexOf('$', end)) !== -1 && state.src[end - 1] === '\\') end++;
  if (end < 0 || end === start || /\n/.test(state.src.slice(start, end))) return false;
  if (!silent) { const t = state.push('math_inline', '', 0); t.content = state.src.slice(start, end); }
  state.pos = end + 1; return true;
});
md.block.ruler.before('fence', 'math_block', (state, start, end, silent) => {
  const line = state.src.slice(state.bMarks[start] + state.tShift[start], state.eMarks[start]).trim();
  if (!line.startsWith('$$')) return false;
  if (silent) return true;
  let content = line.slice(2), next = start + 1;
  if (content.endsWith('$$')) content = content.slice(0, -2);
  else {
    let closed = false;
    while (next < end) {
      const part = state.src.slice(state.bMarks[next], state.eMarks[next]); next++;
      if (part.trim().endsWith('$$')) { content += '\n' + part.slice(0, part.lastIndexOf('$$')); closed = true; break; }
      content += '\n' + part;
    }
    if (!closed) return false;
  }
  const token = state.push('math_block', 'div', 0); token.content = content.trim(); token.block = true;
  state.line = next; return true;
});
md.renderer.rules.math_inline = (tokens, i) => `<span data-tex="${md.utils.escapeHtml(tokens[i].content)}"></span>`;
md.renderer.rules.math_block = (tokens, i) => `<div data-tex="${md.utils.escapeHtml(tokens[i].content)}" data-display="true"></div>`;
const fence = md.renderer.rules.fence!;
md.renderer.rules.fence = (tokens, i, options, env, self) => tokens[i].info.trim().toLowerCase() === 'mermaid'
  ? `<figure class="diagram" data-mermaid="${md.utils.escapeHtml(encodeURIComponent(tokens[i].content))}"><figcaption>${t("流程图 · 正在准备…")}</figcaption></figure>`
  : fence(tokens, i, options, env, self);
const diagramJobs = new WeakMap<HTMLElement, Promise<void>>();
let diagramSequence = 0;
export function waitForDiagrams(root: HTMLElement) { return diagramJobs.get(root) || Promise.resolve(); }
async function renderDiagrams(root: HTMLElement, urls: string[]) {
  if (!root.querySelector('[data-mermaid]')) return;
  const { default: mermaid } = await import('mermaid');
  mermaid.initialize({ startOnLoad: false, securityLevel: 'strict', htmlLabels: false, maxTextSize: 30000, maxEdges: 250, suppressErrorRendering: true,
    secure: ['securityLevel', 'startOnLoad', 'maxTextSize', 'maxEdges', 'htmlLabels', 'theme', 'themeVariables'],
    theme: 'base', themeVariables: { fontFamily: 'sans-serif', fontSize: '16px', primaryColor: '#f7f8f4', primaryTextColor: '#292f29', primaryBorderColor: '#747c71', lineColor: '#747c71' } });
  for (const figure of root.querySelectorAll<HTMLElement>('[data-mermaid]')) {
    let source: string;
    try { source = decodeURIComponent(figure.dataset.mermaid!); } catch { source = figure.dataset.mermaid!; }
    try {
      // Per-diagram config is not executed. The viewer owns security, fonts and theme.
      const text = source.replace(/^---\s*\n[\s\S]*?\n---\s*\n/, '').replace(/%%\{[\s\S]*?\}%%/g, '');
      const { svg } = await mermaid.render(`cvdiagram${++diagramSequence}`, text);
      const clean = DOMPurify.sanitize(svg, { USE_PROFILES: { svg: true, svgFilters: true }, FORBID_TAGS: ['script', 'foreignObject', 'a', 'image', 'use'], FORBID_ATTR: ['onload', 'onclick', 'onerror', 'href', 'xlink:href'] });
      // SVG is an image resource, isolated from the app DOM; local markers/styles stay intact.
      const url = URL.createObjectURL(new Blob([clean], { type: 'image/svg+xml' })); urls.push(url);
      if (!figure.isConnected) continue;
      const img = document.createElement('img'); img.src = url; img.alt = t("流程图"); img.className = 'diagram-image'; img.tabIndex = 0; img.setAttribute('role', 'button'); img.setAttribute('aria-label', t("放大查看流程图")); img.dataset.diagramPreview = '';
      figure.innerHTML = `<figcaption>${t("流程图 · 点击放大查看")}</figcaption>`; figure.prepend(img);
    } catch {
      figure.innerHTML = `<figcaption>${t("流程图未能渲染，已保留原始内容")}</figcaption>`;
      const pre = document.createElement('pre'); pre.textContent = source; figure.append(pre);
    }
  }
}

DOMPurify.addHook('uponSanitizeAttribute', (node, data) => {
  if (node.nodeName === 'IMG' && data.attrName === 'src') {
    node.setAttribute('data-local-src', data.attrValue);
    data.keepAttr = false;
  }
});
export const cleanHtml = (html: string) => DOMPurify.sanitize(html, {
  USE_PROFILES: { html: true },
  FORBID_TAGS: ['style', 'script', 'iframe', 'object', 'embed', 'form', 'input', 'button', 'video', 'audio', 'source', 'link', 'meta', 'base'],
  FORBID_ATTR: ['style', 'srcset', 'id', 'name', 'ping', 'background', 'poster'], ADD_ATTR: ['data-tex', 'data-display', 'data-local-src', 'data-mermaid']
});
function assetPath(raw: string, base: string): string {
  try { raw = decodeURIComponent(raw); } catch { return ''; }
  if (/^[a-z][a-z0-9+.-]*:|^\/\//i.test(raw)) return '';
  if (raw.startsWith('assets/')) return raw;
  const segments = (base + raw).split('/'); const clean: string[] = [];
  for (const segment of segments) { if (segment === '..') { if (!clean.length) return ''; clean.pop(); } else if (segment && segment !== '.') clean.push(segment); }
  return clean.join('/');
}
export function hydrateContent(root: HTMLElement, book: Book, urls: string[], base = '') {
  root.querySelectorAll('img').forEach(img => {
    const raw = img.getAttribute('data-local-src') || '';
    img.removeAttribute('data-local-src');
    const path = assetPath(raw, base);
    if (book.files[path] && isImage(path)) {
      const url = URL.createObjectURL(blobOf(book.files[path], mime(path))); urls.push(url); img.src = url;
      img.loading = 'lazy'; img.dataset.asset = path; img.tabIndex = 0; img.setAttribute('role', 'button'); img.setAttribute('aria-label', t("查看图片：{0}", img.alt || path));
    } else {
      const note = document.createElement('span'); note.className = 'missing-image';
      note.textContent = t("［图片未打包：{0}］", img.alt || path); img.replaceWith(note);
    }
  });
  root.querySelectorAll('a').forEach(a => {
    const href = a.getAttribute('href') || '';
    const path = assetPath(href, base);
    if (book.files[path]) { a.dataset.asset = path; a.href = '#attachment'; }
    else if (/^https?:\/\/|^mailto:/i.test(href)) { a.target = '_blank'; a.rel = 'noopener noreferrer'; }
    else { a.removeAttribute('href'); }
  });
  root.querySelectorAll<HTMLElement>('[data-tex]').forEach(el => {
    try { katex.render(el.dataset.tex!, el, { displayMode: el.dataset.display === 'true', throwOnError: false, trust: false, maxExpand: 500, maxSize: 20, strict: 'warn' }); }
    catch { el.textContent = el.dataset.tex!; }
  });
  root.querySelectorAll('table').forEach(table => {
    const wrap = document.createElement('div'); wrap.className = 'table-scroll'; wrap.tabIndex = 0; wrap.setAttribute('role', 'region'); wrap.setAttribute('aria-label', t("表格，可左右滑动"));
    table.before(wrap); wrap.append(table);
    const hint = document.createElement('div'); hint.className = 'scroll-hint'; hint.textContent = t("表格 · 左右滑动查看"); wrap.before(hint);
  });
  root.querySelectorAll<HTMLElement>('[data-display]').forEach(el => { el.tabIndex = 0; el.setAttribute('role', 'region'); el.setAttribute('aria-label', t("公式，可左右滑动")); el.insertAdjacentHTML('beforebegin', `<div class="scroll-hint">${t("公式 · 左右滑动查看")}</div>`); });
  diagramJobs.set(root, renderDiagrams(root, urls));
}
export function renderMarkdown(root: HTMLElement, book: Book, urls: string[]) {
  root.innerHTML = cleanHtml(md.render(book.markdown)); hydrateContent(root, book, urls);
}
