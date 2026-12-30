import {beforeAll,expect,test,vi} from 'vitest';
import {indexedDB,IDBKeyRange} from 'fake-indexeddb';
const native=vi.hoisted(()=>({files:new Map<string,string>(),failAfter:-1,writes:0}));
vi.mock('@capacitor/core',()=>({Capacitor:{isNativePlatform:()=>true}}));
vi.mock('./preferences',()=>({preferences:{textSize:16,mathSize:18,imageSize:100,textColor:'#292f29',background:'#f7f8f4',highlightColor:'#e7eddf'},isNight:()=>false}));
vi.mock('@capacitor/filesystem',()=>({Directory:{Data:'DATA'},Filesystem:{
  writeFile:vi.fn(async({path,data,directory})=>{if(directory!=='DATA')throw Error('Expected persistent app storage');if(native.failAfter>=0&&native.writes++>=native.failAfter){native.files.set(path,'partial-write');throw Error('Disk full');}native.files.set(path,data);return{uri:'file:///'+path};}),
  readFile:vi.fn(async({path})=>{if(!native.files.has(path))throw Error('File does not exist');return{data:native.files.get(path)};}),
  stat:vi.fn(async({path})=>{if(!native.files.has(path))throw Error('File does not exist');return{size:atob(native.files.get(path)!).length};}),
  getUri:vi.fn(async({path})=>({uri:'file:///'+path})),
  deleteFile:vi.fn(async({path})=>{if(!native.files.delete(path))throw Error('File does not exist');}),
  rmdir:vi.fn(async()=>{})
}}));
let cache:typeof import('./export-cache'),db:typeof import('./database');
beforeAll(async()=>{
  vi.stubGlobal('indexedDB',indexedDB);vi.stubGlobal('IDBKeyRange',IDBKeyRange);vi.stubGlobal('navigator',{storage:{persist:async()=>true}});
  db=await import('./database');cache=await import('./export-cache');
});
async function book(id:string){const b={id,title:'测试资料',created:new Date().toISOString(),imported:new Date().toISOString(),tags:[],favorite:false,size:1,bytes:new Uint8Array([1])};await db.dbRequest('books','readwrite',s=>s.put(b));return b;}
test('native files stay in Data, have shareable extensions, and deleting them preserves the source book',async()=>{
  const b=await book('native-roundtrip'),identity=await cache.exportIdentity(b,'portrait'),bytes=new Uint8Array([1,2,3,4]);
  const record=await cache.saveGeneratedExport(b,'portrait',identity,[{name:'测试资料.png',mime:'image/png',bytes}]);
  expect(record.storage).toBe('native');expect([...native.files.keys()].some(p=>p.startsWith(`generated/${record.id}/`)&&p.endsWith('.png'))).toBe(true);
  expect((await cache.readSavedExport(record))[0].bytes).toEqual(bytes);expect((await cache.savedNativeUris(record))[0]).toContain('.png');
  expect(await db.dbRequest('exportFiles','readonly',s=>s.count())).toBe(0);
  await cache.deleteSavedExport(record.id);expect(await cache.getSavedExport(record.id)).toBeUndefined();expect(await db.dbRequest('books','readonly',s=>s.get(b.id))).toBeDefined();expect(native.files.size).toBe(0);
});
test('partial native saves are rolled back and never become reusable metadata',async()=>{
  const b=await book('native-quota'),identity=await cache.exportIdentity(b,'landscape');native.failAfter=1;native.writes=0;
  try{
    await expect(cache.saveGeneratedExport(b,'landscape',identity,[{name:'1.png',mime:'image/png',bytes:new Uint8Array([1])},{name:'2.png',mime:'image/png',bytes:new Uint8Array([2])}])).rejects.toThrow('Disk full');
    expect(native.files.size).toBe(0);expect(await cache.findSavedExport(b.id,identity.key)).toBeUndefined();
  }finally{native.failAfter=-1;}
});
test('renaming preserves readable old versions and changes the reuse identity; source deletion frees all versions',async()=>{
  const b=await book('native-rename'),identity=await cache.exportIdentity(b,'pdf');
  const record=await cache.saveGeneratedExport(b,'pdf',identity,[{name:'原题.pdf',mime:'application/pdf',bytes:new Uint8Array([37,80,68,70])}]);
  const storage=await import('./storage');
  await storage.replaceBook(b,new Uint8Array([4,5,6]),'新题',[]);
  const records=await db.dbRequest<any[]>('exports','readonly',s=>s.getAll()),moved=records.find(e=>e.id===record.id)!;
  expect(moved.bookId).not.toBe(b.id);expect((await cache.readSavedExport(moved))[0].bytes).toEqual(new Uint8Array([37,80,68,70]));
  const updated=await db.dbRequest<any>('books','readonly',s=>s.get(moved.bookId));expect((await cache.exportIdentity(updated,'pdf')).key).not.toBe(identity.key);
  await storage.deleteBook(updated.id);expect(native.files.size).toBe(0);expect(await cache.getSavedExport(record.id)).toBeUndefined();
});
test('reuse depends on layout and format, while overridden day colors do not invalidate a night export',async()=>{
  const b=await book('identity-check'),prefs=await import('./preferences');
  const first=await cache.exportIdentity(b,'portrait');
  expect((await cache.exportIdentity(b,'landscape')).key).not.toBe(first.key);
  prefs.preferences.textSize=20;expect((await cache.exportIdentity(b,'portrait')).key).not.toBe(first.key);prefs.preferences.textSize=16;
  const night=vi.spyOn(prefs,'isNight').mockReturnValue(true);
  try {
    const before=await cache.exportIdentity(b,'portrait');
    prefs.preferences.background='#eef5fc';prefs.preferences.textColor='#345545';prefs.preferences.highlightColor='#f5e1e6';
    expect((await cache.exportIdentity(b,'portrait')).key).toBe(before.key);
  }finally{night.mockRestore();}
});
