import {test,expect,type Page} from '@playwright/test';
import {makePackage} from '../src/package';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';

const folder=(page:Page,name:string)=>page.locator('summary').filter({has:page.getByText(name,{exact:true})}).locator('..');
async function create(page:Page,name:string,parent?:string){
  if(parent){await page.getByRole('button',{name:`管理文件夹 ${parent}`,exact:true}).click();await page.getByRole('button',{name:'新建子文件夹',exact:true}).click();}
  else await page.getByRole('button',{name:'新建文件夹',exact:true}).click();
  await page.locator('[name=folderName]').fill(name);await page.getByRole('button',{name:'创建文件夹',exact:true}).click();await expect(page.getByRole('dialog')).toHaveCount(0);
}
async function add(page:Page,title='研究讲义'){
  const bytes=makePackage(title,'## 主要结论\n\n这份资料包括 $E=mc^2$ 和完整正文。',{},['学习']);
  await page.locator('#import-input').setInputFiles({name:'folder.codexview',mimeType:'application/zip',buffer:Buffer.from(bytes)});await expect(page.locator('.book-card').filter({hasText:title})).toBeVisible();
}
async function moveBook(page:Page,title:string,target:string){
  await page.getByRole('button',{name:`管理 ${title}`,exact:true}).click();await page.getByRole('button',{name:'移动资料',exact:true}).click();
  await page.getByLabel('目标文件夹').selectOption({label:target});await page.getByRole('button',{name:'移动到这里',exact:true}).click();await expect(page.getByRole('dialog')).toHaveCount(0);
}
async function records(page:Page){return page.evaluate(async()=>{
  const db=await new Promise<IDBDatabase>((resolve,reject)=>{const q=indexedDB.open('codex-restorer');q.onsuccess=()=>resolve(q.result);q.onerror=()=>reject(q.error);});
  const get=(store:string)=>new Promise<any[]>(resolve=>{const q=db.transaction(store).objectStore(store).getAll();q.onsuccess=()=>resolve(q.result);});
  const books=await get('books'),folders=await get('folders'),exports=await get('exports'),files=await get('exportFiles');db.close();return {books:books.map(({id,folderId,title})=>({id,folderId,title})),folders,exports:exports.map(({id,bookId,matchKey})=>({id,bookId,matchKey})),files:files.length};
});}

test('inline folders preserve compact cards and move cached PDF/images with their source without regeneration',async({page})=>{
  test.setTimeout(90000);await page.setViewportSize({width:393,height:852});await page.goto('/');await add(page);
  await page.locator('[data-open]').click();await page.getByRole('button',{name:'分享回答',exact:true}).click();
  let downloaded=page.waitForEvent('download');await page.getByRole('button',{name:'分享竖版长图'}).click();await (await downloaded).saveAs('artifacts/folder-before.png');await expect(page.locator('[data-share-status]')).toHaveText('已生成完整长图。');
  downloaded=page.waitForEvent('download');await page.getByRole('button',{name:'分享 PDF'}).click();await downloaded;await expect(page.locator('[data-share-status]')).toHaveText('已生成完整 PDF。');
  await page.getByRole('button',{name:'关闭',exact:true}).click();await page.locator('[data-back]').click();
  const before=await records(page),widthBefore=await page.locator('.book-card').evaluate(el=>el.getBoundingClientRect().width);
  await create(page,'论文学习');await create(page,'毫米波雷达','论文学习');await create(page,'归档');
  await moveBook(page,'研究讲义','资料库 / 论文学习 / 毫米波雷达');
  const nested=folder(page,'毫米波雷达');await expect(nested.locator('.book-card')).toHaveCount(1);await expect(nested.locator('[data-saved-kind=pdf]')).toBeVisible();await expect(nested.locator('[data-saved-kind=portrait]')).toBeVisible();
  expect(await nested.locator('.book-card').evaluate(el=>el.getBoundingClientRect().width)).toBeGreaterThanOrEqual(widthBefore-4);
  const moved=await records(page);expect(moved.books[0].id).toBe(before.books[0].id);expect(moved.exports).toEqual(before.exports);
  const hash=page.url();await folder(page,'论文学习').locator(':scope > summary').click();await expect(nested.locator('.book-card')).toBeHidden();expect(page.url()).toBe(hash);
  await page.reload();await expect(folder(page,'论文学习')).not.toHaveAttribute('open','');
  await page.getByRole('textbox',{name:'搜索资料',exact:true}).fill('研究讲义');await expect(page.locator('.book-card')).toBeVisible();await expect(folder(page,'论文学习')).toHaveAttribute('open','');
  await page.getByRole('textbox',{name:'搜索资料',exact:true}).fill('');await expect(folder(page,'论文学习')).not.toHaveAttribute('open','');await folder(page,'论文学习').locator(':scope > summary').click();
  await page.getByRole('button',{name:'管理文件夹 毫米波雷达',exact:true}).click();await page.getByRole('button',{name:'移动文件夹',exact:true}).click();
  const options=await page.getByLabel('目标文件夹').locator('option').allTextContents();expect(options.some(s=>s.endsWith('/ 毫米波雷达'))).toBe(false);
  await page.getByLabel('目标文件夹').selectOption({label:'资料库 / 归档'});await page.getByRole('button',{name:'移动到这里',exact:true}).click();await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(folder(page,'归档').locator('.book-card')).toHaveCount(1);
  await page.getByRole('button',{name:'管理文件夹 毫米波雷达',exact:true}).click();await page.locator('[name=folderName]').fill('雷达研究');await page.getByRole('button',{name:'保存名称',exact:true}).click();await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(folder(page,'雷达研究').locator('.book-card')).toHaveCount(1);
  await page.evaluate(()=>document.querySelector('.toast')?.remove());await page.screenshot({path:'artifacts/folders-0.5-mobile.png',fullPage:true});
  await folder(page,'雷达研究').locator('[data-saved-kind=pdf]').click();await expect(page.locator('[data-page]')).toContainText('1 /');await page.getByRole('button',{name:'关闭',exact:true}).click();
  await folder(page,'雷达研究').locator('[data-open]').click();await page.getByRole('button',{name:'分享回答'}).click();downloaded=page.waitForEvent('download');await page.getByRole('button',{name:'分享竖版长图'}).click();await(await downloaded).saveAs('artifacts/folder-after.png');await expect(page.locator('[data-share-status]')).toHaveText('已复用本机文件，无需重新生成。');
  expect(readFileSync('artifacts/folder-before.png').equals(readFileSync('artifacts/folder-after.png'))).toBe(true);
});

test('deleting only the folder retains nested contents; explicit recursive deletion clears generated files',async({page})=>{
  test.setTimeout(90000);await page.setViewportSize({width:393,height:852});await page.goto('/');
  await create(page,'资料整理');await create(page,'子目录','资料整理');await add(page);await moveBook(page,'研究讲义','资料库 / 资料整理 / 子目录');
  await page.getByRole('button',{name:'管理文件夹 资料整理',exact:true}).click();await page.getByRole('button',{name:'删除文件夹',exact:true}).click();await page.getByRole('button',{name:'保留内容，移到上一级',exact:true}).click();await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(page.getByRole('button',{name:'管理文件夹 资料整理',exact:true})).toHaveCount(0);await expect(folder(page,'子目录').locator('.book-card')).toHaveCount(1);
  await folder(page,'子目录').locator('[data-open]').click();await page.getByRole('button',{name:'分享回答'}).click();const download=page.waitForEvent('download');await page.getByRole('button',{name:'分享竖版长图'}).click();await download;await expect(page.locator('[data-share-status]')).toHaveText('已生成完整长图。');await page.getByRole('button',{name:'关闭',exact:true}).click();await page.locator('[data-back]').click();
  await add(page,'保留的资料');
  await page.getByRole('button',{name:'管理文件夹 子目录',exact:true}).click();await page.getByRole('button',{name:'删除文件夹',exact:true}).click();
  await page.getByRole('button',{name:'删除文件夹及全部内容',exact:true}).click();await expect(page.getByRole('button',{name:'确认删除全部内容',exact:true})).toBeVisible();
  await page.getByRole('button',{name:'确认删除全部内容',exact:true}).click();await expect(page.getByRole('dialog')).toHaveCount(0);
  const after=await records(page);expect(after.folders).toHaveLength(0);expect(after.books.map(b=>b.title)).toEqual(['保留的资料']);expect(after.exports).toHaveLength(0);expect(after.files).toBe(0);
});

test('empty folder creation, validation, search and keyboard expansion stay on one page',async({page})=>{
  await page.setViewportSize({width:393,height:852});await page.goto('/');await create(page,'空文件夹');
  await expect(folder(page,'空文件夹').getByText(/文件夹是空的/)).toBeVisible();await folder(page,'空文件夹').locator(':scope > summary').focus();await page.keyboard.press('Enter');await expect(folder(page,'空文件夹')).not.toHaveAttribute('open','');
  await page.getByRole('textbox',{name:'搜索资料',exact:true}).fill('空文件夹');await expect(folder(page,'空文件夹')).toHaveAttribute('open','');await page.getByRole('textbox',{name:'搜索资料',exact:true}).fill('');
  await page.getByRole('button',{name:'新建文件夹',exact:true}).click();await page.locator('[name=folderName]').fill('空文件夹');await page.getByRole('button',{name:'创建文件夹',exact:true}).click();await expect(page.locator('.toast')).toContainText('同名');await expect(page.getByRole('dialog')).toBeVisible();
  await page.getByRole('button',{name:'关闭',exact:true}).click();expect((await records(page)).folders).toHaveLength(1);
});

test('version 2 database upgrade retains books and existing image payloads when adding folders',async({page})=>{
  await page.setViewportSize({width:393,height:852});
  const bytes=makePackage('旧版资料与长图','## 升级前的正文',{},[]),id=createHash('sha256').update(bytes).digest('hex');
  const image=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+a5RYAAAAASUVORK5CYII=','base64');
  await page.addInitScript(({bytes,id,image})=>{
    if(localStorage.getItem('seed-v2'))return;
    const q=indexedDB.open('codex-restorer',2);
    q.onupgradeneeded=()=>{const db=q.result;db.createObjectStore('books',{keyPath:'id'});const exports=db.createObjectStore('exports',{keyPath:'id'});exports.createIndex('bookId','bookId');exports.createIndex('matchKey','matchKey',{unique:true});db.createObjectStore('exportFiles',{keyPath:'id'});};
    q.onsuccess=()=>{
      const db=q.result,tx=db.transaction(['books','exports','exportFiles'],'readwrite'),now=new Date().toISOString();
      tx.objectStore('books').put({id,title:'旧版资料与长图',created:now,imported:now,tags:[],favorite:true,size:bytes.length,bytes:new Uint8Array(bytes)});
      tx.objectStore('exports').put({id:'existing-image',bookId:id,kind:'portrait',matchKey:'original-key',created:now,sourceTitle:'旧版资料与长图',layout:'旧版排版',storage:'indexeddb',size:image.length,files:[{name:'原图.png',mime:'image/png',size:image.length}]});
      tx.objectStore('exportFiles').put({id:'existing-image:0',data:new Blob([new Uint8Array(image)],{type:'image/png'})});
      tx.oncomplete=()=>{localStorage.setItem('seed-v2','true');db.close();};
    };
  },{bytes:[...bytes],id,image:[...image]});
  await page.goto('/');await expect(page.locator('.book-card h2')).toHaveText('旧版资料与长图');await expect(page.locator('[data-star].is-favorite')).toHaveCount(1);
  await create(page,'升级后文件夹');await moveBook(page,'旧版资料与长图','资料库 / 升级后文件夹');
  await folder(page,'升级后文件夹').locator('[data-saved-kind=portrait]').click();await expect(page.locator('.saved-long-image')).toHaveJSProperty('naturalWidth',1);
  await page.getByRole('dialog').getByRole('button',{name:'原文',exact:true}).click();await expect(page.locator('.prose')).toContainText('升级前的正文');
});
