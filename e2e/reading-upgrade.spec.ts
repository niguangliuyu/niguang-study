import { test, expect } from '@playwright/test';
import { makePackage } from '../src/package';
import { readFileSync } from 'node:fs';

const content = `## 从回波到生命体征

先定位，再分离每个人的回波，最后估计呼吸与心率。

\`\`\`mermaid
flowchart TD
 A[雷达回波] --> B[距离与角度定位]
 B --> C[人员分离]
 C --> D[提取胸壁相位]
 D --> E[呼吸与心率估计]
\`\`\`

$$
y[n,k,l]=a\\exp\\left\\{j\\left[2\\pi f_b nT_f+\\frac{2\\pi}{\\lambda}r_k\\sin\\theta+\\frac{4\\pi}{\\lambda}x(lT_s)\\right]\\right\\}+w[n,k,l]
$$

| 环节 | 第一篇：H-MUSIC 路线 | 第二篇：E-VSDR 路线 |
|---|---|---|
| 人员定位 | 二维 MUSIC，按子空间正交性搜索位置 | 联合稀疏恢复，寻找能解释数据的少数位置 |
| 人员分离 | 对其他人的角度做零陷投影 | 按目标距离、角度做匹配提取 |

## 阅读结束标记

公式、流程图、表格和这段结尾都应完整出现在长图中。`;

test('reader toolbar, preference persistence and night precedence on both pages', async ({ page }) => {
  await page.setViewportSize({ width: 393, height: 852 }); await page.goto('/');
  await expect(page.locator('.top-actions button')).toHaveCount(2);
  const bytes = makePackage('手机阅读体验 · 雷达信号处理', content, {}, []);
  await page.locator('#import-input').setInputFiles({ name: 'reading.codexview', mimeType: 'application/zip', buffer: Buffer.from(bytes) }); await page.locator('[data-open]').click();
  expect(await page.locator('.reader-bar .top-actions button').evaluateAll(bs => bs.map(b => b.getAttribute('aria-label')))).toEqual(['切换为横屏','开启黑夜模式','阅读设置','收藏','导入资料','分享回答']);
  await expect(page.locator('.diagram-image')).toBeVisible();
  await page.locator('.diagram-image').click(); await page.getByRole('button', { name: '放大流程图', exact: true }).click(); await page.getByRole('button', { name: '关闭', exact: true }).click();
  await page.getByRole('button', { name: '阅读设置', exact: true }).click();
  await page.locator('[data-preset="24"]').click(); await page.getByRole('button', { name: '浅蓝背景' }).click(); await page.getByRole('button', { name: '深蓝字体' }).click();
  await page.locator('#math-size').fill('30'); await page.locator('#image-size').fill('60');
  await expect(page.locator('.prose td').first()).toHaveCSS('font-size', '24px'); await expect(page.locator('.prose .katex').first()).toHaveCSS('font-size', '30px');
  await page.getByRole('button', { name: '关闭', exact: true }).click();
  await page.getByRole('button', { name: '开启黑夜模式' }).click(); await expect(page.locator('.prose')).toHaveCSS('color', 'rgb(255, 255, 255)'); await expect(page.locator('body')).toHaveCSS('background-color', 'rgb(0, 0, 0)');
  await page.getByRole('button', { name: '阅读设置', exact: true }).click(); await page.getByRole('button', { name: '浅绿背景' }).click(); await page.getByRole('button', { name: '棕色字体' }).click();
  await expect(page.locator('body')).toHaveCSS('background-color', 'rgb(0, 0, 0)'); await expect(page.locator('.prose')).toHaveCSS('color', 'rgb(255, 255, 255)');
  await page.getByRole('button', { name: '关闭', exact: true }).click(); await page.screenshot({ path: 'artifacts/reader-0.3-night.png' });
  await page.getByRole('button', { name: '关闭黑夜模式' }).click(); await expect(page.locator('body')).toHaveCSS('background-color', 'rgb(237, 245, 237)'); await expect(page.locator('.prose')).toHaveCSS('color', 'rgb(87, 61, 40)');
  await page.reload(); await expect(page.locator('.prose')).toHaveCSS('font-size', '24px');
  await page.setViewportSize({ width: 844, height: 390 }); await expect(page.locator('.sidebar')).toBeHidden(); await expect(page.getByRole('button', { name: '切换为竖屏' })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.screenshot({ path: 'artifacts/reader-0.3-landscape.png' });
  await page.locator('[data-back]').click(); await page.getByRole('button', { name: '开启黑夜模式' }).click(); await expect(page.locator('.page-heading h1')).toHaveCSS('color', 'rgb(255, 255, 255)');
  await page.getByRole('button', { name: '阅读设置' }).click(); await expect(page.locator('[data-size]')).toHaveText('24px');
});

test('portrait and landscape full long images include diagrams, math, tables and the ending offline', async ({ page, context }) => {
  test.setTimeout(90000);
  await page.setViewportSize({ width: 393, height: 852 }); await page.goto('/');
  const errors: string[] = []; page.on('pageerror', e => errors.push(e.message));
  const bytes = makePackage('手机阅读体验 · 雷达信号处理', content, {}, []);
  await page.locator('#import-input').setInputFiles({ name: 'reading.codexview', mimeType: 'application/zip', buffer: Buffer.from(bytes) }); await page.locator('[data-open]').click();
  await expect(page.locator('.diagram-image')).toBeVisible();
  await page.screenshot({ path: 'artifacts/reader-0.3-portrait.png', fullPage: true });
  const math = page.locator('[data-display]'); expect(await math.evaluate(el => el.scrollWidth > el.clientWidth)).toBe(true);
  await math.evaluate(el => el.scrollLeft = el.scrollWidth); expect(await math.evaluate(el => el.scrollLeft)).toBeGreaterThan(0);
  await page.evaluate(async () => { await navigator.serviceWorker.ready; if (!navigator.serviceWorker.controller) await new Promise<void>(r => navigator.serviceWorker.addEventListener('controllerchange', () => r(), { once: true })); });
  await context.setOffline(true); await page.reload(); await expect(page.locator('.diagram-image')).toBeVisible();
  await page.getByRole('button', { name: '分享回答' }).click();
  const dimensions: number[][] = [];
  for (const mode of ['竖版', '横版']) {
    const download = page.waitForEvent('download'); await page.getByRole('button', { name: `分享${mode}长图` }).click(); const file = await download;
    const path = `artifacts/reader-0.3-${mode}.png`; await file.saveAs(path); const data = readFileSync(path);
    expect(data.subarray(1,4).toString()).toBe('PNG'); dimensions.push([data.readUInt32BE(16),data.readUInt32BE(20)]);
    await expect(page.locator('[data-share-status]')).toHaveText('已生成完整长图。');
    // The last region must contain actual ink, so blank/truncated tails cannot pass.
    const ink = await page.evaluate(async base64 => {
      const image = new Image(); image.src = `data:image/png;base64,${base64}`; await image.decode(); const c = document.createElement('canvas'); c.width = image.width; c.height = image.height; const ctx = c.getContext('2d')!; ctx.drawImage(image,0,0); const p = ctx.getImageData(0,c.height-350,c.width,350).data; let n=0; for(let i=0;i<p.length;i+=4) if(p[i]<180 && p[i+1]<180 && p[i+2]<180 && p[i+3]>0) n++; return n;
    }, data.toString('base64')); expect(ink).toBeGreaterThan(100);
  }
  expect(dimensions[0][0]).toBe(780); expect(dimensions[1][0]).toBe(1688); expect(dimensions[0][1]).toBeGreaterThan(1200); expect(dimensions[1][1]).toBeGreaterThan(1200); expect(errors).toEqual([]);
});
