import { t, locale } from './i18n';
import { listSavedExports, readSavedExport, deleteSavedExport, clearBookExports, exportKindLabel, type ExportFile, type SavedExport } from './export-cache';
import { showPdf } from './pdf-preview';
import { blobOf } from './package';
import type { SavedBook } from './storage';

interface UI {
  modal(title:string,html:string,wide?:boolean):HTMLDialogElement; close():void; notify(message:string):void; fail(e:unknown):void;
  book(id:string):SavedBook|undefined; original(id:string):void; changed():Promise<void>;
  share(files:ExportFile[],record?:SavedExport):Promise<void>; url(blob:Blob):string; icons():void; size(n:number):string;
}
const esc=(value:string)=>value.replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]!));
const date=(v:string)=>new Date(v).toLocaleString(locale,{month:'numeric',day:'numeric',hour:'2-digit',minute:'2-digit'});

export function savedExportsUI(ui:UI) {
  async function open(bookId:string,kind:string,selectedId?:string):Promise<void> {
    try {
      const book=ui.book(bookId);if(!book)throw new Error(t("当前账号无法查看这份资料。"));
      const all=await listSavedExports([bookId]);if(!ui.book(bookId))return;
      const versions=all.filter(e=>e.kind===kind),record=versions.find(e=>e.id===selectedId)||versions[0];
      if(!record)throw new Error(t("还没有这种格式的保存文件，请先从原文生成。"));
      const d=ui.modal(book.title,`<nav class="saved-switch" aria-label="${t("阅读格式")}"><button class="format-chip" data-original>${t("原文")}</button>${[...new Set(all.map(e=>e.kind))].map(k=>`<button class="format-chip" data-view-format="${esc(k)}" aria-pressed="${kind===k}">${esc(exportKindLabel(k))}</button>`).join('')}</nav><div class="saved-version"><select aria-label="${t("已保存版本")}">${versions.map(e=>`<option value="${e.id}" ${e.id===record.id?'selected':''}>${esc(exportKindLabel(e.kind))} · ${date(e.created)} · ${ui.size(e.size)}</option>`).join('')}</select><button class="secondary" data-share-saved>${t("分享此文件")}</button><button class="text-btn" data-delete-saved>${t("删除此版本")}</button></div><p class="saved-info">${esc(record.layout)}<br>${t("已保存的固定排版")}${record.sourceTitle!==book.title?t(" · 生成时标题：{0}", esc(record.sourceTitle)):''}</p><div class="saved-body"><p class="muted">${t("正在读取本机文件…")}</p></div>`,true);
      d.dataset.savedBook=bookId;
      d.querySelector('[data-original]')!.addEventListener('click',()=>ui.original(bookId));
      d.querySelectorAll<HTMLElement>('[data-view-format]').forEach(b=>b.onclick=()=>void open(bookId,b.dataset.viewFormat!));
      d.querySelector<HTMLSelectElement>('select')!.onchange=e=>void open(bookId,kind,(e.target as HTMLSelectElement).value);
      d.querySelector('[data-share-saved]')!.addEventListener('click',async()=>{
        try{if(!ui.book(bookId))return;const files=record.storage==='native'?[]:await readSavedExport(record);if(d.isConnected&&ui.book(bookId))await ui.share(files,record);}catch(e){ui.fail(e);}
      });
      d.querySelector('[data-delete-saved]')!.addEventListener('click',async()=>{
        try{await deleteSavedExport(record.id);await ui.changed();ui.close();ui.notify(t("已删除生成文件，原文保留。"));}catch(e){ui.fail(e);}
      });
      const files=await readSavedExport(record);if(!d.isConnected||!ui.book(bookId))return;
      const body=d.querySelector<HTMLElement>('.saved-body')!;
      if(files.length===1&&files[0].mime==='application/pdf')await showPdf(files[0].bytes,body,d,()=>d.isConnected&&!!ui.book(bookId),ui.fail);
      else if(files.every(f=>f.mime.startsWith('image/'))) {
        body.innerHTML=`<label class="saved-image-tools">${t("图片缩放")}<input type="range" min="50" max="250" step="10" value="100" aria-label="${t("已保存长图缩放")}"><output>100%</output></label><div class="saved-image-scroll"></div>`;
        const area=body.querySelector('.saved-image-scroll')!;
        files.forEach((file,i)=>{if(files.length>1){const label=document.createElement('p');label.className='saved-part';label.textContent=t("第 {0} / {1} 张", i+1, files.length);area.append(label);}const image=document.createElement('img');image.src=ui.url(blobOf(file.bytes,file.mime));image.alt=file.name;image.className='saved-long-image';image.loading='lazy';image.decoding='async';area.append(image);});
        body.querySelector<HTMLInputElement>('input')!.oninput=e=>{const v=(e.target as HTMLInputElement).value;body.querySelector('output')!.textContent=`${v}%`;body.querySelectorAll<HTMLImageElement>('img').forEach(img=>img.style.width=`${v}%`);};
      }else body.innerHTML=`<p class="muted">${t("这类文件已保存，请点击“分享此文件”交给其他应用打开。")}</p>`;
    }catch(e){ui.fail(e);}
  }
  async function manager(container:HTMLElement,book:SavedBook):Promise<void> {
    try{
      const records=await listSavedExports([book.id]);if(!container.isConnected)return;
      container.innerHTML=`<h3>${t("已保存的分享文件")}</h3><p class="muted">${records.length?t("{0} 个版本 · {1}。删除只释放生成文件，保留原文。", records.length, ui.size(records.reduce((n,e)=>n+e.size,0))):t("还没有保存的长图或 PDF。分享时开启保存开关即可自动收纳。")}</p><div class="saved-manager-list">${records.map(e=>`<div class="saved-manager-row"><div><strong>${esc(exportKindLabel(e.kind))} · ${ui.size(e.size)}</strong><small>${t("{0} · {1} 个文件", date(e.created), e.files.length)}<br>${esc(e.layout)}</small></div><button type="button" class="icon-btn" data-view-export="${e.id}" aria-label="${t("查看")}${esc(exportKindLabel(e.kind))}"><i data-lucide="arrow-up-right"></i></button><button type="button" class="icon-btn" data-delete-export="${e.id}" aria-label="${t("删除")}${esc(exportKindLabel(e.kind))}"><i data-lucide="trash-2"></i></button></div>`).join('')}</div>${records.length?`<button type="button" class="secondary full" data-clear-exports>${t("清空本资料生成文件")}</button><div data-confirm-clear hidden><p class="muted">${t("确认删除这份资料的所有长图和 PDF？原文会保留。")}</p><button type="button" class="danger" data-do-clear>${t("确认清空生成文件")}</button></div>`:''}`;
      container.querySelectorAll<HTMLElement>('[data-view-export]').forEach(b=>b.onclick=()=>{const r=records.find(e=>e.id===b.dataset.viewExport)!;void open(book.id,r.kind,r.id);});
      container.querySelectorAll<HTMLButtonElement>('[data-delete-export]').forEach(b=>b.onclick=async()=>{
        b.disabled=true;try{await deleteSavedExport(b.dataset.deleteExport!);await ui.changed();await manager(container,book);ui.notify(t("已删除生成文件。"));}catch(e){b.disabled=false;ui.fail(e);}
      });
      container.querySelector('[data-clear-exports]')?.addEventListener('click',()=>container.querySelector<HTMLElement>('[data-confirm-clear]')!.hidden=false);
      container.querySelector('[data-do-clear]')?.addEventListener('click',async()=>{
        try{await clearBookExports(book.id);await ui.changed();await manager(container,book);ui.notify(t("已清空生成文件，原文保留。"));}catch(e){ui.fail(e);}
      });
      ui.icons();
    }catch(e){ui.fail(e);}
  }
  return {open,manager};
}
