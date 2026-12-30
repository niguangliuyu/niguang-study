import { t } from './i18n';
export const database = new Promise<IDBDatabase>((resolve, reject) => {
  const request = indexedDB.open('codex-restorer', 3);
  request.onupgradeneeded = () => {
    const db = request.result;
    if (!db.objectStoreNames.contains('books')) db.createObjectStore('books', { keyPath:'id' });
    if (!db.objectStoreNames.contains('exports')) {
      const store = db.createObjectStore('exports', { keyPath:'id' });
      store.createIndex('bookId','bookId'); store.createIndex('matchKey','matchKey',{ unique:true });
    }
    if (!db.objectStoreNames.contains('exportFiles')) db.createObjectStore('exportFiles', { keyPath:'id' });
    if (!db.objectStoreNames.contains('folders')) {
      const store=db.createObjectStore('folders',{keyPath:'id'});
      store.createIndex('owner','owner');
    }
  };
  request.onsuccess = () => { request.result.onversionchange = () => request.result.close(); resolve(request.result); };
  request.onerror = () => reject(new Error(t("无法打开本地存储，请检查设备存储权限。")));
  request.onblocked = () => reject(new Error(t("本地资料库正在被其他窗口使用，请关闭其他窗口后重试。")));
});

export async function dbRequest<T>(store: string, mode: IDBTransactionMode, action: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const db = await database;
  return new Promise((resolve,reject) => {
    const tx = db.transaction(store,mode), request = action(tx.objectStore(store));
    tx.oncomplete = () => resolve(request.result);
    tx.onerror = () => reject(new Error(t("本地保存失败，可能是设备存储空间不足。")));
    tx.onabort = () => reject(new Error(t("本地操作已中止，请重试。")));
  });
}
