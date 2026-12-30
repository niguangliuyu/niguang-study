import { t } from './i18n';
import {database,dbRequest} from './database';
import {deleteBook,type SavedBook} from './storage';

import {subtreeIds,folderPath,type SavedFolder} from './folder-model';
export {subtreeIds,folderPath,type SavedFolder} from './folder-model';
export const listFolders=(owner:string)=>dbRequest<SavedFolder[]>('folders','readonly',s=>s.index('owner').getAll(owner));
const visibleBook=(book:SavedBook,owner:string)=>!book.cloudOwner||book.cloudOwner===owner;
const normalize=(name:string)=>name.trim().normalize('NFC');
const comparable=(name:string)=>normalize(name).toLocaleLowerCase();
function validName(name:string) { const result=normalize(name);if(!result||result.length>80)throw new Error(t("文件夹名称请输入 1–80 个字符。"));return result; }
interface State { folders:SavedFolder[]; books:SavedBook[]; tx:IDBTransaction }
async function mutate<T>(owner:string,change:(s:State)=>T,bookSelector?:string):Promise<T> {
  const db=await database;
  return new Promise((resolve,reject)=>{
    const tx=db.transaction(bookSelector?['folders','books']:['folders'],'readwrite');
    const folders=tx.objectStore('folders').index('owner').getAll(owner);
    const books=bookSelector?(bookSelector==='*'?tx.objectStore('books').getAll():tx.objectStore('books').get(bookSelector)):undefined;
    let complete=0,result:T,error:unknown;
    const apply=()=>{
      if(++complete!==(books?2:1))return;
      try{result=change({folders:folders.result,books:books?(bookSelector==='*'?books.result:books.result?[books.result]:[]):[],tx});}
      catch(e){error=e;tx.abort();}
    };
    folders.onsuccess=apply;if(books)books.onsuccess=apply;
    tx.oncomplete=()=>resolve(result);tx.onerror=tx.onabort=()=>reject(error||new Error(t("文件夹操作失败，请重试。")));
  });
}
function requireFolder(folders:SavedFolder[],id:string):SavedFolder { const f=folders.find(f=>f.id===id);if(!f)throw new Error(t("找不到这个文件夹，或它不属于当前账号。"));return f; }
function requireParent(folders:SavedFolder[],id:string|null) { if(id)requireFolder(folders,id); }
function uniqueSibling(folders:SavedFolder[],name:string,parentId:string|null,except?:string) {
  if(folders.some(f=>f.id!==except&&f.parentId===parentId&&comparable(f.name)===comparable(name)))throw new Error(t("目标位置已有同名文件夹，请换一个名称。"));
}
const updated=(folder:SavedFolder,change:Partial<SavedFolder>)=>({...folder,...change,updated:new Date().toISOString()});
export async function createFolder(owner:string,name:string,parentId:string|null=null):Promise<SavedFolder> {
  name=validName(name);
  return mutate(owner,({folders,tx})=>{
    requireParent(folders,parentId);uniqueSibling(folders,name,parentId);
    const now=new Date().toISOString(),folder:SavedFolder={id:crypto.randomUUID(),name,parentId,owner,expanded:true,created:now,updated:now};
    tx.objectStore('folders').add(folder);return folder;
  });
}
export async function renameFolder(owner:string,id:string,name:string) {
  name=validName(name);
  return mutate(owner,({folders,tx})=>{const folder=requireFolder(folders,id);uniqueSibling(folders,name,folder.parentId,id);tx.objectStore('folders').put(updated(folder,{name}));});
}
export async function moveFolder(owner:string,id:string,parentId:string|null) {
  return mutate(owner,({folders,tx})=>{
    const folder=requireFolder(folders,id);requireParent(folders,parentId);
    if(parentId&&subtreeIds(folders,id).has(parentId))throw new Error(t("不能把文件夹移入自身或它的子文件夹。"));
    uniqueSibling(folders,folder.name,parentId,id);tx.objectStore('folders').put(updated(folder,{parentId}));
  });
}
export async function moveBook(owner:string,id:string,parentId:string|null) {
  return mutate(owner,({folders,books,tx})=>{
    requireParent(folders,parentId);const book=books[0];if(!book||!visibleBook(book,owner))throw new Error(t("当前账号无法移动这份资料。"));
    // Keep the package id and generated-file associations unchanged.
    tx.objectStore('books').put({...book,folderId:parentId});
  },id);
}
export async function setFolderExpanded(owner:string,id:string,expanded:boolean) {
  return mutate(owner,({folders,tx})=>{const folder=requireFolder(folders,id);tx.objectStore('folders').put(updated(folder,{expanded}));});
}
export async function expandAncestors(owner:string,id:string|null) {
  return mutate(owner,({folders,tx})=>{
    const map=new Map(folders.map(f=>[f.id,f])),seen=new Set<string>();
    while(id&&map.has(id)&&!seen.has(id)){seen.add(id);const f=map.get(id)!;tx.objectStore('folders').put(updated(f,{expanded:true}));id=f.parentId;}
  });
}
export async function deleteFolderKeepContents(owner:string,id:string) {
  return mutate(owner,({folders,books,tx})=>{
    const folder=requireFolder(folders,id),parentId=folders.some(f=>f.id===folder.parentId)?folder.parentId:null;
    const used=new Set(folders.filter(f=>f.parentId===parentId&&f.id!==id).map(f=>comparable(f.name)));
    for(const child of folders.filter(f=>f.parentId===id)) {
      let name=child.name,n=2;
      while(used.has(comparable(name))){const suffix=` (${n++})`;name=child.name.slice(0,80-suffix.length)+suffix;}
      used.add(comparable(name));tx.objectStore('folders').put(updated(child,{parentId,name}));
    }
    for(const book of books)if(visibleBook(book,owner)&&book.folderId===id)tx.objectStore('books').put({...book,folderId:parentId});
    tx.objectStore('folders').delete(id);
    return parentId;
  },'*');
}
export async function folderDeletionPlan(owner:string,id:string) {
  const folders=await listFolders(owner);requireFolder(folders,id);const folderIds=subtreeIds(folders,id);
  const books=await dbRequest<SavedBook[]>('books','readonly',s=>s.getAll());
  return {folderIds:[...folderIds],bookIds:books.filter(b=>visibleBook(b,owner)&&b.folderId&&folderIds.has(b.folderId)).map(b=>b.id)};
}
export async function deleteFolderWithContents(owner:string,id:string) {
  const plan=await folderDeletionPlan(owner,id);
  // Physical generated files must be deleted before removing their source rows.
  // On an I/O failure, keep the remaining folder tree available for retry.
  for(const bookId of plan.bookIds)await deleteBook(bookId);
  await mutate(owner,({folders,books,tx})=>{
    requireFolder(folders,id);const current=subtreeIds(folders,id),planned=new Set(plan.folderIds);
    if([...current].some(f=>!planned.has(f))||books.some(b=>visibleBook(b,owner)&&b.folderId&&current.has(b.folderId)))throw new Error(t("文件夹内容发生了变化，请检查后重试删除。"));
    for(const folderId of current)tx.objectStore('folders').delete(folderId);
  },'*');
  return plan;
}
