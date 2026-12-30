import { t } from './i18n';
import { readPackage } from './package';
import { database, dbRequest } from './database';
import { clearBookExports } from './export-cache';
export interface SavedBook { id: string; title: string; created: string; imported: string; tags: string[]; favorite: boolean; size: number; bytes: Uint8Array; cloudOwner?: string; folderId?: string | null }
const transaction = <T>(mode: IDBTransactionMode, act: (s: IDBObjectStore) => IDBRequest<T>) => dbRequest('books',mode,act);
export const listBooks = () => transaction<SavedBook[]>('readonly', s => s.getAll());
export const saveBook = (book: SavedBook) => transaction('readwrite', s => s.put(book));
export async function deleteBook(id: string) { await clearBookExports(id); return transaction('readwrite',s=>s.delete(id)); }
async function packageId(bytes: Uint8Array, owner = '') {
  const prefix = new TextEncoder().encode(owner);
  const source = new Uint8Array(prefix.length + bytes.length); source.set(prefix); source.set(bytes, prefix.length);
  const hash = await crypto.subtle.digest('SHA-256', source.buffer);
  return Array.from(new Uint8Array(hash), b => b.toString(16).padStart(2, '0')).join('');
}
export async function replaceBook(old: SavedBook, bytes: Uint8Array, title: string, tags: string[]) {
  const id = await packageId(bytes, old.cloudOwner);
  const db=await database;
  await new Promise<void>((resolve,reject)=>{
    const tx=db.transaction(['books','exports'],'readwrite'),s=tx.objectStore('books');
    if(old.id!==id){
      s.delete(old.id);
      const cursor=tx.objectStore('exports').index('bookId').openCursor(IDBKeyRange.only(old.id));
      cursor.onsuccess=()=>{const c=cursor.result;if(c){c.update({...c.value,bookId:id});c.continue();}};
    }
    s.put({...old,id,title,tags,bytes,size:bytes.length});
    tx.oncomplete=()=>resolve();tx.onabort=tx.onerror=()=>reject(new Error(t("修改资料失败，请重试。")));
  });
}
export async function importBook(bytes: Uint8Array, cloudOwner?: string): Promise<SavedBook> {
  const { manifest } = readPackage(bytes);
  const id = await packageId(bytes, cloudOwner);
  const old = (await listBooks()).find(b => b.id === id);
  if (old) return old;
  const book: SavedBook = { id, title: manifest.title, created: manifest.created, imported: new Date().toISOString(), tags: manifest.tags, favorite: false, size: bytes.length, bytes, cloudOwner };
  await saveBook(book);
  return book;
}
