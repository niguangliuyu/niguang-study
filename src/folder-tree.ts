import { locale } from './i18n';
import {subtreeIds,type SavedFolder} from './folder-model';
import type {SavedBook} from './storage';

export interface FolderFilter {query:string;tag:string;favorite:boolean}
export function makeFolderTree(books:SavedBook[],folders:SavedFolder[],filter:FolderFilter) {
  const map=new Map(folders.map(f=>[f.id,f])),parent=(f:SavedFolder)=>f.parentId&&map.has(f.parentId)&&f.parentId!==f.id?f.parentId:null;
  const placement=(b:SavedBook)=>b.folderId&&map.has(b.folderId)?b.folderId:null;
  const q=filter.query.trim().toLocaleLowerCase(),active=!!(q||filter.tag||filter.favorite);
  const matchingFolders=folders.filter(f=>q&&f.name.toLocaleLowerCase().includes(q));
  const folderMatches=new Set<string>();for(const f of matchingFolders)for(const id of subtreeIds(folders,f.id))folderMatches.add(id);
  const selected=books.filter(b=>(!filter.favorite||b.favorite)&&(!filter.tag||b.tags.includes(filter.tag))&&(!q||`${b.title} ${b.tags.join(' ')}`.toLocaleLowerCase().includes(q)||!!(b.folderId&&folderMatches.has(b.folderId))))
    .sort((a,b)=>b.imported.localeCompare(a.imported));
  const shown=new Set<string>();
  const includeAncestors=(id:string|null)=>{const visited=new Set<string>();while(id&&map.has(id)&&!visited.has(id)){visited.add(id);shown.add(id);id=parent(map.get(id)!);}};
  if(!active)folders.forEach(f=>shown.add(f.id));
  else{
    selected.forEach(b=>includeAncestors(placement(b)));
    if(!filter.favorite&&!filter.tag)for(const id of folderMatches)includeAncestors(id);
  }
  const children=new Map<string|null,SavedFolder[]>(),grouped=new Map<string|null,SavedBook[]>();
  for(const f of folders)if(shown.has(f.id)){const key=parent(f),values=children.get(key)||[];values.push(f);children.set(key,values);}
  for(const values of children.values())values.sort((a,b)=>a.name.localeCompare(b.name,locale,{numeric:true}));
  for(const b of selected){const key=placement(b),values=grouped.get(key)||[];values.push(b);grouped.set(key,values);}
  const totals=new Map<string,number>(),matches=new Map<string,number>();
  const count=(items:SavedBook[],out:Map<string,number>)=>{for(const b of items){let id=placement(b);const visited=new Set<string>();while(id&&!visited.has(id)){visited.add(id);out.set(id,(out.get(id)||0)+1);id=parent(map.get(id)!);}}};
  count(books,totals);count(selected,matches);
  return {active,selected,shown,children,grouped,totals,matches};
}
