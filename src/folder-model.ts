import { t } from './i18n';
export interface SavedFolder { id:string; name:string; parentId:string|null; owner:string; expanded:boolean; created:string; updated:string }
export function subtreeIds(folders:SavedFolder[],root:string):Set<string> {
  const children=new Map<string,string[]>();
  for(const f of folders)if(f.parentId){const list=children.get(f.parentId)||[];list.push(f.id);children.set(f.parentId,list);}
  const ids=new Set<string>(),queue=[root];
  while(queue.length){const id=queue.pop()!;if(ids.has(id))continue;ids.add(id);queue.push(...(children.get(id)||[]));}
  return ids;
}
export function folderPath(folders:SavedFolder[],id:string|null):string {
  const map=new Map(folders.map(f=>[f.id,f])),parts:string[]=[],seen=new Set<string>();
  while(id&&map.has(id)&&!seen.has(id)){seen.add(id);const f=map.get(id)!;parts.unshift(f.name);id=f.parentId;}
  return [t("资料库"),...parts].join(' / ');
}
