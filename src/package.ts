import { t } from './i18n';
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate';

export interface Manifest {
  format: 'codexview'; version: 1; title: string; created: string;
  entry: string; tags: string[]; attachments: { path: string; name: string }[];
}
export interface Book { manifest: Manifest; markdown: string; files: Record<string, Uint8Array>; bytes: Uint8Array }
export const MAX_ARCHIVE = 50 * 1024 * 1024;
const MAX_EXPANDED = 150 * 1024 * 1024;
export const supported = /\.(html?|pdf|docx?|png|jpe?g|webp|gif|bmp|svg|avif)$/i;
export const isImage = (name: string) => /\.(png|jpe?g|webp|gif|bmp|svg|avif)$/i.test(name);
export function validPath(path: unknown): path is string {
  return typeof path === 'string' && path.length > 0 && path.length < 240 &&
    !path.startsWith('/') && !path.includes('\\') && !path.includes(':') &&
    !path.split('/').some(p => p === '..' || p === '.' || !p) && !/[\u0000-\u001f]/.test(path);
}
export function readPackage(bytes: Uint8Array): Book {
  if (bytes.length > MAX_ARCHIVE) throw new Error(t("文件超过 50 MB，请拆分后导入。"));
  let size = 0, count = 0;
  let files: Record<string, Uint8Array>;
  try {
    files = unzipSync(bytes, { filter(info) {
      if (++count > 1000 || (size += info.originalSize) > MAX_EXPANDED) throw new Error(t("包内内容过大或文件过多。"));
      if (info.name.endsWith('/')) return false;
      if (!validPath(info.name)) throw new Error(t("包内包含不安全的文件路径。"));
      return true;
    } });
  } catch (error) { throw new Error(t("无法读取展示包：{0}", error instanceof Error ? error.message : t("ZIP 格式错误"))); }
  if (!files['manifest.json']) throw new Error(t("缺少 manifest.json，请使用打包工具生成展示包。"));
  let value: unknown;
  try { value = JSON.parse(strFromU8(files['manifest.json'])); } catch { throw new Error(t("manifest.json 不是有效 JSON。")); }
  const m = value as Manifest;
  if (!m || m.format !== 'codexview' || m.version !== 1) throw new Error(t("不支持的展示包版本。"));
  if (typeof m.title !== 'string' || !m.title.trim() || m.title.length > 200) throw new Error(t("展示包标题无效。"));
  if (!validPath(m.entry) || !m.entry.endsWith('.md') || !files[m.entry]) throw new Error(t("找不到 Markdown 正文。"));
  if (files[m.entry].length > 2 * 1024 * 1024) throw new Error(t("正文超过 2 MB，请拆分。"));
  if (!Array.isArray(m.tags) || m.tags.some(t => typeof t !== 'string' || t.length > 40) || m.tags.length > 20) throw new Error(t("标签格式无效。"));
  if (typeof m.created !== 'string' || !Number.isFinite(Date.parse(m.created))) throw new Error(t("创建时间无效。"));
  if (!Array.isArray(m.attachments) || m.attachments.some(a => !a || !validPath(a.path) || !files[a.path] || !supported.test(a.path) || typeof a.name !== 'string' || a.name.length > 240)) throw new Error(t("附件格式不支持，或附件文件缺失。"));
  return { manifest: m, markdown: strFromU8(files[m.entry]), files, bytes };
}
export function makePackage(title: string, markdown: string, assets: Record<string, Uint8Array> = {}, tags: string[] = []): Uint8Array {
  const manifest: Manifest = { format: 'codexview', version: 1, title, created: new Date().toISOString(), entry: 'content.md', tags,
    attachments: Object.keys(assets).map(path => ({ path, name: path.split('/').pop()! })) };
  const bytes = zipSync({ 'manifest.json': strToU8(JSON.stringify(manifest, null, 2)), 'content.md': strToU8(markdown), ...assets });
  readPackage(bytes);
  return bytes;
}
export function renamePackage(bytes: Uint8Array, title: string, tags: string[]): Uint8Array {
  const source = readPackage(bytes);
  const manifest: Manifest = { ...source.manifest, title, tags };
  const updated = zipSync({ ...source.files, 'manifest.json': strToU8(JSON.stringify(manifest, null, 2)) });
  readPackage(updated); return updated;
}
export function mime(path: string): string {
  const ext = path.split('.').pop()!.toLowerCase();
  return ({ pdf: 'application/pdf', html: 'text/html', htm: 'text/html', docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', doc: 'application/msword', png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', svg: 'image/svg+xml', webp: 'image/webp', avif: 'image/avif', bmp: 'image/bmp' } as Record<string, string>)[ext] || 'application/octet-stream';
}
export function blobOf(bytes: Uint8Array, type = 'application/octet-stream'): Blob {
  return new Blob([new Uint8Array(bytes).buffer], { type });
}
export function inspectWord(bytes: Uint8Array) {
  let total = 0, count = 0;
  unzipSync(bytes, { filter(info) {
    if (++count > 5000 || (total += info.originalSize) > 50 * 1024 * 1024) throw new Error(t("Word 展开内容过大，请先转换为 PDF 再导入。"));
    return false;
  } });
}
