export interface ReadingPreferences { textSize: number; mathSize: number; imageSize: number; textColor: string; background: string; highlightColor: string }
const defaults: ReadingPreferences = { textSize: 16, mathSize: 18, imageSize: 100, textColor: '#292f29', background: '#f7f8f4', highlightColor: '#e7eddf' };
const clamp = (v: unknown, fallback: number, min: number, max: number) => typeof v === 'number' && Number.isFinite(v) ? Math.max(min, Math.min(max, v)) : fallback;
const color = (v: unknown, fallback: string) => typeof v === 'string' && /^#[\da-f]{6}$/i.test(v) ? v : fallback;
let saved: Partial<ReadingPreferences> = {};
try { saved = JSON.parse(localStorage.getItem('reading-preferences') || '{}') || {}; } catch { /* recover old/corrupt preferences */ }
export const preferences: ReadingPreferences = {
  textSize: clamp(saved.textSize ?? Number(localStorage.getItem('reader-font') || 16), 16, 12, 32),
  mathSize: clamp(saved.mathSize, 18, 12, 36), imageSize: clamp(saved.imageSize, 100, 25, 100),
  textColor: color(saved.textColor, defaults.textColor), background: color(saved.background, defaults.background), highlightColor: color(saved.highlightColor, defaults.highlightColor)
};
export function isNight() { return document.documentElement.dataset.theme === 'dark'; }
export function applyPreferences() {
  const root = document.documentElement;
  root.dataset.theme = localStorage.getItem('theme') === 'dark' ? 'dark' : 'light';
  root.style.setProperty('--reading-size', `${preferences.textSize}px`);
  root.style.setProperty('--math-size', `${preferences.mathSize}px`);
  root.style.setProperty('--image-size', `${preferences.imageSize}%`);
  root.style.setProperty('--chosen-text', preferences.textColor);
  root.style.setProperty('--chosen-bg', preferences.background);
  root.style.setProperty('--chosen-highlight', preferences.highlightColor);
}
export function savePreferences() { localStorage.setItem('reading-preferences', JSON.stringify(preferences)); applyPreferences(); }
export function switchNight() { localStorage.setItem('theme', isNight() ? 'light' : 'dark'); applyPreferences(); }
applyPreferences();
