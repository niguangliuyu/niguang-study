import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { strToU8, zipSync } from 'fflate';
import { makePackage, readPackage, validPath } from './package';
describe('portable packages', () => {
  it('round trips Chinese markdown and preserves original attachment bytes', () => {
    const bytes = new Uint8Array([0, 1, 2, 255, 128]);
    const book = readPackage(makePackage('中文标题', '## 正文\n\n**粗体** $x^2$', { 'assets/图片.png': bytes }, ['学习']));
    expect(book.manifest.title).toBe('中文标题'); expect(book.manifest.tags).toEqual(['学习']);
    expect(book.markdown).toContain('**粗体**'); expect(book.files['assets/图片.png']).toEqual(bytes);
  });
  it('reads Python-generated archives and all sample attachments', () => {
    const book = readPackage(new Uint8Array(readFileSync('public/demo.codexview')));
    expect(book.manifest.attachments).toHaveLength(4); expect(book.markdown).toContain('$$');
    expect(book.files['assets/阅读示例.pdf'].slice(0, 4)).toEqual(strToU8('%PDF'));
  });
  it('rejects missing metadata, corrupt ZIPs and unsupported versions', () => {
    expect(() => readPackage(zipSync({ 'content.md': strToU8('hello') }))).toThrow('manifest');
    expect(() => readPackage(strToU8('invalid zip'))).toThrow('无法读取');
    expect(() => readPackage(zipSync({ 'manifest.json': strToU8('{"format":"codexview","version":2}') }))).toThrow('版本');
  });
  it('rejects unsafe paths and missing or unsupported attachments', () => {
    for (const path of ['../secret', '/root/a', 'C:/a', 'a\\b', 'a/../b', 'a\u0000b']) expect(validPath(path)).toBe(false);
    expect(() => readPackage(zipSync({ '../outside.html': strToU8('hello') }))).toThrow('不安全');
    expect(() => makePackage('x', 'y', { 'assets/code.js': strToU8('alert(1)') })).toThrow('附件');
    const book = readPackage(makePackage('x', 'y')); book.manifest.attachments = [{ path: 'assets/missing.pdf', name: 'missing.pdf' }];
    expect(() => readPackage(zipSync({ 'manifest.json': strToU8(JSON.stringify(book.manifest)), 'content.md': strToU8('y') }))).toThrow('缺失');
  });
  it('rejects expansion bombs before decompressing', () => {
    const bytes = makePackage('x', 'y');
    const patched = new Uint8Array(bytes); const view = new DataView(patched.buffer);
    for (let i = 0; i < patched.length - 46; i++) if (view.getUint32(i, true) === 0x02014b50) { view.setUint32(i + 24, 160 * 1024 * 1024, true); break; }
    expect(() => readPackage(patched)).toThrow('过大');
  });
});
