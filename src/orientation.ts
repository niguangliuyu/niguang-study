import { t } from './i18n';
import { Capacitor, registerPlugin, SystemBars, SystemBarsStyle } from '@capacitor/core';
const NativeReading = registerPlugin<{ orient(options: { landscape: boolean }): Promise<void>; chrome(options: { dark: boolean }): Promise<void> }>('ReadingDisplay');
export const landscape = () => innerWidth > innerHeight;
export function orientationIcon(wide = landscape()) {
  // Shared lower-left 11×11 square: both outlines meet exactly at x=3, y=28.
  return `<svg class="orientation-icon" viewBox="0 0 32 32" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="4" width="11" height="24" rx="1.8" ${wide ? 'stroke-dasharray="2.4 2.8"' : ''}/><rect x="3" y="17" width="24" height="11" rx="1.8" ${wide ? '' : 'stroke-dasharray="2.4 2.8"'}/>${wide ? '<path d="M28 13A10 10 0 0 0 18 3m0 0 3-1m-3 1 2 3"/>' : '<path d="M18 3A10 10 0 0 1 28 13m0 0-3-2m3 2 1-3"/>'}</svg>`;
}
export async function rotateReading() {
  if (Capacitor.isNativePlatform()) return NativeReading.orient({ landscape: !landscape() });
  const orientation = screen.orientation as ScreenOrientation & { lock?: (v: string) => Promise<void> };
  if (orientation.lock) { try { await orientation.lock(landscape() ? 'portrait' : 'landscape'); return; } catch { /* ordinary browser cannot force screen rotation */ } }
  throw new Error(t("浏览器不允许强制旋转屏幕，请旋转设备；安卓安装版支持按钮直接切换。"));
}
export function updateNativeChrome(dark: boolean) {
  if (!Capacitor.isNativePlatform()) return;
  void NativeReading.chrome({ dark }).catch(console.error);
  // The built-in plugin remembers this through orientation/configuration changes.
  void SystemBars.setStyle({ style: dark ? SystemBarsStyle.Dark : SystemBarsStyle.Light }).catch(console.error);
}
