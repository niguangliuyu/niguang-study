import { t, locale } from './i18n';
import { Capacitor } from '@capacitor/core';
import { Filesystem, Directory } from '@capacitor/filesystem';
import { database, dbRequest } from './database';
import { blobOf } from './package';
import { preferences, isNight } from './preferences';
import type { SavedBook } from './storage';

export interface ExportFile { name: string; mime: string; bytes: Uint8Array }
export interface SavedExport {
  id: string; bookId: string; sourceTitle: string; kind: string; matchKey: string; created: string;
  layout: string; size: number; storage: 'native' | 'indexeddb';
  files: { name: string; mime: string; size: number }[];
}
export const exportKindLabel = (kind: string) => ({ portrait:t("竖版长图"), landscape:t("横版长图"), pdf:'PDF' }[kind] || kind);
export const keepGeneratedFiles = () => localStorage.getItem('keep-generated-files') !== 'false';
export function setKeepGeneratedFiles(value: boolean) { localStorage.setItem('keep-generated-files',String(value)); }

export async function exportIdentity(book: SavedBook, kind: string): Promise<{ key: string; layout: string }> {
  const p = preferences, dark = isNight();
  const input = JSON.stringify({ renderer:'0.4.0',...(locale==='en-US'?{locale}:{}),book:book.id,kind,text:p.textSize,math:p.mathSize,image:p.imageSize,dark,
    foreground:dark?'#ffffff':p.textColor, background:dark?'#000000':p.background, highlight:dark?'#202020':p.highlightColor });
  const digest = await crypto.subtle.digest('SHA-256',new TextEncoder().encode(input));
  return { key:Array.from(new Uint8Array(digest),b=>b.toString(16).padStart(2,'0')).join(''),
    layout:t("文字 {0} · 公式 {1} · 图片 {2}% · {3}", p.textSize, p.mathSize, p.imageSize, dark?t("黑夜"):t("日间")) };
}
export async function listSavedExports(bookIds: string[]): Promise<SavedExport[]> {
  const visible = new Set(bookIds);
  return (await dbRequest<SavedExport[]>('exports','readonly',s=>s.getAll())).filter(e=>visible.has(e.bookId)).sort((a,b)=>b.created.localeCompare(a.created));
}
export const getSavedExport = (id: string) => dbRequest<SavedExport | undefined>('exports','readonly',s=>s.get(id));
export const findSavedExport = (bookId: string, key: string) => dbRequest<SavedExport | undefined>('exports','readonly',s=>s.index('matchKey').get(key)).then(e=>e?.bookId===bookId?e:undefined);
const path = (id: string, index: number, name: string) => {
  if(!/^[a-f0-9-]{36}$/i.test(id))throw new Error(t("本地文件标识无效。"));
  return `generated/${id}/${index+1}-${name.replace(/[<>:"/\\|?*\u0000-\u001f]/g,'_').slice(0,170)}`;
};
const base64 = (bytes: Uint8Array) => { let data=''; for(let i=0;i<bytes.length;i+=8192)data+=String.fromCharCode(...bytes.subarray(i,i+8192)); return btoa(data); };
const missing = (e: unknown) => /not exist|not found|ENOENT/i.test(String((e as Error)?.message||e));
async function removeNativeFiles(record: Pick<SavedExport,'id'|'files'>) {
  for(let i=0;i<record.files.length;i++) {
    try { await Filesystem.deleteFile({ path:path(record.id,i,record.files[i].name),directory:Directory.Data }); } catch(e) { if(!missing(e))throw e; }
  }
  try { await Filesystem.rmdir({ path:`generated/${record.id}`,directory:Directory.Data }); } catch(e) { if(!missing(e))throw e; }
}

export async function saveGeneratedExport(book: SavedBook, kind: string, identity: {key:string;layout:string}, files: ExportFile[]): Promise<SavedExport> {
  if(!files.length||files.some(f=>!f.bytes.length))throw new Error(t("生成文件为空，无法保存。"));
  const old = await findSavedExport(book.id,identity.key); if(old)return old;
  const record: SavedExport = { id:crypto.randomUUID(),bookId:book.id,sourceTitle:book.title,kind,matchKey:identity.key,layout:identity.layout,
    created:new Date().toISOString(),size:files.reduce((n,f)=>n+f.bytes.length,0),storage:Capacitor.isNativePlatform()?'native':'indexeddb',files:files.map(f=>({ name:f.name,mime:f.mime,size:f.bytes.length })) };
  try {
    if(record.storage==='native') for(let i=0;i<files.length;i++) {
      await Filesystem.writeFile({ path:path(record.id,i,record.files[i].name),directory:Directory.Data,data:base64(files[i].bytes),recursive:true });
    }
    const db=await database;
    await new Promise<void>((resolve,reject)=>{
      const tx=db.transaction(['books','exports','exportFiles'],'readwrite');
      const check=tx.objectStore('books').get(book.id);
      check.onsuccess=()=>{
        if(!check.result){tx.abort();return;}
        tx.objectStore('exports').add(record);
        if(record.storage==='indexeddb') files.forEach((f,i)=>tx.objectStore('exportFiles').put({id:`${record.id}:${i}`,data:blobOf(f.bytes,f.mime)}));
      };
      tx.oncomplete=()=>resolve();tx.onabort=tx.onerror=()=>reject(new Error(t("未能保存生成文件，请检查本机存储空间。")));
    });
    void navigator.storage?.persist?.().catch(()=>{});
    return record;
  } catch(error) {
    // A failed write may leave a partial file, including the very first write.
    if(record.storage==='native') await removeNativeFiles(record).catch(console.error);
    const concurrent=await findSavedExport(book.id,identity.key);if(concurrent)return concurrent;
    throw error;
  }
}
export async function readSavedExport(record: SavedExport): Promise<ExportFile[]> {
  const current=await getSavedExport(record.id); if(!current||current.bookId!==record.bookId)throw new Error(t("这份生成文件已被删除，请重新生成。"));
  const files: ExportFile[]=[];
  for(let i=0;i<current.files.length;i++) {
    let bytes: Uint8Array;
    if(current.storage==='native') {
      const data=(await Filesystem.readFile({path:path(current.id,i,current.files[i].name),directory:Directory.Data})).data;
      if(typeof data==='string'){const raw=atob(data);bytes=Uint8Array.from(raw,c=>c.charCodeAt(0));}else bytes=new Uint8Array(await data.arrayBuffer());
    }else{
      const value=await dbRequest<{data:Blob}|undefined>('exportFiles','readonly',s=>s.get(`${current.id}:${i}`));
      if(!value)throw new Error(t("已保存文件缺失，请删除这一版本后重新生成。"));bytes=new Uint8Array(await value.data.arrayBuffer());
    }
    if(bytes.length!==current.files[i].size)throw new Error(t("已保存文件不完整，请删除这一版本后重新生成。"));
    files.push({...current.files[i],bytes});
  }
  return files;
}
export async function savedNativeUris(record: SavedExport): Promise<string[]> {
  if(record.storage!=='native')throw new Error(t("此版本不在安卓文件存储中。"));
  const uris:string[]=[];
  for(let i=0;i<record.files.length;i++) {
    const filePath=path(record.id,i,record.files[i].name);
    const stat=await Filesystem.stat({path:filePath,directory:Directory.Data});
    if(stat.size!==record.files[i].size)throw new Error(t("保存文件不完整，请重新生成。"));
    uris.push((await Filesystem.getUri({path:filePath,directory:Directory.Data})).uri);
  }
  return uris;
}
export async function deleteSavedExport(id: string): Promise<void> {
  const record=await getSavedExport(id);if(!record)return;
  if(record.storage==='native')await removeNativeFiles(record);
  const db=await database;
  await new Promise<void>((resolve,reject)=>{
    const tx=db.transaction(['exports','exportFiles'],'readwrite');tx.objectStore('exports').delete(id);
    record.files.forEach((_,i)=>tx.objectStore('exportFiles').delete(`${id}:${i}`));
    tx.oncomplete=()=>resolve();tx.onabort=tx.onerror=()=>reject(new Error(t("删除生成文件失败，请重试。")));
  });
}
export async function clearBookExports(bookId: string) { for(const record of await listSavedExports([bookId]))await deleteSavedExport(record.id); }
