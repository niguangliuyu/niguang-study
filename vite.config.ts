import { defineConfig } from 'vite';
import { readdirSync, writeFileSync, cpSync } from 'node:fs';
import { resolve } from 'node:path';
function walk(dir: string, prefix = ''): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap(e => e.isDirectory() ? walk(resolve(dir, e.name), `${prefix}${e.name}/`) : [`${prefix}${e.name}`]);
}
export default defineConfig({
  base: './',
  build: { chunkSizeWarningLimit: 1200 },
  plugins: [{ name: 'local-offline-cache', apply: 'build', closeBundle() {
    const root = resolve('dist');
    for (const folder of ['cmaps', 'standard_fonts', 'wasm']) cpSync(resolve('node_modules/pdfjs-dist', folder), resolve(root, 'pdf', folder), { recursive: true });
    const files = walk(root).filter(p => p !== 'sw.js');
    const cache = `codex-restorer-${Date.now()}`;
    writeFileSync(resolve(root, 'sw.js'), `const CACHE=${JSON.stringify(cache)};const FILES=${JSON.stringify(files.map(p => `./${p}`))};
self.addEventListener('install',e=>e.waitUntil(caches.open(CACHE).then(c=>c.addAll(FILES))));
self.addEventListener('activate',e=>e.waitUntil(caches.keys().then(keys=>Promise.all(keys.filter(k=>k.startsWith('codex-restorer-')&&k!==CACHE).map(k=>caches.delete(k)))).then(()=>self.clients.claim())));
self.addEventListener('fetch',e=>{if(e.request.method!=='GET'||new URL(e.request.url).origin!==self.location.origin)return;e.respondWith(caches.match(e.request,{ignoreVary:true}).then(r=>r||fetch(e.request).catch(()=>{if(e.request.mode==='navigate')return caches.match('./index.html',{ignoreVary:true});throw new Error('offline')})))});`);
  } }]
});
