import {beforeAll,expect,test,vi} from 'vitest';
import {indexedDB,IDBKeyRange} from 'fake-indexeddb';
vi.mock('@capacitor/core',()=>({Capacitor:{isNativePlatform:()=>false}}));
vi.mock('./preferences',()=>({preferences:{textSize:16,mathSize:18,imageSize:100,textColor:'#292f29',background:'#f7f8f4',highlightColor:'#e7eddf'},isNight:()=>false}));
let folders:typeof import('./folders'),storage:typeof import('./storage'),db:typeof import('./database'),cache:typeof import('./export-cache');
beforeAll(async()=>{
  vi.stubGlobal('indexedDB',indexedDB);vi.stubGlobal('IDBKeyRange',IDBKeyRange);vi.stubGlobal('navigator',{storage:{persist:async()=>true}});
  db=await import('./database');folders=await import('./folders');storage=await import('./storage');cache=await import('./export-cache');
});
async function book(owner:string,id:string){const value={id,title:id,created:new Date().toISOString(),imported:new Date().toISOString(),tags:[],favorite:true,size:2,bytes:new Uint8Array([1,2]),cloudOwner:owner||undefined};await storage.saveBook(value);return value;}
test('folder moves reject self, descendants, duplicate siblings and other owners atomically',async()=>{
  const a=await folders.createFolder('guard','论文'),b=await folders.createFolder('guard','雷达',a.id),other=await folders.createFolder('other','外部');
  await expect(folders.moveFolder('guard',a.id,b.id)).rejects.toThrow('子文件夹');
  await expect(folders.moveFolder('guard',a.id,a.id)).rejects.toThrow('自身');
  await expect(folders.moveFolder('guard',a.id,other.id)).rejects.toThrow('当前账号');
  await expect(folders.renameFolder('other',a.id,'越权')).rejects.toThrow('当前账号');
  await folders.createFolder('guard','雷达');await expect(folders.moveFolder('guard',b.id,null)).rejects.toThrow('同名');
  await expect(folders.createFolder('guard',' 论文 ')).rejects.toThrow('同名');
  expect((await folders.listFolders('guard')).find(f=>f.id===b.id)?.parentId).toBe(a.id);
});
test('moving a source and its parent leaves ids, cached bytes and reuse identities unchanged',async()=>{
  const a=await folders.createFolder('move','研究'),b=await folders.createFolder('move','信号',a.id),c=await folders.createFolder('move','归档');
  const source=await book('move','source-move'),identity=await cache.exportIdentity(source,'pdf');
  const record=await cache.saveGeneratedExport(source,'pdf',identity,[{name:'完整.pdf',mime:'application/pdf',bytes:new Uint8Array([37,80,68,70])}]);
  await folders.moveBook('move',source.id,b.id);await folders.moveFolder('move',a.id,c.id);
  const updated=(await storage.listBooks()).find(x=>x.id===source.id)!;
  expect(updated.folderId).toBe(b.id);expect(updated.favorite).toBe(true);expect((await cache.exportIdentity(updated,'pdf')).key).toBe(identity.key);
  expect((await cache.readSavedExport(record))[0].bytes).toEqual(new Uint8Array([37,80,68,70]));
  expect(await cache.findSavedExport(updated.id,identity.key)).toBeDefined();
  await expect(folders.moveBook('other',source.id,null)).rejects.toThrow('无法移动');
});
test('keep-contents deletion lifts immediate children and preserves deep structure and exports',async()=>{
  const root=await folders.createFolder('keep','外层'),child=await folders.createFolder('keep','同名',root.id),deep=await folders.createFolder('keep','深层',child.id);
  await folders.createFolder('keep','同名');
  const direct=await book('keep','keep-direct'),nested=await book('keep','keep-deep');
  await folders.moveBook('keep',direct.id,root.id);await folders.moveBook('keep',nested.id,deep.id);
  const record=await cache.saveGeneratedExport(direct,'portrait',await cache.exportIdentity(direct,'portrait'),[{name:'图.png',mime:'image/png',bytes:new Uint8Array([1,3,5])}]);
  await folders.deleteFolderKeepContents('keep',root.id);
  const remaining=await folders.listFolders('keep');expect(remaining.find(f=>f.id===root.id)).toBeUndefined();
  expect(remaining.find(f=>f.id===child.id)).toMatchObject({parentId:null,name:'同名 (2)'});expect(remaining.find(f=>f.id===deep.id)?.parentId).toBe(child.id);
  expect((await storage.listBooks()).find(b=>b.id===direct.id)?.folderId).toBeNull();expect((await cache.readSavedExport(record))[0].bytes).toEqual(new Uint8Array([1,3,5]));
});
test('recursive delete removes only its subtree and both export tables',async()=>{
  const root=await folders.createFolder('delete','删除树'),child=await folders.createFolder('delete','子',root.id),outside=await folders.createFolder('delete','保留树');
  const source=await book('delete','delete-book'),keep=await book('delete','keep-book');await folders.moveBook('delete',source.id,child.id);await folders.moveBook('delete',keep.id,outside.id);
  const record=await cache.saveGeneratedExport(source,'pdf',await cache.exportIdentity(source,'pdf'),[{name:'图.pdf',mime:'application/pdf',bytes:new Uint8Array([7,8,9])}]);
  await folders.deleteFolderWithContents('delete',root.id);
  expect((await folders.listFolders('delete')).map(f=>f.id)).toEqual([outside.id]);expect((await storage.listBooks()).some(b=>b.id===source.id)).toBe(false);expect((await storage.listBooks()).some(b=>b.id===keep.id)).toBe(true);
  expect(await cache.getSavedExport(record.id)).toBeUndefined();expect(await db.dbRequest('exportFiles','readonly',s=>s.get(`${record.id}:0`))).toBeUndefined();
});
