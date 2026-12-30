import { t } from './i18n';
import { toSvg } from 'html-to-image';
import { waitForDiagrams } from './render';

export type ExportProgress = (percent: number, detail: string) => void;
export interface Slice { offset: number; height: number }
export interface PreparedReply {
  width: number; height: number; imageCount: number; background: string; textColor: string; title: string;
  slices(maxHeight: number, pageBreaks?: boolean): Slice[];
  render(parts: Slice[], progress: ExportProgress, consume: (bytes: Uint8Array, part: Slice, index: number) => Promise<void>, signal?: AbortSignal): Promise<void>;
  dispose(): void;
}
const SCALE = 2;
export const imageTileHeight = (width: number) => Math.min(7900, Math.floor(16000000 / (width * SCALE * SCALE)));
export const paint = () => new Promise<void>(resolve => requestAnimationFrame(() => setTimeout(resolve, 0)));
const check = (signal?: AbortSignal) => { signal?.throwIfAborted(); };

// Cache the bundled WOFF2 faces once. The library's preferred-format regex can
// drop alternating faces; fetching all three formats also needlessly slows phones.
let fonts: Promise<string> | undefined;
function embeddedFonts(): Promise<string> {
  if (fonts) return fonts;
  fonts = (async () => {
    const rules: CSSFontFaceRule[] = [];
    for (const sheet of document.styleSheets) {
      try { for (const rule of sheet.cssRules) if (rule.type === CSSRule.FONT_FACE_RULE) rules.push(rule as CSSFontFaceRule); } catch { /* installed viewer uses local styles */ }
    }
    return (await Promise.all(rules.map(async rule => {
      const source = rule.style.getPropertyValue('src').match(/url\(["']?([^"')]+)["']?\)\s*format\(["']?woff2["']?\)/i)?.[1];
      if (!source) return '';
      const url = new URL(source, rule.parentStyleSheet?.href || location.href);
      if (url.origin !== location.origin) return '';
      const response = await fetch(url); if (!response.ok) throw new Error(t("公式字体未能读取，请重试。"));
      const data = await response.blob();
      const encoded = await new Promise<string>((resolve, reject) => { const reader = new FileReader(); reader.onerror = () => reject(new Error(t("读取公式字体失败。"))); reader.onload = () => resolve(String(reader.result)); reader.readAsDataURL(data); });
      const style = rule.style.cssText.replace(/src\s*:[\s\S]*?;(?=\s*(?:font-|$))/i, `src: url("${encoded}") format("woff2");`);
      return `@font-face {${style}}`;
    }))).join('\n');
  })().catch(error => { fonts = undefined; throw error; });
  return fonts;
}

export async function prepareReply(source: HTMLElement, width: number, progress: ExportProgress, signal?: AbortSignal): Promise<PreparedReply> {
  progress(2, t("正在准备正文与流程图")); await paint(); check(signal);
  await waitForDiagrams(source.querySelector<HTMLElement>('.prose')!); check(signal);
  const stage = document.createElement('div'); stage.className = 'capture-stage'; stage.style.width = `${width}px`;
  const article = source.cloneNode(true) as HTMLElement; article.classList.add('capture-article');
  stage.append(article); document.body.append(stage);
  let disposed = false;
  const dispose = () => { disposed = true; stage.remove(); };
  try {
    article.querySelectorAll('[id]').forEach(el => el.removeAttribute('id'));
    article.querySelectorAll('.katex-mathml').forEach(el => el.remove());
    progress(8, t("正在读取图片与字体")); await paint();
    await Promise.all([...article.querySelectorAll('img')].map(async img => { img.loading = 'eager'; try { await img.decode(); } catch { throw new Error(t("有图片尚未加载，待图片显示后再分享。")); } }));
    await document.fonts.ready; check(signal);
    for (const outer of article.querySelectorAll<HTMLElement>('.table-scroll, [data-display]')) {
      const child = outer.querySelector<HTMLElement>('table, .katex-display'); if (!child) continue;
      outer.classList.add('capture-fit'); child.style.width = 'max-content'; child.style.maxWidth = 'none';
      const natural = Math.max(child.scrollWidth, child.getBoundingClientRect().width);
      const css = getComputedStyle(outer);
      const ratio = Math.min(1, (outer.clientWidth - parseFloat(css.paddingLeft) - parseFloat(css.paddingRight)) / natural);
      if (ratio < 1) { const height = child.getBoundingClientRect().height; child.style.transform = `scale(${ratio})`; child.style.transformOrigin = 'top left'; outer.style.height = `${Math.ceil(height * ratio) + 12}px`; }
    }
    const height = Math.ceil(article.getBoundingClientRect().height);
    if (!height || height > 500000) throw new Error(t("这篇资料过长，请分篇分享或使用展示包。"));
    const top = article.getBoundingClientRect().top;
    const blocks = [...article.querySelectorAll<HTMLElement>('.prose>*, .prose li, .prose tr, .attachment, .reader-meta, .reader-tags, .reader>h1')]
      .map(el => { const r = el.getBoundingClientRect(); return { start: r.top - top, end: r.bottom - top }; });
    // Keep a heading with the first following block when choosing PDF page breaks.
    article.querySelectorAll<HTMLElement>('.prose>h1,.prose>h2,.prose>h3').forEach(heading => {
      const next = heading.nextElementSibling;
      if (next) blocks.push({ start:heading.getBoundingClientRect().top - top, end:next.getBoundingClientRect().bottom - top });
    });
    const background = getComputedStyle(stage).backgroundColor, textColor = getComputedStyle(stage).color;
    let serialized: Promise<SVGSVGElement> | undefined;
    const slices = (maxHeight: number, pageBreaks = false): Slice[] => {
      const parts: Slice[] = []; let offset = 0;
      while (offset < height) {
        let end = Math.min(height, offset + maxHeight);
        if (pageBreaks && end < height) {
          const crossing = blocks.filter(b => b.start < end && b.end > end && b.end - b.start < maxHeight);
          const boundary = crossing.length ? Math.min(...crossing.map(b => b.start)) : end;
          if (boundary > offset + maxHeight * .55) end = Math.floor(boundary);
        }
        parts.push({ offset, height: end - offset }); offset = end;
      }
      return parts;
    };
    const serialize = () => serialized ||= (async () => {
      progress(22, t("正在准备离线公式字体")); await paint();
      const fontEmbedCSS = await embeddedFonts(); check(signal);
      progress(30, t("正在排版完整内容")); await paint();
      stage.style.height = `${height}px`;
      // Clone and embed once; changing the SVG viewport renders each slice.
      const data = await toSvg(stage, { width, height, fontEmbedCSS, style: { position: 'static' } }); check(signal);
      const svg = new DOMParser().parseFromString(decodeURIComponent(data.slice(data.indexOf(',') + 1)), 'image/svg+xml');
      if (svg.querySelector('parsererror')) throw new Error(t("排版未能完成，请重新生成。"));
      const root = svg.documentElement as unknown as SVGSVGElement;
      const foreign = root.querySelector('foreignObject')!; foreign.setAttribute('width', String(width)); foreign.setAttribute('height', String(height));
      return root;
    })();
    progress(18, t("已完成排版，正在检查导出尺寸")); await paint();
    return { width, height, background, textColor, title: source.querySelector('h1')?.textContent || 'CodexView', imageCount: Math.ceil(height / imageTileHeight(width)), slices, dispose,
      async render(parts, report, consume, renderSignal = signal) {
        const root = await serialize();
        for (let index = 0; index < parts.length; index++) {
          check(renderSignal); if (disposed) throw new DOMException(t("已取消"), 'AbortError');
          const part = parts[index]; report(45 + Math.floor(index / parts.length * 45), t("正在生成第 {0} / {1} 页", index + 1, parts.length)); await paint();
          root.setAttribute('height', String(part.height)); root.setAttribute('viewBox', `0 ${part.offset} ${width} ${part.height}`);
          const url = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(new XMLSerializer().serializeToString(root));
          const image = new Image(); image.src = url; await image.decode(); check(renderSignal);
          const canvas = document.createElement('canvas'); canvas.width = width * SCALE; canvas.height = Math.ceil(part.height * SCALE);
          const context = canvas.getContext('2d'); if (!context) throw new Error(t("手机内存不足，请缩小字号后重试。"));
          context.fillStyle = background; context.fillRect(0, 0, canvas.width, canvas.height); context.drawImage(image, 0, 0, canvas.width, canvas.height);
          const blob = await new Promise<Blob>((resolve, reject) => canvas.toBlob(b => b ? resolve(b) : reject(new Error(t("生成图片失败，请重试。"))), 'image/png'));
          canvas.width = 0; canvas.height = 0; image.src = ''; check(renderSignal);
          await consume(new Uint8Array(await blob.arrayBuffer()), part, index);
          report(45 + Math.floor((index + 1) / parts.length * 45), t("已完成 {0} / {1} 页", index + 1, parts.length)); await paint();
        }
      }
    };
  } catch (error) { dispose(); throw error; }
}

export async function captureReply(source: HTMLElement, width: number, progress: (n: number, total: number) => void): Promise<Uint8Array[]> {
  const ready = await prepareReply(source, width, () => {});
  try {
    const images: Uint8Array[] = [], parts = ready.slices(imageTileHeight(width));
    await ready.render(parts, () => {}, async (bytes, _, i) => { images.push(bytes); progress(i + 1, parts.length); });
    return images;
  } finally { ready.dispose(); }
}
