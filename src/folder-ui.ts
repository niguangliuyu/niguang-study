import { t, locale } from './i18n';
import {createFolder,renameFolder,moveFolder,moveBook,expandAncestors,deleteFolderKeepContents,deleteFolderWithContents,subtreeIds,folderPath,type SavedFolder} from './folders';
import type {SavedBook} from './storage';

interface UI {
  owner():string; folders():SavedFolder[]; books():SavedBook[];
  modal(title:string,body:string):HTMLDialogElement; close():void; notify(message:string):void; fail(e:unknown):void;
  changed():Promise<void>; refresh():Promise<void>; icons():void;
}
const esc=(v:string)=>v.replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]!));
export function folderUI(ui:UI) {
  function destinations(current:string|null,exclude=new Set<string>()) {
    const folders=ui.folders().filter(f=>!exclude.has(f.id)).sort((a,b)=>folderPath(ui.folders(),a.id).localeCompare(folderPath(ui.folders(),b.id),locale,{numeric:true}));
    return `<option value="">${t("资料库（最外层）")}</option>${folders.map(f=>`<option value="${f.id}" ${current===f.id?'selected':''}>${esc(folderPath(ui.folders(),f.id))}</option>`).join('')}`;
  }
  function actions(dialog:HTMLDialogElement) {
    const owner=ui.owner();dialog.dataset.folderOwner=owner;let busy=false;
    return async (action:()=>Promise<unknown>,message:string)=>{
      if(busy)return;
      if(ui.owner()!==owner){ui.close();return;}
      busy=true;dialog.querySelectorAll<HTMLButtonElement>('button:not([data-close])').forEach(b=>b.disabled=true);
      try{await action();await ui.changed();ui.notify(message);}
      catch(e){ui.fail(e);await ui.refresh().catch(ui.fail);}
      finally{busy=false;dialog.querySelectorAll<HTMLButtonElement>('button:not([data-close])').forEach(b=>b.disabled=false);}
    };
  }
  function create(parentId:string|null=null) {
    const owner=ui.owner();
    const d=ui.modal(t("新建文件夹"),`<form class="editor"><label>${t("文件夹名称")}<input name="folderName" required maxlength="80" placeholder="${t("例如：论文学习")}"></label><label>${t("放在")}<select name="parentFolder" aria-label="${t("放在")}">${destinations(parentId)}</select></label><button class="primary" type="submit">${t("创建文件夹")}</button></form>`);
    const run=actions(d);
    d.querySelector('form')!.onsubmit=e=>{
      e.preventDefault();const form=new FormData(e.target as HTMLFormElement),parent=String(form.get('parentFolder'))||null;
      void run(async()=>{await createFolder(owner,String(form.get('folderName')),parent);await expandAncestors(owner,parent);},t("已创建文件夹。"));
    };
    d.querySelector<HTMLInputElement>('[name=folderName]')!.focus();
  }
  function moveDocument(id:string) {
    const book=ui.books().find(b=>b.id===id);if(!book)return;
    const owner=ui.owner(),current=ui.folders().some(f=>f.id===book.folderId)?book.folderId||null:null;
    const d=ui.modal(t("移动资料"),`<form class="editor"><p class="move-item-title">${esc(book.title)}</p><p class="muted">${t("资料、附件与已保存的 PDF／长图会一起移动。")}</p><label>${t("目标文件夹")}<select name="destination" aria-label="${t("目标文件夹")}">${destinations(current)}</select></label><button class="primary" type="submit">${t("移动到这里")}</button></form>`);
    const run=actions(d);
    d.querySelector('form')!.onsubmit=e=>{e.preventDefault();const parent=String(new FormData(e.target as HTMLFormElement).get('destination'))||null;void run(async()=>{await moveBook(owner,id,parent);await expandAncestors(owner,parent);},t("资料与生成文件已一起移动。"));};
  }
  function moveDirectory(id:string) {
    const folder=ui.folders().find(f=>f.id===id);if(!folder)return;
    const owner=ui.owner();
    const d=ui.modal(t("移动文件夹"),`<form class="editor"><p class="move-item-title">${esc(folder.name)}</p><p class="muted">${t("子文件夹和其中资料会保持结构，一起移动。")}</p><label>${t("目标文件夹")}<select name="destination" aria-label="${t("目标文件夹")}">${destinations(folder.parentId,subtreeIds(ui.folders(),id))}</select></label><button class="primary" type="submit">${t("移动到这里")}</button></form>`);
    const run=actions(d);
    d.querySelector('form')!.onsubmit=e=>{e.preventDefault();const parent=String(new FormData(e.target as HTMLFormElement).get('destination'))||null;void run(async()=>{await moveFolder(owner,id,parent);await expandAncestors(owner,parent);},t("文件夹及其内容已移动。"));};
  }
  function manage(id:string) {
    const folder=ui.folders().find(f=>f.id===id);if(!folder)return;
    const owner=ui.owner(),ids=subtreeIds(ui.folders(),id),count=ui.books().filter(b=>b.folderId&&ids.has(b.folderId)).length;
    const d=ui.modal(t("管理文件夹"),`<form class="editor"><p class="hint">${esc(folderPath(ui.folders(),folder.parentId))}</p><label>${t("文件夹名称")}<input name="folderName" required maxlength="80" value="${esc(folder.name)}"></label><button class="primary" type="submit">${t("保存名称")}</button><button class="secondary" type="button" data-new-child><i data-lucide="folder-plus"></i>${t("新建子文件夹")}</button><button class="secondary" type="button" data-move-folder><i data-lucide="folder-input"></i>${t("移动文件夹")}</button><button class="danger" type="button" data-delete-folder><i data-lucide="trash-2"></i>${t("删除文件夹")}</button><section class="folder-delete-options" data-folder-delete-options hidden><h3>${t("如何处理文件夹里的内容？")}</h3><p>${t("包含 {0} 份资料、{1} 个子文件夹。", count, ids.size-1)}</p><button class="secondary full" type="button" data-delete-keep>${t("保留内容，移到上一级")}</button><p class="hint">${t("只删除此文件夹，子文件夹结构、原文和生成文件均保留。同名文件夹会自动加序号。")}</p><button class="danger full" type="button" data-delete-everything>${t("删除文件夹及全部内容")}</button><div data-folder-delete-confirm hidden><p>${t("确认删除“{0}”及其中全部资料、附件、PDF 和长图？此操作无法在本机撤销。", esc(folder.name))}</p><button class="danger full" type="button" data-confirm-folder-delete>${t("确认删除全部内容")}</button></div></section></form>`);
    const run=actions(d);
    d.querySelector('form')!.onsubmit=e=>{e.preventDefault();void run(()=>renameFolder(owner,id,String(new FormData(e.target as HTMLFormElement).get('folderName'))),t("文件夹已重命名。"));};
    d.querySelector('[data-new-child]')!.addEventListener('click',()=>create(id));
    d.querySelector('[data-move-folder]')!.addEventListener('click',()=>moveDirectory(id));
    d.querySelector('[data-delete-folder]')!.addEventListener('click',()=>{d.querySelector<HTMLElement>('[data-folder-delete-options]')!.hidden=false;});
    d.querySelector('[data-delete-everything]')!.addEventListener('click',()=>{d.querySelector<HTMLElement>('[data-folder-delete-confirm]')!.hidden=false;});
    d.querySelector('[data-delete-keep]')!.addEventListener('click',()=>void run(async()=>{const parent=await deleteFolderKeepContents(owner,id);await expandAncestors(owner,parent);},t("文件夹已删除，内容已保留到上一级。")));
    d.querySelector('[data-confirm-folder-delete]')!.addEventListener('click',()=>void run(()=>deleteFolderWithContents(owner,id),t("文件夹及其中内容已删除。")));
    ui.icons();
  }
  return {create,manage,moveDocument};
}
