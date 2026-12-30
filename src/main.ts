import { t, locale, language, setLanguage } from './i18n';
import './style.css';
import './reading.css';
import './library.css';
import './folders.css';
import 'katex/dist/katex.min.css';
import { createIcons, BookOpen, Plus, Search, Star, ArrowLeft, ArrowUpRight, Download, X, FileText, Image, FolderOpen, WifiOff, MoreHorizontal, HelpCircle, Trash2, Sun, Moon, ChevronLeft, ChevronRight, Check, PackageOpen, Paperclip, Settings2, FolderPlus, FolderInput } from 'lucide';
import { Capacitor } from '@capacitor/core';
import { Filesystem, Directory } from '@capacitor/filesystem';
import { Share } from '@capacitor/share';
import { Browser } from '@capacitor/browser';
import { App } from '@capacitor/app';
import { readPackage, makePackage, renamePackage, inspectWord, blobOf, isImage, mime, supported, MAX_ARCHIVE, type Book } from './package';
import { listBooks, importBook, saveBook, deleteBook, replaceBook, type SavedBook } from './storage';
import { renderMarkdown, cleanHtml, hydrateContent } from './render';
import { cloudDialog, cloudOwner, initCloud, syncNow } from './cloud';
import { preferences, isNight, savePreferences, switchNight } from './preferences';
import { orientationIcon, rotateReading, landscape, updateNativeChrome } from './orientation';
import { prepareReply, imageTileHeight, paint, type PreparedReply, type ExportProgress } from './share-image';
import { makeReplyPdf } from './share-pdf';
import { showPdf } from './pdf-preview';
import { savedExportsUI } from './saved-exports-ui';
import { listFolders,setFolderExpanded,folderPath,type SavedFolder } from './folders';
import { makeFolderTree } from './folder-tree';
import { folderUI } from './folder-ui';
import { listSavedExports, exportKindLabel, savedNativeUris, findSavedExport, readSavedExport, saveGeneratedExport, deleteSavedExport, exportIdentity, keepGeneratedFiles, setKeepGeneratedFiles, type SavedExport, type ExportFile } from './export-cache';

document.documentElement.lang = locale;
document.title = locale === 'zh-CN' ? 'niguang 的随身书房' : 'niguang Study';
const app = document.querySelector<HTMLDivElement>('#app')!;
const iconSet = { BookOpen, Plus, Search, Star, ArrowLeft, ArrowUpRight, Download, X, FileText, Image, FolderOpen, WifiOff, MoreHorizontal, HelpCircle, Trash2, Sun, Moon, ChevronLeft, ChevronRight, Check, PackageOpen, Paperclip, Settings2, FolderPlus, FolderInput };
const icon = (name: string, cls = '') => `<i data-lucide="${name}" class="${cls}"></i>`;
const shareIcon = () => '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round" aria-hidden="true"><path d="M4 17l8-8-4-4h12v12l-4-4-8 8z"/></svg>';
const esc = (s: string) => s.replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]!));
const fmt = (n: number) => n < 1024 * 1024 ? `${Math.max(1, Math.round(n / 1024))} KB` : `${(n / 1024 / 1024).toFixed(1)} MB`;
const date = (s: string) => new Date(s).toLocaleDateString(locale, { month: 'long', day: 'numeric' });
let books: SavedBook[] = [], current: SavedBook | null = null, book: Book | null = null;
let filter = 'all', query = '', tag = '', urls: string[] = [], previewUrls: string[] = [];
let busy = false, attachmentGeneration = 0;
let savedExports: SavedExport[] = [];
let folders:SavedFolder[]=[];
const nightButton = () => `<button class="icon-btn" data-night aria-label="${isNight() ? t("关闭黑夜模式") : t("开启黑夜模式")}" aria-pressed="${isNight()}">${icon(isNight() ? 'sun' : 'moon')}</button>`;
const icons = () => createIcons({ icons: iconSet, attrs: { 'stroke-width': 1.7 } });
function toast(message: string) {
  document.querySelector('.toast')?.remove();
  const el = document.createElement('div'); el.className = 'toast'; el.role = 'status'; el.textContent = message;
  (document.querySelector('dialog[open]') || document.body).append(el); setTimeout(() => el.remove(), 4200);
}
function fail(e: unknown) { console.error(e); toast(e instanceof Error ? e.message : t("操作失败，请重试。")); }
function revoke() { urls.forEach(URL.revokeObjectURL); urls = []; }
function closeModal() { attachmentGeneration++; previewUrls.forEach(URL.revokeObjectURL); previewUrls = []; document.querySelector('dialog')?.remove(); }
function modal(title: string, content: string, wide = false) {
  closeModal(); const d = document.createElement('dialog'); d.className = wide ? 'wide' : '';
  d.innerHTML = `<header class="modal-head"><h2>${esc(title)}</h2><button class="icon-btn" data-close aria-label="${t("关闭")}">${icon('x')}</button></header>${content}`;
  document.body.append(d); d.querySelector('[data-close]')!.addEventListener('click', closeModal);
  d.addEventListener('cancel', e => { e.preventDefault(); closeModal(); });
  d.addEventListener('click', e => { if (e.target === d) { const r = d.getBoundingClientRect(); const m = e as MouseEvent; if (m.clientX < r.left || m.clientX > r.right || m.clientY < r.top || m.clientY > r.bottom) closeModal(); } });
  icons(); d.showModal(); return d;
}
function layout(content: string) {
  app.innerHTML = `<aside class="sidebar"><a class="brand" href="#" aria-label="${t("回到资料库")}"><span class="brand-mark">${icon('book-open')}</span><span>niguang<span class="brand-sub">${t("的随身书房")}</span></span></a><div class="side-label">${t("我的空间")}</div><button data-nav="all" class="nav-item ${filter === 'all' ? 'active' : ''}">${icon('folder-open')}${t("全部资料")}<span>${books.length}</span></button><button data-nav="favorite" class="nav-item ${filter === 'favorite' ? 'active' : ''}">${icon('star')}${t("我的收藏")}<span>${books.filter(b => b.favorite).length}</span></button><div class="side-bottom"><div class="local-note">${icon('wifi-off')}<span>${t("保存在这台设备")}<br><small>${t("导入后，随时离线阅读")}</small></span></div><button class="nav-item" data-action="help">${icon('help-circle')}${t("使用指南")}</button></div></aside><main>${content}</main><input id="import-input" type="file" accept=".codexview,.zip" multiple hidden>`;
  if (Capacitor.isNativePlatform()) app.querySelector<HTMLInputElement>('#import-input')!.removeAttribute('accept');
  app.querySelector('.brand')!.addEventListener('click', e => { e.preventDefault(); goHome(); });
  app.querySelectorAll<HTMLElement>('[data-nav]').forEach(el => el.onclick = () => { filter = el.dataset.nav!; tag = ''; query = ''; goHome(); });
  app.querySelector('[data-action="help"]')!.addEventListener('click', help);
  app.querySelector<HTMLInputElement>('#import-input')!.onchange = async e => { const input = e.target as HTMLInputElement; if (input.files) await importFiles([...input.files]); input.value = ''; };
  const cloud = document.createElement('button'); cloud.className = 'icon-btn'; cloud.dataset.cloudOpen = ''; cloud.ariaLabel = t("账号与同步"); cloud.innerHTML = icon('download'); cloud.onclick = cloudDialog;
  cloud.className = 'nav-item'; cloud.innerHTML = t("{0}账号与同步", icon('download'));
  app.querySelector('.side-bottom')?.prepend(cloud);
  const mobile = app.querySelector('.mobile-nav');
  if (mobile) { const btn = document.createElement('button'); btn.innerHTML = t("{0}同步", icon('download')); btn.setAttribute('aria-label', t("账号与同步")); btn.onclick = cloudDialog; mobile.append(btn); }
}
function library() {
  current = null; book = null; revoke();
  layout(`<header class="topbar"><span class="breadcrumb">${t("我的空间")} <span>/</span> ${filter === 'favorite' ? t("我的收藏") : t("全部资料")}</span><div class="top-actions"><span class="status-dot"></span><span class="connection">${navigator.onLine ? t("本地资料库") : t("离线阅读中")}</span>${nightButton()}<button class="icon-btn" data-font aria-label="${t("阅读设置")}">${icon('settings-2')}</button></div></header><section class="library compact-library"><div class="page-heading compact-heading"><div><h1>${filter === 'favorite' ? t("我的收藏") : t("资料库")}</h1><p class="subtitle" data-library-summary>${librarySummary()}</p></div><div class="library-actions"><button class="secondary" data-new-folder>${icon('folder-plus')}${t("新建文件夹")}</button><button class="primary" data-action="import">${icon('plus')}${t("导入")}</button></div></div><div class="list-tools"><div class="tabs"><button data-filter="all" class="${filter === 'all' ? 'selected' : ''}">${t("全部资料")} <small>${books.length}</small></button><button data-filter="favorite" class="${filter === 'favorite' ? 'selected' : ''}">${t("我的收藏")}</button></div><label class="search">${icon('search')}<input aria-label="${t("搜索资料")}" placeholder="${t("搜索资料、标签或文件夹")}" value="${esc(query)}"></label></div><div class="tagbar"></div><div id="book-list"></div><footer class="library-footer"><span>${t("资料与生成文件保存在本机。")}</span><button class="text-btn" data-action="create">${icon('plus')}${t("制作展示包")}</button></footer></section><nav class="mobile-nav"><button data-home>${icon('folder-open')}${t("资料库")}</button><button data-favs>${icon('star')}${t("收藏")}</button><button data-action="import">${icon('plus')}${t("导入")}</button><button data-action="help">${icon('help-circle')}${t("指南")}</button></nav>`);
  app.querySelectorAll<HTMLElement>('[data-action="import"]').forEach(el => el.onclick = () => app.querySelector<HTMLInputElement>('#import-input')!.click());
  app.querySelectorAll<HTMLElement>('[data-action="help"]').forEach(el => el.onclick = help);
  app.querySelector('[data-action="create"]')!.addEventListener('click', createDialog);
  app.querySelector('[data-new-folder]')!.addEventListener('click',()=>folderActions.create());
  app.querySelector('[data-night]')!.addEventListener('click', toggleTheme);
  app.querySelector('[data-font]')!.addEventListener('click', readingSettings);
  app.querySelector<HTMLInputElement>('.search input')!.oninput = e => { query = (e.target as HTMLInputElement).value; renderList(); };
  app.querySelectorAll<HTMLElement>('[data-filter]').forEach(el => el.onclick = () => { filter = el.dataset.filter!; library(); });
  app.querySelector('[data-home]')!.addEventListener('click', () => { filter = 'all'; library(); });
  app.querySelector('[data-favs]')!.addEventListener('click', () => { filter = 'favorite'; library(); });
  const tags = [...new Set(books.flatMap(b => b.tags))];
  app.querySelector('.tagbar')!.innerHTML = tags.length ? `<button data-tag="" class="chip ${!tag ? 'on' : ''}">${t("全部标签")}</button>${tags.map(t => `<button class="chip ${tag === t ? 'on' : ''}" data-tag="${esc(t)}">${esc(t)}</button>`).join('')}` : '';
  app.querySelectorAll<HTMLElement>('[data-tag]').forEach(el => el.onclick = () => { tag = el.dataset.tag!; library(); });
  renderList(); icons();
}
function librarySummary() { return t("本机共 {0} 份资料{1} · {2} 个已保存版本", books.length, folders.length?t(" · {0} 个文件夹", folders.length):'', savedExports.length); }
function renderList() {
  const tree=makeFolderTree(books,folders,{query,tag,favorite:filter==='favorite'});
  const selected=tree.selected,list=app.querySelector('#book-list')!;
  if(!selected.length&&!tree.shown.size) {
    list.innerHTML=books.length||folders.length?`<div class="empty">${icon('search')}<h2>${t("这里还没有资料")}</h2><p>${t("试试其他关键词、标签，或收藏一份回答。")}</p></div>`:`<div class="empty first-empty"><span class="empty-art">${icon('book-open')}</span><h2>${t("给好回答一个新家")}</h2><p>${t("直接导入资料，或新建文件夹分类整理。")}<br>${t("也可以先打开样例看看阅读效果。")}</p><button class="secondary" data-demo>${icon('book-open')}${t("体验示例资料")}</button><small>${t("含排版、公式、图片与三种附件")}</small></div>`;
    list.querySelector('[data-demo]')?.addEventListener('click',loadDemo);icons();return;
  }
  const grouped=new Map<string,SavedExport[]>();
  for(const entry of savedExports){const values=grouped.get(entry.bookId)||[];values.push(entry);grouped.set(entry.bookId,values);}
  const card=(b:SavedBook)=>{
    const entries=grouped.get(b.id)||[];
    return `<article class="book-card compact-book"><div class="book-main-row"><button class="card-main" data-open="${b.id}"><span class="document-icon">${icon('file-text')}</span><span class="card-copy"><h2>${esc(b.title)}</h2><span class="card-meta"><span>${date(b.created)}</span><span>${fmt(b.size)}</span><span>${t("原文")}</span><span class="card-tags">${b.tags.slice(0,2).map(t=>`<span>${esc(t)}</span>`).join('')}</span></span></span></button><div class="row-actions"><button class="icon-btn ${b.favorite?'is-favorite':''}" data-star="${b.id}" aria-label="${b.favorite?t("取消收藏"):t("收藏")}">${icon('star')}</button><button class="icon-btn" data-menu="${b.id}" aria-label="${t("管理 {0}", esc(b.title))}">${icon('more-horizontal')}</button></div></div>${entries.length?`<div class="book-formats" aria-label="${t("阅读格式")}"><button class="format-chip original" data-original-open="${b.id}">${t("原文")}</button>${[...new Set(['portrait','landscape','pdf',...entries.map(e=>e.kind)])].map(kind=>{const label=({portrait:t("竖图"),landscape:t("横图"),pdf:'PDF'} as Record<string,string>)[kind]||exportKindLabel(kind);const count=entries.filter(e=>e.kind===kind).length;return count?`<button class="format-chip" data-saved-book="${b.id}" data-saved-kind="${kind}">${label}<small>${count}</small></button>`:'';}).join('')}${entries.length?`<span class="format-space">${t("生成文件 {0}", fmt(entries.reduce((n,e)=>n+e.size,0)))}</span>`:''}</div>`:''}</article>`;
  };
  const branch=(parent:string|null,depth:number,visited=new Set<string>()):string=>{
    const subfolders=(tree.children.get(parent)||[]).filter(f=>!visited.has(f.id));
    const directories=subfolders.map(f=>{
      const next=new Set(visited);next.add(f.id);
      const total=tree.totals.get(f.id)||0,matching=tree.matches.get(f.id)||0,childCount=folders.filter(c=>c.parentId===f.id).length;
      const count=tree.active?t("匹配 {0} / 共 {1} 份资料", matching, total):t("{0} 份资料", total);
      const empty=!(tree.children.get(f.id)?.length||tree.grouped.get(f.id)?.length);
      return `<details class="folder-node" data-folder-id="${f.id}" style="--folder-depth:${depth}" ${tree.active||f.expanded?'open':''}><summary class="folder-summary" aria-expanded="${tree.active||f.expanded}">${icon('chevron-right','folder-chevron')}${icon('folder-open','folder-symbol')}<span class="folder-heading"><strong>${esc(f.name)}</strong><small>${count}${childCount?t(" · {0} 个子文件夹", childCount):''}</small>${depth?`<small class="folder-location">${esc(folderPath(folders,f.parentId))}</small>`:''}</span><button class="icon-btn" data-folder-menu="${f.id}" aria-label="${t("管理文件夹 {0}", esc(f.name))}">${icon('more-horizontal')}</button></summary><div class="folder-content">${empty?`<p class="folder-empty">${t("文件夹是空的，可从管理菜单新建子文件夹，或把资料移动到这里。")}</p>`:branch(f.id,depth+1,next)}</div></details>`;
    }).join('');
    return directories+`<div class="book-grid">${(tree.grouped.get(parent)||[]).map(card).join('')}</div>`;
  };
  list.innerHTML=`<div class="section-caption"><span>${t("{0} 份资料", selected.length)}${tree.shown.size?t(" · {0} 个文件夹", tree.shown.size):''}</span><span>${tree.active?t("显示匹配结果"):t("文件夹内按导入时间排序")}</span></div><section class="folder-tree" aria-label="${t("文件夹与资料")}">${branch(null,0)}</section>`;
  list.querySelectorAll<HTMLDetailsElement>('details[data-folder-id]').forEach(details=>{
    const summary=details.querySelector<HTMLElement>(':scope>summary')!;
    summary.addEventListener('click',e=>{
      if((e.target as HTMLElement).closest('[data-folder-menu]'))return;
      e.preventDefault();const expanded=!details.open;details.open=expanded;summary.setAttribute('aria-expanded',String(expanded));
      const f=folders.find(f=>f.id===details.dataset.folderId)!;f.expanded=expanded;
      void setFolderExpanded(cloudOwner()||'',f.id,expanded).catch(fail);
    });
  });
  list.querySelectorAll<HTMLElement>('[data-folder-menu]').forEach(el=>el.onclick=e=>{e.preventDefault();e.stopPropagation();folderActions.manage(el.dataset.folderMenu!);});
  list.querySelectorAll<HTMLElement>('[data-saved-book]').forEach(el=>el.onclick=()=>void savedUI.open(el.dataset.savedBook!,el.dataset.savedKind!));
  list.querySelectorAll<HTMLElement>('[data-original-open]').forEach(el=>el.onclick=()=>openBook(el.dataset.originalOpen!));
  list.querySelectorAll<HTMLElement>('[data-open]').forEach(el=>el.onclick=()=>openBook(el.dataset.open!));
  list.querySelectorAll<HTMLElement>('[data-star]').forEach(el=>el.onclick=()=>favorite(el.dataset.star!));
  list.querySelectorAll<HTMLElement>('[data-menu]').forEach(el=>el.onclick=()=>manage(el.dataset.menu!));icons();
}
async function refreshGenerated() {
  savedExports = await listSavedExports(books.map(b=>b.id));
  if(app.querySelector('#book-list')) renderList();
  const summary=app.querySelector('[data-library-summary]'); if(summary)summary.textContent=librarySummary();
}
async function refresh():Promise<void> {
  const owner=cloudOwner()||'';
  const [all,ownedFolders]=await Promise.all([listBooks(),listFolders(owner)]);
  if(owner!==(cloudOwner()||''))return refresh();
  books=all.filter(b=>!b.cloudOwner||b.cloudOwner===owner);folders=ownedFolders;
  savedExports=await listSavedExports(books.map(b=>b.id));
}
const folderActions=folderUI({ owner:()=>cloudOwner()||'',folders:()=>folders,books:()=>books,modal,close:closeModal,notify:toast,fail,icons,
  changed:async()=>{await refresh();filter='all';query='';tag='';goHome();},
  refresh:async()=>{await refresh();if(app.querySelector('#book-list'))renderList();const summary=app.querySelector('[data-library-summary]');if(summary)summary.textContent=librarySummary();} });
const savedUI = savedExportsUI({ modal, close:closeModal, notify:toast, fail, book:id=>books.find(b=>b.id===id), original:openBook, changed:refreshGenerated,
  share:shareGeneratedFiles, url:blob=>{const url=URL.createObjectURL(blob);previewUrls.push(url);return url;},icons,size:fmt });
async function importFiles(files: File[]) {
  if (busy) return; busy = true; let count = 0;
  try {
    for (const file of files) {
      try { if (file.size > MAX_ARCHIVE) throw new Error(t("{0} 超过 50 MB。", file.name)); await importBook(new Uint8Array(await file.arrayBuffer())); count++; }
      catch (e) { fail(e); }
    }
    await refresh(); goHome(); if (count) toast(t("已导入 {0} 份展示包，重复内容已自动合并。", count));
    void navigator.storage?.persist?.().catch(() => {});
  } finally { busy = false; }
}
async function loadDemo() {
  if (busy) return; busy = true;
  try { const response = await fetch(locale === 'en-US' ? './sample.en.codexview' : './demo.codexview'); if (!response.ok) throw new Error(t("无法读取示例，请检查安装文件。")); const saved = await importBook(new Uint8Array(await response.arrayBuffer())); await refresh(); openBook(saved.id); }
  catch (e) { fail(e); } finally { busy = false; }
}
function goHome() { closeModal(); location.hash = ''; library(); }
function openBook(id: string) {
  try {
    const saved = books.find(b => b.id === id); if (!saved) throw new Error(t("找不到这份资料。"));
    closeModal(); revoke(); current = saved; book = readPackage(saved.bytes); location.hash = `read/${id}`;
    layout(`<header class="topbar reader-bar"><button class="text-btn" data-back aria-label="${t("返回资料库")}">${icon('arrow-left')}<span>${t("资料库")}</span></button><div class="top-actions"><button class="icon-btn" data-orientation aria-label="${landscape() ? t("切换为竖屏") : t("切换为横屏")}">${orientationIcon()}</button>${nightButton()}<button class="icon-btn" data-font aria-label="${t("阅读设置")}">${icon('settings-2')}</button><button class="icon-btn ${saved.favorite ? 'is-favorite' : ''}" data-favorite aria-label="${saved.favorite ? t("取消收藏") : t("收藏")}">${icon('star')}</button><button class="icon-btn" data-import aria-label="${t("导入资料")}">${icon('download')}</button><button class="icon-btn" data-share aria-label="${t("分享回答")}">${shareIcon()}</button></div></header><div class="reader-layout"><article class="reader"><div class="reader-meta"><span class="pill">${icon('check')}${t("离线已就绪")}</span><span>${date(saved.created)}</span></div><h1>${esc(saved.title)}</h1><div class="reader-tags">${saved.tags.map(t => `<span>${esc(t)}</span>`).join('')}<span>${t("来自 Codex · 展示包")}</span></div><div class="prose"></div><section class="attachments"><div class="attachments-title"><h2>${icon('paperclip')}${t("随附文件")}</h2><span>${t("{0} 个", book.manifest.attachments.length)}</span></div><div class="attachment-list">${book.manifest.attachments.map(a => `<button class="attachment" data-asset="${esc(a.path)}"><span class="file-icon">${icon(isImage(a.path) ? 'image' : 'file-text')}</span><span><strong>${esc(a.name)}</strong><small>${a.path.split('.').pop()!.toUpperCase()} · ${fmt(book!.files[a.path].length)}</small></span>${icon('arrow-up-right')}</button>`).join('') || `<p class="muted">${t("这份资料没有附件。")}</p>`}</div></section><p class="reader-end">${t("— 已完整保存至这台设备 —")}</p></article><aside class="toc"><span class="side-label">${t("本页目录")}</span><nav></nav><div class="reading-note">${icon('wifi-off')}${t("正文与包内附件")}<br>${t("无需网络即可阅读")}</div></aside></div>`);
    const prose = app.querySelector<HTMLElement>('.prose')!; renderMarkdown(prose, book, urls);
    app.querySelector('[data-back]')!.addEventListener('click', goHome);
    app.querySelector('[data-favorite]')!.addEventListener('click', () => favorite(saved.id));
    app.querySelector('[data-font]')!.addEventListener('click', readingSettings);
    app.querySelector('[data-share]')!.addEventListener('click', shareDialog);
    app.querySelector('[data-import]')!.addEventListener('click', importDialog);
    app.querySelector('[data-night]')!.addEventListener('click', toggleTheme);
    app.querySelector('[data-orientation]')!.addEventListener('click', () => void rotateReading().catch(fail));
    const nav = app.querySelector('.toc nav')!;
    prose.querySelectorAll<HTMLElement>('h1,h2,h3').forEach((heading, i) => { heading.id = `section-${i}`; const btn = document.createElement('button'); btn.textContent = heading.textContent; btn.className = heading.tagName === 'H3' ? 'sub' : ''; btn.onclick = () => heading.scrollIntoView({ behavior: 'smooth', block: 'start' }); nav.append(btn); });
    icons(); window.scrollTo(0, 0);
  } catch (e) { fail(e); }
}
async function favorite(id: string) {
  try { const saved = books.find(b => b.id === id)!; const next = { ...saved, favorite: !saved.favorite }; await saveBook(next); await refresh(); if (current) openBook(id); else library(); }
  catch (e) { fail(e); }
}
function toggleTheme() {
  switchNight(); updateNativeChrome(isNight());
  app.querySelectorAll<HTMLElement>('[data-night]').forEach(button => { button.innerHTML = icon(isNight() ? 'sun' : 'moon'); button.ariaLabel = isNight() ? t("关闭黑夜模式") : t("开启黑夜模式"); button.setAttribute('aria-pressed', String(isNight())); }); icons();
}
function readingSettings() {
  const p = preferences;
  const swatches = (key: 'textColor' | 'background' | 'highlightColor', colors: [string, string][]) => `<div class="swatches">${colors.map(([value, label]) => `<button class="swatch" data-color="${key}" data-value="${value}" style="--swatch:${value}" aria-label="${label}" aria-pressed="${p[key] === value}"></button>`).join('')}</div>`;
  const d = modal(t("阅读设置"), `<div class="settings reading-settings"><label class="language">${t("界面语言")}<select data-language><option value="auto">${t("跟随系统")}</option><option value="zh">简体中文</option><option value="en">English</option></select></label><p class="settings-intro">${t("适用于资料库与阅读页，自动保存在这台设备。")}</p><section><div class="setting-label"><label for="text-size">${t("文字与表格")}</label><output data-size>${p.textSize}px</output></div><div class="size-controls"><button class="secondary" data-minus aria-label="${t("减小字号")}">A−</button><input id="text-size" data-pref="textSize" type="range" min="12" max="32" step="1" value="${p.textSize}" aria-label="${t("文字大小")}"><button class="secondary" data-plus aria-label="${t("增大字号")}">A＋</button></div><div class="size-presets">${[12,14,16,18,20,24,28,32].map(n => `<button data-preset="${n}" aria-pressed="${p.textSize === n}">${n}</button>`).join('')}</div></section><section><div class="setting-label"><label for="math-size">${t("公式大小")}</label><output data-output="mathSize">${p.mathSize}px</output></div><input id="math-size" data-pref="mathSize" type="range" min="12" max="36" value="${p.mathSize}" aria-label="${t("公式大小")}"><small>${t("独立于正文字号；长公式可左右滑动。")}</small></section><section><div class="setting-label"><label for="image-size">${t("图片大小")}</label><output data-output="imageSize">${p.imageSize}%</output></div><input id="image-size" data-pref="imageSize" type="range" min="25" max="100" step="5" value="${p.imageSize}" aria-label="${t("图片大小")}"><small>${t("占正文宽度的比例，点击图片可查看原图。")}</small></section><section><div class="setting-label"><span>${t("字体颜色")}</span><label class="custom-color">${t("自选")}<input type="color" data-custom="textColor" value="${p.textColor}" aria-label="${t("自选字体颜色")}"></label></div>${swatches('textColor', [['#292f29',t("墨色字体")],['#243b53',t("深蓝字体")],['#345545',t("深绿字体")],['#5b3f4b',t("紫灰字体")],['#573d28',t("棕色字体")]])}</section><section><div class="setting-label"><span>${t("背景颜色")}</span><span class="muted">${t("黑色请使用黑夜模式")}</span></div>${swatches('background', [['#f7f8f4',t("浅白背景")],['#ffffff',t("纯白背景")],['#eef5fc',t("浅蓝背景")],['#edf5ed',t("浅绿背景")],['#faf3e7',t("米色背景")],['#f5eef8',t("浅紫背景")]])}</section><section><div class="setting-label"><span>${t("引用框与表头颜色")}</span><label class="custom-color">${t("自选")}<input type="color" data-custom="highlightColor" value="${p.highlightColor}" aria-label="${t("自选引用框与表头颜色")}"></label></div>${swatches('highlightColor', [['#e7eddf',t("浅绿提示框")],['#e3edf9',t("浅蓝提示框")],['#f3e5d1',t("米色提示框")],['#eee3f4',t("浅紫提示框")],['#f5e1e6',t("浅粉提示框")],['#ededed',t("浅灰提示框")]])}<small>${t("调整引用提示框和表格标题行，与页面背景分开保存。")}</small></section><p class="night-note">${icon('moon')}${t("黑夜模式优先使用黑底白字。关闭后恢复这里选择的颜色。")}</p></div>`);
  const languages = d.querySelector<HTMLSelectElement>('[data-language]')!;
  languages.value = language;
  languages.onchange = () => setLanguage(languages.value);
  const refreshSettings = () => {
    savePreferences(); d.querySelector('[data-size]')!.textContent = `${p.textSize}px`;
    d.querySelector<HTMLInputElement>('[data-pref=textSize]')!.value = String(p.textSize);
    d.querySelectorAll<HTMLElement>('[data-preset]').forEach(b => b.setAttribute('aria-pressed', String(Number(b.dataset.preset) === p.textSize)));
    d.querySelectorAll<HTMLElement>('[data-color]').forEach(b => b.setAttribute('aria-pressed', String(p[b.dataset.color as 'textColor' | 'background' | 'highlightColor'] === b.dataset.value)));
    for (const key of ['mathSize', 'imageSize'] as const) d.querySelector(`[data-output=${key}]`)!.textContent = `${p[key]}${key === 'imageSize' ? '%' : 'px'}`;
    d.querySelectorAll<HTMLInputElement>('[data-custom]').forEach(input => { input.value = p[input.dataset.custom as 'textColor' | 'highlightColor']; });
  };
  d.querySelectorAll<HTMLInputElement>('[data-pref]').forEach(input => input.oninput = () => { const key = input.dataset.pref as 'textSize' | 'mathSize' | 'imageSize'; p[key] = Number(input.value); refreshSettings(); });
  d.querySelector('[data-minus]')!.addEventListener('click', () => { p.textSize = Math.max(12, p.textSize - 1); refreshSettings(); });
  d.querySelector('[data-plus]')!.addEventListener('click', () => { p.textSize = Math.min(32, p.textSize + 1); refreshSettings(); });
  d.querySelectorAll<HTMLElement>('[data-preset]').forEach(b => b.onclick = () => { p.textSize = Number(b.dataset.preset); refreshSettings(); });
  d.querySelectorAll<HTMLElement>('[data-color]').forEach(b => b.onclick = () => { p[b.dataset.color as 'textColor' | 'background' | 'highlightColor'] = b.dataset.value!; refreshSettings(); });
  d.querySelectorAll<HTMLInputElement>('[data-custom]').forEach(input => input.oninput = () => { p[input.dataset.custom as 'textColor' | 'highlightColor'] = input.value; refreshSettings(); });
}
function manage(id: string) {
  const saved = books.find(b => b.id === id)!;
  const d = modal(t("管理资料"), `<form class="editor"><label>${t("标题")}<input name="title" required maxlength="200" value="${esc(saved.title)}"></label><label>${t("标签")}<span class="hint">${t("用逗号分隔")}</span><input name="tags" value="${esc(saved.tags.join(', '))}"></label><button class="primary" type="submit">${t("保存修改")}</button><button class="secondary" type="button" data-export>${icon('download')}${t("导出展示包")}</button><button class="danger" type="button" data-delete>${icon('trash-2')}${t("删除本机资料")}</button><div data-confirm hidden><p>${t("删除后需要重新导入才能恢复；同时删除这份资料保存的长图和 PDF。")}</p><button type="button" class="danger" data-confirm-delete>${t("确认删除这份资料")}</button></div></form>`);
  const generatedSection=document.createElement('section');generatedSection.className='saved-manager';d.append(generatedSection);void savedUI.manager(generatedSection,saved);
  const moveButton=document.createElement('button');moveButton.type='button';moveButton.className='secondary';moveButton.dataset.moveBook='';moveButton.innerHTML=t("{0}移动资料", icon('folder-input'));moveButton.onclick=()=>folderActions.moveDocument(id);d.querySelector('[data-export]')!.before(moveButton);
  const locationNote=document.createElement('p');locationNote.className='hint';locationNote.textContent=t("位置：{0}", folderPath(folders,saved.folderId||null));d.querySelector('form')!.prepend(locationNote);icons();
  d.querySelector('form')!.onsubmit = async e => {
    e.preventDefault();
    try {
      const form = new FormData(e.target as HTMLFormElement);
      const title = String(form.get('title')).trim(); if (!title) throw new Error(t("请输入标题。"));
      const tags = String(form.get('tags')).split(/[,，]/).map(s => s.trim()).filter(Boolean);
      const bytes = renamePackage(saved.bytes, title, tags);
      await replaceBook(saved, bytes, title, tags); await refresh(); closeModal(); library();
    } catch (e) { fail(e); }
  };
  d.querySelector('[data-export]')!.addEventListener('click', () => void exportBytes(saved.bytes, `${saved.title}.codexview`).catch(fail));
  d.querySelector('[data-delete]')!.addEventListener('click', () => { d.querySelector<HTMLElement>('[data-confirm]')!.hidden = false; });
  d.querySelector('[data-confirm-delete]')!.addEventListener('click', async () => { try { await deleteBook(id); await refresh(); closeModal(); goHome(); toast(t("已删除本机资料。")); } catch (e) { fail(e); } });
}
function importDialog() {
  const d = modal(t("导入资料"), `<div class="share-options"><button class="share-option" data-local>${icon('folder-open')}<span><strong>${t("从手机文件导入")}</strong><small>${t("选择 .codexview 或 ZIP 展示包")}</small></span>${icon('arrow-up-right')}</button><button class="share-option" data-cloud>${icon('download')}<span><strong>${t("接收电脑发来的资料")}</strong><small>${t("账号、配对与联网接收")}</small></span>${icon('arrow-up-right')}</button></div>`);
  d.querySelector('[data-local]')!.addEventListener('click', () => { closeModal(); app.querySelector<HTMLInputElement>('#import-input')!.click(); });
  d.querySelector('[data-cloud]')!.addEventListener('click', cloudDialog);
}
function shareDialog() {
  if (!current) return;
  const saved = current;
  const d = modal(t("分享回答"), `<div class="share-options"><p class="settings-intro">${t("展示包保留附件；长篇内容建议分享为一个 PDF 文件。")}</p><label class="export-retention"><span><strong>${t("保存生成的分享文件")}</strong><small>${t("全局设置。开启后自动保存并复用相同排版；关闭后每次重新生成，已有文件可在资料管理中删除。")}</small></span><input type="checkbox" role="switch" data-keep-generated aria-label="${t("保存生成的分享文件")}" ${keepGeneratedFiles()?'checked':''}></label><button class="share-option" data-share-file>${icon('package-open')}<span><strong>${t("分享 CodexView 展示包")}</strong><small>${t("完整正文、公式与原始附件")}</small></span>${icon('arrow-up-right')}</button><button class="share-option" data-pdf>${icon('file-text')}<span><strong>${t("分享 PDF")}</strong><small>${t("完整内容保存在一个文件中，自动分页")}<br>${t("保留当前排版与配色；图片式 PDF，不支持文字选择")}</small></span>${icon('arrow-up-right')}</button><button class="share-option" data-long="portrait">${orientationIcon(false)}<span><strong>${t("分享竖版长图")}</strong><small>${t("适合手机竖屏查看")}</small><small class="compression-note">${t("部分软件如微信会降低画质，若模糊请尝试其它分享渠道，或改用 PDF／展示包。")}</small></span>${icon('arrow-up-right')}</button><button class="share-option" data-long="landscape">${orientationIcon(true)}<span><strong>${t("分享横版长图")}</strong><small>${t("更宽的版面，适合公式与表格")}</small><small class="compression-note">${t("部分软件如微信会降低画质，若模糊请尝试其它分享渠道，或改用 PDF／展示包。")}</small></span>${icon('arrow-up-right')}</button><p class="hint">${t("导出包含整篇正文与附件清单，不展开附件内部页面。超长长图生成前会提示预计张数。")}</p><section class="export-confirm" data-confirm-long hidden aria-label="${t("多张长图确认")}"><h3>${t("文本较长")}</h3><p data-confirm-copy></p><p>${t("建议生成 PDF 分享，全部内容保存在一个文件中。")}</p><button class="primary full" data-confirm-pdf>${t("改为生成 PDF 分享")}</button><button class="secondary full" data-confirm-images>${t("确定生成并分享长图")}</button><button class="text-btn full" data-confirm-cancel>${t("取消")}</button></section><section class="export-progress" data-export-progress hidden role="status" aria-live="polite"><div class="export-spinner" aria-hidden="true"></div><strong data-progress-title>${t("正在生成长图")}</strong><div class="export-percent" data-export-percent role="progressbar" aria-label="${t("生成进度")}" aria-valuemin="0" aria-valuemax="100" aria-valuenow="0">0%</div><p data-export-detail></p></section><p class="cloud-sync-state" data-share-status></p><p class="hint" data-save-result></p></div>`);
  d.querySelector('[data-share-file]')!.addEventListener('click', () => void exportBytes(saved.bytes, `${saved.title}.codexview`).catch(fail));
  d.querySelector<HTMLInputElement>('[data-keep-generated]')!.onchange=e=>setKeepGeneratedFiles((e.target as HTMLInputElement).checked);
  const progressBox = d.querySelector<HTMLElement>('[data-export-progress]')!;
  const confirmation = d.querySelector<HTMLElement>('[data-confirm-long]')!;
  const status = d.querySelector<HTMLElement>('[data-share-status]')!;
  const waitForChoice = (count: number, signal: AbortSignal) => new Promise<'images' | 'pdf' | 'cancel'>(resolve => {
    confirmation.hidden = false; progressBox.hidden = true;
    d.querySelector('[data-confirm-copy]')!.textContent = t("长图预计生成 {0} 张。确定生成分享吗？", count);
    const done = (choice: 'images' | 'pdf' | 'cancel') => { signal.removeEventListener('abort', cancelled); confirmation.hidden = true; resolve(choice); };
    const cancelled = () => done('cancel'); signal.addEventListener('abort', cancelled, { once: true });
    d.querySelector<HTMLButtonElement>('[data-confirm-images]')!.onclick = () => done('images');
    d.querySelector<HTMLButtonElement>('[data-confirm-pdf]')!.onclick = () => done('pdf');
    d.querySelector<HTMLButtonElement>('[data-confirm-cancel]')!.onclick = cancelled;
    d.scrollTop = 0;
  });
  const generate = async (kind: 'images' | 'pdf', width: number) => {
    const source = app.querySelector<HTMLElement>('.reader')!;
    d.querySelector('.share-options')!.classList.add('is-exporting');
    d.querySelectorAll<HTMLButtonElement>('.share-option').forEach(b => b.disabled = true);
    status.textContent = ''; d.querySelector('[data-save-result]')!.textContent=''; let ready: PreparedReply | undefined;
    const retain=keepGeneratedFiles();
    let cacheKind=kind==='pdf'?'pdf':width===844?'landscape':'portrait';
    let identity:{key:string;layout:string};
    const controller = new AbortController();
    const observer = new MutationObserver(() => { if (!d.isConnected) controller.abort(); }); observer.observe(document.body, { childList: true });
    let lastPercent = 0;
    const report: ExportProgress = (percent, detail) => {
      if (!d.isConnected) return;
      lastPercent = Math.max(lastPercent, Math.min(100, Math.round(percent)));
      progressBox.hidden = false;
      d.querySelector('[data-progress-title]')!.textContent = kind === 'pdf' ? t("正在生成 PDF") : t("正在生成长图");
      const meter = d.querySelector<HTMLElement>('[data-export-percent]')!; meter.textContent = `${lastPercent}%`; meter.setAttribute('aria-valuenow', String(lastPercent));
      d.querySelector('[data-export-detail]')!.textContent = detail;
    };
    const reuseSaved=async()=>{
      if(!retain)return false;
      const existing=await findSavedExport(saved.id,identity.key);if(!existing)return false;
      let files:ExportFile[];
      try {
        files=existing.storage==='native'?[]:await readSavedExport(existing);
        if(existing.storage==='native')await savedNativeUris(existing);
      }catch(error){
        controller.signal.throwIfAborted();
        await deleteSavedExport(existing.id);await refreshGenerated();return false;
      }
      controller.signal.throwIfAborted();
      if(!books.some(b=>b.id===saved.id))throw new Error(t("当前账号无法分享这份资料。"));
      report(100,t("已找到相同排版，正在打开分享"));await paint();controller.signal.throwIfAborted();
      await shareGeneratedFiles(files,existing);
      status.textContent=t("已复用本机文件，无需重新生成。");
      d.querySelector('[data-save-result]')!.textContent=t("可在资料库切换查看，或在管理中删除。");return true;
    };
    try {
      report(0, t("请稍候，正在准备完整内容")); d.scrollTop = 0; await paint();
      identity=await exportIdentity(saved,cacheKind);
      if(await reuseSaved())return;
      ready = await prepareReply(source, width, report, controller.signal);
      if (kind === 'images' && ready.imageCount > 1) {
        const choice = await waitForChoice(ready.imageCount, controller.signal);
        if (choice === 'cancel') { status.textContent = t("已取消生成。"); return; }
        if (choice === 'pdf') {
          kind = 'pdf'; cacheKind='pdf'; identity=await exportIdentity(saved,cacheKind); ready.dispose(); lastPercent = 0;
          if(await reuseSaved())return;
          ready = await prepareReply(source, 844, report, controller.signal);
        }
      }
      controller.signal.throwIfAborted();
      const title = saved.title.replace(/[<>:"/\\|?*\u0000-\u001f]/g, '_').slice(0, 130);
      let files:ExportFile[]=[];
      if (kind === 'pdf') {
        const bytes=await makeReplyPdf(ready,report,controller.signal);
        files=[{name:`${title}.pdf`,mime:'application/pdf',bytes}];
      } else {
        const images:Uint8Array[]=[];
        await ready.render(ready.slices(imageTileHeight(width)),report,async bytes=>{images.push(bytes);},controller.signal);
        const prefix=`${title}-${width===844?t("横版"):t("竖版")}`;
        files=images.map((bytes,i)=>({name:`${prefix}${images.length>1?`-${i+1}`:''}.png`,mime:'image/png',bytes}));
      }
      controller.signal.throwIfAborted();
      if(!books.some(b=>b.id===saved.id))throw new Error(t("当前账号无法分享这份资料。"));
      let stored:SavedExport|undefined;
      if(retain) {
        report(96,t("正在保存到本机资料库"));await paint();
        try {
          stored=await saveGeneratedExport(saved,cacheKind,identity,files);
          await refreshGenerated();
          d.querySelector('[data-save-result]')!.textContent=t("已保存到本机，可在资料库切换查看；相同排版再次分享将直接复用。");
        } catch(error) {
          d.querySelector('[data-save-result]')!.textContent=t("本机保存失败，本次仍可分享；下次需要重新生成。");console.warn(error);
        }
      } else d.querySelector('[data-save-result]')!.textContent=t("本次未保存，下次分享将重新生成。");
      report(100,t("已生成，正在打开分享"));await paint();controller.signal.throwIfAborted();
      await shareGeneratedFiles(files,stored);
      status.textContent=kind==='pdf'?t("已生成完整 PDF。"):files.length>1?t("已生成 {0} 张连续长图。", files.length):t("已生成完整长图。");
    } catch (e) {
      if (controller.signal.aborted || (e as Error).name === 'AbortError') return;
      status.textContent = t("生成失败，请重试或分享展示包。"); fail(e);
    } finally {
      observer.disconnect(); ready?.dispose(); progressBox.hidden = true; confirmation.hidden = true;
      d.querySelector('.share-options')!.classList.remove('is-exporting');
      d.querySelectorAll<HTMLButtonElement>('.share-option').forEach(b => b.disabled = false);
    }
  };
  d.querySelectorAll<HTMLButtonElement>('[data-long]').forEach(button => button.onclick = () => void generate('images', button.dataset.long === 'landscape' ? 844 : 390));
  d.querySelector<HTMLButtonElement>('[data-pdf]')!.onclick = () => void generate('pdf', 844);
}
async function shareGeneratedFiles(files:ExportFile[],record?:SavedExport) {
  if(record&&!books.some(b=>b.id===record.bookId))throw new Error(t("当前账号无法分享这份资料。"));
  if(Capacitor.isNativePlatform()) {
    const uris:string[]=record?.storage==='native'?await savedNativeUris(record):[];
    if(!uris.length) for(const file of files) {
      let binary='';for(let i=0;i<file.bytes.length;i+=8192)binary+=String.fromCharCode(...file.bytes.subarray(i,i+8192));
      const name=file.name.replace(/[<>:"/\\|?*]/g,'_').slice(0,175);
      uris.push((await Filesystem.writeFile({path:`exports/${Date.now()}-${name}`,data:btoa(binary),directory:Directory.Cache,recursive:true})).uri);
    }
    try{await Share.share({title:files[0]?.name||record?.sourceTitle||t("分享文件"),files:uris,dialogTitle:t("分享已生成文件")});}catch(e){if(!/cancel|取消/i.test(String((e as Error)?.message||e)))throw e;}
  } else {
    for(const file of files)await exportBytes(file.bytes,file.name,file.mime);
  }
}
async function exportBytes(bytes: Uint8Array, filename: string, type = 'application/octet-stream') {
  filename = filename.replace(/[<>:"/\\|?*\u0000-\u001f]/g, '_');
  if (filename.length > 180) { const extension = filename.match(/\.[a-z0-9]{1,12}$/i)?.[0] || ''; filename = filename.slice(0, 180 - extension.length) + extension; }
  if (Capacitor.isNativePlatform()) {
    let binary = ''; for (let i = 0; i < bytes.length; i += 8192) binary += String.fromCharCode(...bytes.subarray(i, i + 8192));
    const path = `exports/${Date.now()}-${filename}`;
    const file = await Filesystem.writeFile({ path, data: btoa(binary), directory: Directory.Cache, recursive: true });
    try { await Share.share({ title: filename, files: [file.uri], dialogTitle: t("保存或分享文件") }); }
    catch (e) { if (!/cancel|取消/i.test(String((e as Error)?.message || e))) throw e; }
  } else {
    const url = URL.createObjectURL(blobOf(bytes, type)); const a = document.createElement('a'); a.href = url; a.download = filename; a.click(); setTimeout(() => URL.revokeObjectURL(url), 60000);
  }
}
async function clearExpiredShareFiles() {
  if(!Capacitor.isNativePlatform())return;
  try {
    const {files}=await Filesystem.readdir({path:'exports',directory:Directory.Cache});
    for(const file of files) {
      const timestamp=Number(file.name.match(/^(\d{13})-/)?.[1]);
      if(timestamp&&timestamp<Date.now()-86400000)await Filesystem.deleteFile({path:`exports/${file.name}`,directory:Directory.Cache});
    }
  }catch(e){if(!/not exist|not found|ENOENT/i.test(String((e as Error)?.message||e)))console.warn(e);}
}
async function previewAsset(path: string) {
  if (!book?.files[path]) return toast(t("找不到附件。"));
  const source = book; const bytes = source.files[path]; const name = source.manifest.attachments.find(a => a.path === path)?.name || path.split('/').pop()!;
  const d = modal(name, `<div class="preview-toolbar"><span>${t("{0} · 本地文件", fmt(bytes.length))}</span><button class="secondary" data-download>${icon('download')}${t("保存 / 分享原文件")}</button></div><div class="preview-body"><p class="muted">${t("正在准备预览…")}</p></div>`, true);
  const generation = attachmentGeneration;
  const body = d.querySelector<HTMLElement>('.preview-body')!;
  d.querySelector('[data-download]')!.addEventListener('click', () => void exportBytes(bytes, name, mime(path)).catch(fail));
  try {
    if (isImage(path)) { const url = URL.createObjectURL(blobOf(bytes, mime(path))); previewUrls.push(url); body.innerHTML = ''; const img = document.createElement('img'); img.src = url; img.alt = name; img.className = 'image-preview'; body.append(img); }
    else if (/\.pdf$/i.test(path)) {
      await showPdf(bytes,body,d,()=>generation===attachmentGeneration&&d.isConnected,fail);
    } else if (/\.docx$/i.test(path)) {
      inspectWord(bytes);
      const mammoth = await import('mammoth'); const result = await mammoth.convertToHtml({ arrayBuffer: new Uint8Array(bytes).buffer }, { includeEmbeddedStyleMap: false, externalFileAccess: false });
      if (generation !== attachmentGeneration) return;
      body.innerHTML = `<p class="preview-notice">${t("Word 内容预览：复杂分页、字体和图表可能与原文不同，原文件已完整保留。")}</p><article class="prose word-preview">${cleanHtml(result.value)}</article>`;
      // Mammoth images are embedded data URLs; permit only image data generated by this converter.
      body.querySelectorAll<HTMLImageElement>('img').forEach(img => { const src = img.getAttribute('data-local-src') || ''; if (/^data:image\/(png|jpeg|gif|webp|bmp);base64,/i.test(src)) { img.src = src; img.removeAttribute('data-local-src'); } else img.remove(); });
      body.querySelectorAll<HTMLAnchorElement>('a').forEach(a => { if (/^https?:\/\/|^mailto:/i.test(a.getAttribute('href') || '')) { a.target = '_blank'; a.rel = 'noopener noreferrer'; } else a.removeAttribute('href'); });
    } else if (/\.html?$/i.test(path)) {
      const article = document.createElement('article'); article.className = 'prose html-preview'; article.innerHTML = cleanHtml(new TextDecoder().decode(bytes));
      hydrateContent(article, source, previewUrls, path.slice(0, path.lastIndexOf('/') + 1)); body.innerHTML = `<p class="preview-notice">${t("安全阅读模式：显示静态正文、图片和链接；网页脚本及交互组件不会运行。")}</p>`; body.append(article);
    } else body.innerHTML = `<p class="preview-notice">${t("旧版 .doc 文件已保存。请使用上方按钮交给手机上的 Word 或 WPS 打开；应用内预览支持 .docx。")}</p>`;
  } catch (e) { if (generation === attachmentGeneration) { body.innerHTML = `<p class="preview-notice">${t("暂时无法预览这个文件，你仍可保存原文件并用其他应用打开。")}</p>`; fail(e); } }
}
function createDialog() {
  const d = modal(t("制作展示包"), `<form class="editor"><p class="muted">${t("粘贴 Markdown 正文，添加图片和附件，生成可离线导入的文件。")}</p><label>${t("标题")}<input name="title" required maxlength="200" placeholder="${t("给这份回答起个名字")}"></label><label>${t("标签")}<input name="tags" placeholder="${t("学习, 产品想法")}"></label><label>${t("Markdown 正文")}<textarea name="content" rows="10" required placeholder="${t("# 标题&#10;&#10;支持 **粗体**、表格、引用和 $公式$")}"></textarea></label><label class="file-picker">${icon('paperclip')}${t("添加图片、HTML、PDF 或 Word")}<input type="file" multiple accept=".html,.htm,.pdf,.doc,.docx,.png,.jpg,.jpeg,.webp,.gif,.bmp,.svg,.avif" name="assets"></label><div class="hint" data-files>${t("添加后会显示文件路径，可复制到 Markdown 图片或链接中。")}</div><button class="primary" type="submit">${t("制作并保存到资料库")}</button></form>`, true);
  const input = d.querySelector<HTMLInputElement>('[name="assets"]')!;
  input.onchange = () => { d.querySelector('[data-files]')!.textContent = [...(input.files || [])].map(f => `assets/${f.name}`).join('\n'); };
  d.querySelector('form')!.onsubmit = async e => {
    e.preventDefault(); const button = d.querySelector<HTMLButtonElement>('[type="submit"]')!; button.disabled = true;
    try {
      const data = new FormData(e.target as HTMLFormElement); const assets: Record<string, Uint8Array> = {}; let total = 0;
      for (const f of input.files || []) { if (!supported.test(f.name)) throw new Error(t("不支持 {0}", f.name)); total += f.size; if (total > MAX_ARCHIVE) throw new Error(t("附件总大小超过 50 MB。")); const path = `assets/${f.name}`; if (assets[path]) throw new Error(t("附件有重名，请先重命名。")); assets[path] = new Uint8Array(await f.arrayBuffer()); }
      const title = String(data.get('title')).trim(); const markdown = String(data.get('content')); const tags = String(data.get('tags')).split(/[,，]/).map(t => t.trim()).filter(Boolean);
      const saved = await importBook(makePackage(title, markdown, assets, tags)); await refresh(); closeModal(); openBook(saved.id); toast(t("已保存。点击右上角分享箭头即可带走展示包或长图。"));
    } catch (e) { fail(e); } finally { button.disabled = false; }
  };
}
function help() {
  const prompt = t("请把这次完整回答制作成 niguang 的随身书房使用的 .codexview 文件。它是标准 ZIP：根目录含 content.md 和 manifest.json，图片及 HTML/PDF/Word 附件放 assets/。正文保留 Markdown 标题、加粗、引用和表格，公式用 $...$ 或独立的 $$...$$。正文以 assets/文件名 相对路径引用真实素材。manifest.json 结构为 {\"format\":\"codexview\",\"version\":1,\"title\":\"回答标题\",\"created\":\"含时区的ISO8601时间\",\"entry\":\"content.md\",\"tags\":[],\"attachments\":[{\"path\":\"assets/实际附件.pdf\",\"name\":\"实际附件.pdf\"}]}，attachments 请按实际文件填写，没有附件则为空数组。所有文本为 UTF-8，包不超过50MB。可以使用我提供的制作工具中的 pack.py，或自行用 Python 标准库 ZIP 打包。请交付完整 .codexview 文件，缺少的资源明确说明，不要只给纯文字或电脑上的绝对路径。");
  const d = modal(t("从 Codex 到你的书架"), `<div class="guide"><p class="subtitle">${t("一次打包，随时阅读。")}</p><ol><li><strong>${t("让 Codex 制作展示包")}</strong><p>${t("把格式说明和打包脚本交给能生成文件的 Codex，再发送下方指令。")}</p></li><li><strong>${t("把 .codexview 传到手机")}</strong><p>${t("通过数据线、网盘或聊天软件传输原文件。展示包本身就是一个 ZIP 文件。")}</p></li><li><strong>${t("导入，开始离线阅读")}</strong><p>${t("点击“导入展示包”，从手机文件选择器中找到该文件。图片和附件必须已放进包里。")}</p></li></ol><textarea readonly rows="8" aria-label="${t("给 Codex 的指令")}">${esc(prompt)}</textarea><button class="secondary full" data-copy>${t("复制制作指令")}</button><button class="text-btn" data-demo>${t("先体验完整示例 {0}", icon('arrow-up-right'))}</button><div class="preview-notice">${t("仅复制纯文字无法自动找回已丢失的图片、附件或排版。这里还原的是打包保存的内容。资料保存在本机，卸载应用或清除数据前请先导出备份。本工具为独立项目。")}</div></div>`);
  d.querySelector('[data-copy]')!.addEventListener('click', async () => { try { await navigator.clipboard.writeText(prompt); toast(t("制作指令已复制。")); } catch { (d.querySelector('textarea') as HTMLTextAreaElement).select(); toast(t("请长按或手动复制选中的指令。")); } });
  const toolkit = document.createElement('button'); toolkit.className = 'secondary full'; toolkit.textContent = t("导出给 Codex 的制作工具");
  d.querySelector('[data-copy]')!.after(toolkit);
  toolkit.onclick = async () => {
    try { const response = await fetch('./codexview-toolkit.zip'); if (!response.ok) throw new Error(t("无法读取制作工具。")); await exportBytes(new Uint8Array(await response.arrayBuffer()), t("CodexView-制作工具.zip"), 'application/zip'); }
    catch (e) { fail(e); }
  };
  d.querySelector('[data-demo]')!.addEventListener('click', () => { closeModal(); void loadDemo(); });
}
document.addEventListener('click', e => {
  const diagram = (e.target as HTMLElement).closest<HTMLImageElement>('img[data-diagram-preview]');
  if (diagram) {
    const d = modal(t("流程图"), `<div class="preview-toolbar"><span>${t("左右滑动查看，使用按钮缩放")}</span><button class="secondary" data-zoom-out aria-label="${t("缩小流程图")}">−</button><button class="secondary" data-zoom-in aria-label="${t("放大流程图")}">＋</button></div><div class="diagram-preview"></div>`, true);
    const img = diagram.cloneNode() as HTMLImageElement; img.removeAttribute('data-diagram-preview'); img.removeAttribute('role'); img.removeAttribute('tabindex'); d.querySelector('.diagram-preview')!.append(img);
    let scale = 100; const zoom = (delta: number) => { scale = Math.max(50, Math.min(400, scale + delta)); img.style.width = `${scale}%`; img.style.maxWidth = 'none'; };
    d.querySelector('[data-zoom-out]')!.addEventListener('click', () => zoom(-25)); d.querySelector('[data-zoom-in]')!.addEventListener('click', () => zoom(25)); return;
  }
  const el = (e.target as HTMLElement).closest<HTMLElement>('[data-asset]');
  if (el) { e.preventDefault(); void previewAsset(el.dataset.asset!); return; }
  const a = (e.target as HTMLElement).closest<HTMLAnchorElement>('a[href]');
  if (a && /^https?:\/\//i.test(a.href) && Capacitor.isNativePlatform()) { e.preventDefault(); void Browser.open({ url: a.href }).catch(fail); }
});
document.addEventListener('keydown', e => { if ((e.key === 'Enter' || e.key === ' ') && (e.target as HTMLElement).matches('img[data-asset],img[data-diagram-preview]')) { e.preventDefault(); (e.target as HTMLElement).click(); } });
window.addEventListener('hashchange', () => { const id = location.hash.match(/^#read\/(.+)$/)?.[1]; if (id && current?.id !== id) openBook(id); else if (!id && current) { closeModal(); library(); } });
window.addEventListener('online', () => { if (!current) library(); }); window.addEventListener('offline', () => { if (!current) library(); });
if (Capacitor.isNativePlatform()) {
  void App.addListener('backButton', () => { if (document.querySelector('dialog')) closeModal(); else if (current) goHome(); else void App.minimizeApp(); });
  void App.addListener('appStateChange', state => { if (state.isActive) void syncNow(); });
}
async function start() {
  void clearExpiredShareFiles();
  try {
    await initCloud({ modal, notify: toast, changed: async count => {
      await refresh();
      const folderDialog=document.querySelector<HTMLDialogElement>('dialog[data-folder-owner]');
      if(folderDialog&&folderDialog.dataset.folderOwner!==(cloudOwner()||''))closeModal();
      const cachedView=document.querySelector<HTMLDialogElement>('dialog[data-saved-book]');
      if(cachedView&&!books.some(b=>b.id===cachedView.dataset.savedBook))closeModal();
      if (current && !books.some(b => b.id === current!.id)) { current = null; book = null; location.hash = ''; library(); return; }
      if (!current) { if (document.querySelector('dialog')) { if (app.querySelector('#book-list')) renderList(); } else library(); }
    } });
    updateNativeChrome(isNight());
    await refresh(); const id = location.hash.match(/^#read\/(.+)$/)?.[1]; if (id && books.some(b => b.id === id)) openBook(id); else library();
  }
  catch (e) { app.innerHTML = `<div class="startup-error"><h1>${t("暂时无法打开资料库")}</h1><p>${t("请允许应用使用本地存储，然后重新打开。")}</p></div>`; fail(e); }
  if (!import.meta.env.DEV && !Capacitor.isNativePlatform() && 'serviceWorker' in navigator) navigator.serviceWorker.register('./sw.js').catch(console.error);
}
void start();

window.addEventListener('resize', () => {
  const button = app.querySelector<HTMLElement>('[data-orientation]');
  if (button) { button.innerHTML = orientationIcon(); button.ariaLabel = landscape() ? t("切换为竖屏") : t("切换为横屏"); }
});
