import {expect,test} from 'vitest';
import {makeFolderTree} from './folder-tree';
import type {SavedFolder} from './folder-model';
import type {SavedBook} from './storage';
const folder=(id:string,name:string,parentId:string|null):SavedFolder=>({id,name,parentId,owner:'',expanded:false,created:'',updated:''});
const book=(id:string,folderId?:string):SavedBook=>({id,title:id,tags:[],folderId,favorite:false,imported:'',created:'',size:0,bytes:new Uint8Array()});
test('search and favorite reveal matching ancestors without losing root documents or normal collapsed state',()=>{
  const folders=[folder('a','论文',null),folder('b','信号','a'),folder('c','空文件夹',null)],books=[book('心率讲义','b'),book('未分类'),book('other','a')];
  const normal=makeFolderTree(books,folders,{query:'',tag:'',favorite:false});expect(normal.children.get(null)).toHaveLength(2);expect(normal.grouped.get(null)?.[0].title).toBe('未分类');
  const search=makeFolderTree(books,folders,{query:'心率',tag:'',favorite:false});expect([...search.shown]).toEqual(['b','a']);expect(search.selected.map(b=>b.id)).toEqual(['心率讲义']);
  const byName=makeFolderTree(books,folders,{query:'论文',tag:'',favorite:false});expect(byName.selected).toHaveLength(2);
  const empty=makeFolderTree(books,folders,{query:'空文件夹',tag:'',favorite:false});expect([...empty.shown]).toEqual(['c']);
  books[0].favorite=true;
  const favorites=makeFolderTree(books,folders,{query:'',tag:'',favorite:true});expect([...favorites.shown]).toEqual(['b','a']);expect(favorites.selected.map(b=>b.id)).toEqual(['心率讲义']);
  expect(folders.every(f=>!f.expanded)).toBe(true);
});
