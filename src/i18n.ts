import english from './en.json' with { type: 'json' };

export type Language = 'auto' | 'zh' | 'en';
const key = 'study-language';
function savedLanguage(): Language {
  try {
    const value = localStorage.getItem(key);
    if (value === 'zh' || value === 'en') return value;
  } catch { /* Local storage is optional. */ }
  return 'auto';
}
export const language = savedLanguage();
export const locale = language === 'zh' || (language === 'auto' && /^zh/i.test(
  typeof window === 'undefined' ? 'zh' : window.navigator.language)) ? 'zh-CN' : 'en-US';

export function setLanguage(value: string) {
  if (value !== 'auto' && value !== 'zh' && value !== 'en') return;
  localStorage.setItem(key, value);
  location.reload();
}

// Interpolate only authored keys. Never search or replace text in imported content.
export function t(key: keyof typeof english, ...args: unknown[]): string {
  const text = locale === 'zh-CN' ? key : english[key];
  return text.replace(/\{(\d+)\}/g, (_, index) => String(args[index]));
}

export function serverMessage(message: string): string {
  return locale === 'en-US' && Object.hasOwn(english, message)
    ? english[message as keyof typeof english] : message;
}
