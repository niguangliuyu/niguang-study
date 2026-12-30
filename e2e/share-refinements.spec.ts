import { test, expect } from '@playwright/test';
import { makePackage } from '../src/package';
import { readFileSync } from 'node:fs';

test('highlight colors are independent, persistent and overridden by night', async ({ page }) => {
  await page.setViewportSize({ width:393,height:852 }); await page.goto('/');
  await page.locator('#import-input').setInputFiles({ name:'colors.codexview',mimeType:'application/zip',buffer:Buffer.from(makePackage('配色检查','> 引用提示框\n\n| 表头 | 内容 |\n|---|---|\n| 测试 | 测试 |',{},[])) });
  await page.locator('[data-open]').click();
  const geometry = await page.locator('.reader-bar .orientation-icon rect').evaluateAll(rs => rs.map(r => ['x','y','width','height'].map(k => Number(r.getAttribute(k)))));
  expect(geometry[0][0]).toBe(geometry[1][0]); expect(geometry[0][1]+geometry[0][3]).toBe(geometry[1][1]+geometry[1][3]); expect(geometry[0][2]).toBe(geometry[1][3]);
  await page.getByRole('button',{ name:'阅读设置',exact:true }).click();
  await page.getByRole('button',{ name:'米色背景',exact:true }).click(); await page.getByRole('button',{ name:'浅蓝提示框',exact:true }).click();
  await expect(page.locator('.prose blockquote')).toHaveCSS('background-color','rgb(227, 237, 249)'); await expect(page.locator('.prose th').first()).toHaveCSS('background-color','rgb(227, 237, 249)');
  await expect(page.locator('body')).toHaveCSS('background-color','rgb(250, 243, 231)');
  await page.getByRole('button',{name:'关闭',exact:true}).click(); await page.reload();
  await expect(page.locator('.prose blockquote')).toHaveCSS('background-color','rgb(227, 237, 249)');
  await page.getByRole('button',{name:'开启黑夜模式'}).click(); await expect(page.locator('.prose blockquote')).toHaveCSS('background-color','rgb(32, 32, 32)');
  await page.getByRole('button',{name:'阅读设置',exact:true}).click(); await page.getByRole('button',{name:'浅紫提示框'}).click();
  await expect(page.locator('.prose th').first()).toHaveCSS('background-color','rgb(32, 32, 32)');
  await page.getByRole('button',{name:'关闭',exact:true}).click(); await page.getByRole('button',{name:'关闭黑夜模式'}).click();
  await expect(page.locator('.prose blockquote')).toHaveCSS('background-color','rgb(238, 227, 244)'); await page.screenshot({path:'artifacts/reader-0.3.1-color.png'});
});

test('multi-image confirmation can cancel, then create all images with real progress', async ({ page }) => {
  test.setTimeout(90000);
  await page.setViewportSize({width:393,height:852}); await page.goto('/');
  const content = Array.from({length:90},(_,i) => `## 第 ${i+1} 段\n\n这是一段完整内容，分享时不应该遗漏。`).join('\n\n')+'\n\n**最后一段：完整结束。**';
  await page.locator('#import-input').setInputFiles({name:'long.codexview',mimeType:'application/zip',buffer:Buffer.from(makePackage('超长分享检查',content,{},[]))}); await page.locator('[data-open]').click();
  await page.getByRole('button',{name:'分享回答'}).click(); await expect(page.locator('.compression-note')).toHaveCount(2);
  const downloads: any[]=[]; page.on('download',d=>downloads.push(d));
  await page.getByRole('button',{name:'分享竖版长图'}).click(); await expect(page.locator('[data-confirm-long]')).toBeVisible();
  const copy = await page.locator('[data-confirm-copy]').textContent(); const count=Number(copy!.match(/(\d+) 张/)![1]); expect(count).toBeGreaterThan(1); expect(downloads).toHaveLength(0);
  await page.screenshot({path:'artifacts/share-0.3.1-confirmation.png'});
  await page.getByRole('button',{name:'取消',exact:true}).click(); await expect(page.locator('[data-share-status]')).toHaveText('已取消生成。'); await expect(page.locator('.capture-stage')).toHaveCount(0);
  await page.evaluate(() => { (window as any).percentages=[]; new MutationObserver(() => {const t=document.querySelector('[data-export-percent]')?.textContent;if(t)(window as any).percentages.push(Number(t.replace('%','')));}).observe(document.body,{subtree:true,childList:true,characterData:true}); });
  await page.getByRole('button',{name:'分享竖版长图'}).click(); await expect(page.locator('[data-confirm-long]')).toBeVisible(); await page.getByRole('button',{name:'确定生成并分享长图'}).click();
  await expect(page.locator('[data-export-progress]')).toBeVisible();
  await page.screenshot({path:'artifacts/share-0.3.1-progress.png'});
  await expect(page.locator('[data-share-status]')).toHaveText(`已生成 ${count} 张连续长图。`,{timeout:60000}); await expect.poll(() => downloads.length).toBe(count);
  for(let i=0;i<count;i++){await downloads[i].saveAs(`artifacts/share-0.3.1-part-${i+1}.png`);const data=readFileSync(`artifacts/share-0.3.1-part-${i+1}.png`);expect(data.readUInt32BE(16)).toBe(780);}
  const values=await page.evaluate(()=>(window as any).percentages as number[]); expect(values).toContain(100); expect(values.some(n=>n>0&&n<100)).toBe(true); expect(values.every((v,i)=>!i||v>=values[i-1])).toBe(true);
});

test('long-image suggestion switches to one complete, offline multi-page PDF', async ({page,context})=>{
  test.setTimeout(90000);
  await page.setViewportSize({width:393,height:852});await page.goto('/');
  const content= '# 数学与流程\n\n$$\nR=\\frac{1}{Q}XX^H\n$$\n\n```mermaid\nflowchart LR\nA[回波] --> B[定位] --> C[心率]\n```\n\n'+Array.from({length:70},(_,i)=>`## 第 ${i+1} 步\n\n$E=mc^2$ 这是可以离线阅读和分享的完整正文。\n\n> 这是一条引用提示。`).join('\n\n')+'\n\n**PDF 的最后一段：所有内容都已保存。**';
  await page.locator('#import-input').setInputFiles({name:'pdf.codexview',mimeType:'application/zip',buffer:Buffer.from(makePackage('完整 PDF 检查',content,{},[]))});await page.locator('[data-open]').click();await expect(page.locator('.diagram-image')).toBeVisible();
  await page.evaluate(async()=>{await navigator.serviceWorker.ready;if(!navigator.serviceWorker.controller)await new Promise<void>(r=>navigator.serviceWorker.addEventListener('controllerchange',()=>r(),{once:true}));}); await context.setOffline(true);
  await page.getByRole('button',{name:'分享回答'}).click();await page.getByRole('button',{name:'分享竖版长图'}).click();await expect(page.locator('[data-confirm-long]')).toBeVisible();
  const download=page.waitForEvent('download');await page.getByRole('button',{name:'改为生成 PDF 分享'}).click();await expect(page.locator('[data-progress-title]')).toHaveText('正在生成 PDF');
  await page.screenshot({path:'artifacts/share-0.3.1-pdf-progress.png'});
  const pdf=await download;await pdf.saveAs('artifacts/share-0.3.1.pdf');const bytes=readFileSync('artifacts/share-0.3.1.pdf');expect(bytes.subarray(0,5).toString()).toBe('%PDF-');expect((bytes.toString('latin1').match(/\/Type \/Page\b/g)||[]).length).toBeGreaterThan(1);
  await expect(page.locator('[data-share-status]')).toHaveText('已生成完整 PDF。');await expect(page.locator('.capture-stage')).toHaveCount(0);
});
