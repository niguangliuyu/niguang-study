import { test, expect } from '@playwright/test';

test.use({locale: 'en-US', viewport: {width: 390, height: 844}});

test('English sample, settings and offline language switch preserve imported content', async ({page, context}) => {
  await page.goto('/');
  const lang = page.locator('html');
  await expect(lang).toHaveAttribute('lang', 'en-US');
  await expect(page.locator('[data-new-folder]')).toHaveText('New folder');
  await page.getByRole('button', { name: 'Explore a sample' }).click();
  const heading = page.locator('.reader>h1');
  await expect(heading).toHaveText('A field guide to offline reading');
  await expect(page.locator('.katex')).toHaveCount(1);
  await page.evaluate(async () => {
    await navigator.serviceWorker.ready;
    await document.fonts.ready;
    await Promise.all(Array.from(document.images, img => img.decode()));
  });
  const capture = async (name: string) => {
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    if (process.env.STUDY_SCREENSHOTS) await page.screenshot({path: 'docs/images/' + name + '.png'});
  };
  await capture('reader');
  await page.locator('[data-share]').click();
  await expect(page.locator('.share-options')).toContainText('PDF');
  await capture('share');
  await page.locator('[data-close]').first().click();
  await page.locator('[data-font]').click();
  await capture('settings');
  await context.setOffline(true);
  await page.locator('[data-language]').selectOption('zh');
  await expect(lang).toHaveAttribute('lang', 'zh-CN');
  await expect(heading).toHaveText('A field guide to offline reading');
  await page.reload();
  await expect(lang).toHaveAttribute('lang', 'zh-CN');
  await page.getByRole('button', {name: '阅读设置'}).click();
  await page.locator('[data-language]').selectOption('auto');
  await expect(lang).toHaveAttribute('lang', 'en-US');
  await page.locator('[data-back]').click();
  await expect(page.locator('[data-new-folder]')).toBeVisible();
  await capture('library');
});
