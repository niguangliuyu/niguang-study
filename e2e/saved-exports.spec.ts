import {test,expect,type Page} from '@playwright/test';
import {makePackage} from '../src/package';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';

const counts=(page:Page)=>page.evaluate(async()=>{
  const db=await new Promise<IDBDatabase>((r,j)=>{const q=indexedDB.open('codex-restorer');q.onsuccess=()=>r(q.result);q.onerror=()=>j(q.error);});
  const get=(name:string)=>new Promise<any[]>((r,j)=>{const q=db.transaction(name).objectStore(name).getAll();q.onsuccess=()=>r(q.result);q.onerror=()=>j(q.error);});
  const exports=await get('exports'),files=await get('exportFiles'),books=await get('books');db.close();
  return {exports:exports.map(({id,kind,size,bookId,matchKey})=>({id,kind,size,bookId,matchKey})),files:files.length,books:books.length};
});
async function add(page:Page,title='本地保存检查',content='## 阅读内容\n\n这是一份包含 $E=mc^2$ 的完整回答。') {
  await page.locator('#import-input').setInputFiles({name:'saved.codexview',mimeType:'application/zip',buffer:Buffer.from(makePackage(title,content,{},['测试']))});
}
async function share(page:Page,label:string,status:string) {
  const download=page.waitForEvent('download');await page.getByRole('button',{name:label}).click();const file=await download;
  await expect(page.locator('[data-share-status]')).toHaveText(status,{timeout:30000});return file;
}
async function renderCounter(page:Page) {
  await page.evaluate(()=>{(window as any).renderStarts=0;new MutationObserver(records=>records.forEach(r=>r.addedNodes.forEach(node=>{if(node instanceof HTMLElement&&node.matches('.capture-stage'))(window as any).renderStarts++;}))).observe(document.body,{childList:true});});
}

test('saved PNG and PDF can be read from compact rows, reshared without rendering and deleted independently',async({page,context})=>{
  test.setTimeout(90000);await page.setViewportSize({width:393,height:852});await page.goto('/');await add(page);await page.locator('[data-open]').click();
  await page.getByRole('button',{name:'分享回答'}).click();await expect(page.getByRole('switch',{name:'保存生成的分享文件'})).toBeChecked();
  const first=await share(page,'分享竖版长图','已生成完整长图。');await first.saveAs('artifacts/saved-first.png');
  expect((await counts(page)).exports).toHaveLength(1);await renderCounter(page);
  const repeat=await share(page,'分享竖版长图','已复用本机文件，无需重新生成。');await repeat.saveAs('artifacts/saved-repeat.png');
  expect(readFileSync('artifacts/saved-repeat.png').equals(readFileSync('artifacts/saved-first.png'))).toBe(true);
  expect(await page.evaluate(()=>(window as any).renderStarts)).toBe(0);expect((await counts(page)).exports).toHaveLength(1);
  await share(page,'分享 PDF','已生成完整 PDF。');expect((await counts(page)).exports).toHaveLength(2);
  await page.getByRole('button',{name:'关闭',exact:true}).click();await page.locator('[data-back]').click();
  await expect(page.locator('[data-saved-kind=portrait]')).toBeVisible();await expect(page.locator('[data-saved-kind=pdf]')).toBeVisible();
  await page.screenshot({path:'artifacts/library-0.4-saved.png',fullPage:true});
  await page.locator('[data-saved-kind=portrait]').click();await expect(page.locator('.saved-long-image')).toBeVisible();
  await expect(page.locator('.saved-long-image')).toHaveJSProperty('naturalWidth',780);
  await page.getByRole('button',{name:'PDF',exact:true}).click();await expect(page.locator('[data-page]')).toContainText('1 /');await page.getByLabel('PDF缩放').fill('200');await expect(page.locator('.pdf-zoom-control output')).toHaveText('200%');
  await page.getByRole('button',{name:'关闭',exact:true}).click();
  await page.evaluate(async()=>{await navigator.serviceWorker.ready;if(!navigator.serviceWorker.controller)await new Promise<void>(r=>navigator.serviceWorker.addEventListener('controllerchange',()=>r(),{once:true}));});await context.setOffline(true);await page.reload();
  await page.locator('[data-saved-kind=portrait]').click();await expect(page.locator('.saved-long-image')).toBeVisible();await page.getByRole('dialog').getByRole('button',{name:'原文',exact:true}).click();await expect(page.locator('.prose')).toContainText('完整回答');
  await page.locator('[data-back]').click();await page.locator('[data-menu]').click();await expect(page.locator('.saved-manager-row')).toHaveCount(2);
  await page.getByRole('button',{name:'删除竖版长图',exact:true}).click();await expect(page.locator('.saved-manager-row')).toHaveCount(1);expect((await counts(page)).files).toBe(1);
  await page.getByRole('button',{name:'关闭',exact:true}).click();await expect(page.locator('[data-saved-kind=portrait]')).toHaveCount(0);await expect(page.locator('[data-saved-kind=pdf]')).toBeVisible();
  await page.locator('[data-open]').click();await expect(page.locator('.prose')).toContainText('完整回答');await page.locator('[data-back]').click();await page.locator('[data-menu]').click();await page.locator('[data-delete]').click();await page.locator('[data-confirm-delete]').click();await expect(page.locator('.book-card')).toHaveCount(0);
  const state=await counts(page);expect(state.books).toBe(0);expect(state.exports).toHaveLength(0);expect(state.files).toBe(0);
});

test('global off bypasses old files and never persists new exports; new layout creates a distinct version',async({page})=>{
  test.setTimeout(90000);await page.setViewportSize({width:393,height:852});await page.goto('/');await add(page);await page.locator('[data-open]').click();await page.getByRole('button',{name:'分享回答'}).click();
  await share(page,'分享竖版长图','已生成完整长图。');const original=(await counts(page)).exports[0];
  await page.getByRole('switch',{name:'保存生成的分享文件'}).uncheck();await renderCounter(page);
  await share(page,'分享竖版长图','已生成完整长图。');await share(page,'分享竖版长图','已生成完整长图。');expect(await page.evaluate(()=>(window as any).renderStarts)).toBe(2);
  await share(page,'分享 PDF','已生成完整 PDF。');expect((await counts(page)).exports).toHaveLength(1);
  await page.getByRole('button',{name:'关闭',exact:true}).click();await page.locator('[data-back]').click();await add(page,'第二份资料');await page.locator('[data-open]').first().click();await page.getByRole('button',{name:'分享回答'}).click();await expect(page.getByRole('switch',{name:'保存生成的分享文件'})).not.toBeChecked();
  await page.getByRole('switch',{name:'保存生成的分享文件'}).check();await page.getByRole('button',{name:'关闭',exact:true}).click();await page.locator('[data-back]').click();
  await page.locator('.book-card').filter({hasText:'本地保存检查'}).locator('[data-open]').click();await page.getByRole('button',{name:'阅读设置',exact:true}).click();await page.locator('[data-preset="20"]').click();await page.getByRole('button',{name:'关闭',exact:true}).click();await page.getByRole('button',{name:'分享回答'}).click();
  await share(page,'分享竖版长图','已生成完整长图。');const versions=(await counts(page)).exports;expect(versions).toHaveLength(2);expect(versions.find(e=>e.id!==original.id)!.matchKey).not.toBe(original.matchKey);
  await page.getByRole('button',{name:'关闭',exact:true}).click();await page.locator('[data-back]').click();await page.reload();await page.locator('.book-card').filter({hasText:'本地保存检查'}).locator('[data-saved-kind=portrait]').click();await expect(page.getByLabel('已保存版本').locator('option')).toHaveCount(2);
});

test('upgrading version 1 keeps original books and favorites; dense home shows several entries',async({page})=>{
  await page.setViewportSize({width:393,height:852});
  const bytes=makePackage('旧版收藏资料','## 旧版正文\n\n升级后仍可阅读。',{},[]),id=createHash('sha256').update(bytes).digest('hex');
  await page.addInitScript(({bytes,id})=>{
    if(localStorage.getItem('seeded'))return;
    const q=indexedDB.open('codex-restorer',1);q.onupgradeneeded=()=>q.result.createObjectStore('books',{keyPath:'id'});
    q.onsuccess=()=>{const db=q.result;const tx=db.transaction('books','readwrite');tx.objectStore('books').put({id,title:'旧版收藏资料',created:new Date().toISOString(),imported:new Date().toISOString(),tags:[],favorite:true,size:bytes.length,bytes:new Uint8Array(bytes)});tx.oncomplete=()=>{localStorage.setItem('seeded','true');db.close();};};
  },{bytes:[...bytes],id});
  await page.goto('/');await expect(page.locator('.book-card h2')).toHaveText('旧版收藏资料');await page.locator('[data-open]').click();await expect(page.locator('.prose')).toContainText('升级后仍可阅读');await page.locator('[data-back]').click();
  for(let i=0;i<5;i++)await add(page,`新导入资料 ${i+1}`);
  await expect(page.locator('.book-card')).toHaveCount(6);await expect(page.locator('[data-star].is-favorite')).toHaveCount(1);
  const visible=await page.locator('.book-card').evaluateAll(nodes=>nodes.filter(n=>{const r=n.getBoundingClientRect();return r.top>=0&&r.bottom<innerHeight-70;}).length);expect(visible).toBeGreaterThanOrEqual(3);
  await page.screenshot({path:'artifacts/library-0.4-dense.png',fullPage:true});
});
