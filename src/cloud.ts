import { t, serverMessage } from './i18n';
import { Capacitor, CapacitorHttp, registerPlugin } from '@capacitor/core';
import { importBook } from './storage';

interface Session { server: string; token: string; user_id: string; username: string }
interface InboxFile { id: string; sha256: string; title: string; size: number }
interface UI { modal(title: string, content: string): HTMLDialogElement; notify(message: string): void; changed(count: number): Promise<void> }
const Vault = registerPlugin<{ get(): Promise<{ value?: string }>; set(options: { value: string }): Promise<void>; clear(): Promise<void> }>('SessionVault');
let session: Session | null = null, ui: UI, syncing = false, status = t("尚未登录");
const escape = (value: string) => value.replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]!));
export const cloudOwner = () => session ? `${session.server}|${session.user_id}` : undefined;

function serverURL(value: string) {
  const url = new URL(value.trim());
  const local = ['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname);
  if (url.protocol !== 'https:' && !(url.protocol === 'http:' && local && !Capacitor.isNativePlatform())) throw new Error(t("请输入 HTTPS 服务地址。"));
  if (url.username || url.password || url.search || url.hash || url.pathname !== '/') throw new Error(t("请输入服务根地址，不含路径或参数。"));
  return url.origin;
}
async function persist(value: Session | null) {
  if (Capacitor.isNativePlatform()) {
    if (value) await Vault.set({ value: JSON.stringify(value) }); else await Vault.clear();
  } else {
    if (value) sessionStorage.setItem('codexview-session', JSON.stringify(value)); else sessionStorage.removeItem('codexview-session');
  }
  session = value;
}
function authHeaders(): Record<string, string> { return session ? { Authorization: `Bearer ${session.token}` } : {}; }
async function request(server: string, path: string, method = 'GET', data?: unknown, token = true, binary = false): Promise<any> {
  const headers: Record<string, string> = token ? authHeaders() : {};
  if (data !== undefined) headers['Content-Type'] = 'application/json';
  let code: number, body: any;
  if (Capacitor.isNativePlatform()) {
    const response = await CapacitorHttp.request({ url: server + path, method, headers, data, responseType: binary ? 'arraybuffer' : 'json', connectTimeout: 15000, readTimeout: 180000, disableRedirects: true });
    code = response.status; body = response.data;
    if (typeof body === 'string' && !binary) { try { body = JSON.parse(body); } catch { body = {}; } }
    if (binary && code >= 200 && code < 300) {
      const raw = atob(body); return Uint8Array.from(raw, c => c.charCodeAt(0));
    }
  } else {
    const response = await fetch(server + path, { method, headers, body: data === undefined ? undefined : JSON.stringify(data), credentials: 'omit', cache: 'no-store', redirect: 'error', signal: AbortSignal.timeout(180000) });
    code = response.status;
    if (binary && response.ok) {
      if (Number(response.headers.get('content-length')) > 50 * 1024 * 1024) throw new Error(t("云端文件超过 50 MB。"));
      return new Uint8Array(await response.arrayBuffer());
    }
    body = await response.json().catch(() => ({}));
  }
  if (code < 200 || code >= 300) throw new Error(typeof body?.detail === 'string' ? serverMessage(body.detail) : t("连接失败（HTTP {0}），请检查输入或服务状态。", code));
  return body;
}
function seenKey() { return 'codexview-received:' + cloudOwner(); }
function seenFiles() { try { return new Set<string>(JSON.parse(localStorage.getItem(seenKey()) || '[]')); } catch { return new Set<string>(); } }
function setStatus(value: string) {
  status = value;
  document.querySelectorAll<HTMLElement>('[data-sync-status]').forEach(el => el.textContent = value);
  document.querySelectorAll<HTMLElement>('[data-cloud-open]').forEach(el => el.title = session ? t("账号：{0} · {1}", session.username, value) : t("账号与同步"));
}
export async function syncNow(manual = false) {
  if (!session || syncing || (!manual && document.visibilityState !== 'visible')) return;
  syncing = true; setStatus(t("正在接收…"));
  const active = session;
  try {
    const result = await request(active.server, '/v1/inbox');
    const seen = seenFiles(); let count = 0;
    for (const file of result.files as InboxFile[]) {
      if (session !== active) break;
      if (seen.has(file.id)) continue;
      if (file.size > 50 * 1024 * 1024) throw new Error(t("云端文件超过 50 MB。"));
      const bytes: Uint8Array = await request(active.server, `/v1/files/${encodeURIComponent(file.id)}/content`, 'GET', undefined, true, true);
      if (session !== active) break;
      const sha = Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', new Uint8Array(bytes).buffer)), b => b.toString(16).padStart(2, '0')).join('');
      if (sha !== file.sha256) throw new Error(t("收到的文件校验不一致，请重新同步。"));
      await importBook(bytes, `${active.server}|${active.user_id}`);
      seen.add(file.id); localStorage.setItem(seenKey(), JSON.stringify([...seen].slice(-2000))); count++;
    }
    if (session === active) {
      setStatus(count ? t("已接收 {0} 份资料", count) : t("资料已是最新"));
      if (count) await ui.changed(count);
      if (count || manual) ui.notify(count ? t("已自动接收 {0} 份资料，可离线阅读。", count) : t("没有新的资料。"));
    }
  } catch (error) {
    setStatus(error instanceof Error ? error.message : t("暂时无法连接同步服务"));
    if (manual) ui.notify(status);
  } finally { syncing = false; }
}
export function cloudDialog() {
  if (!session) {
    const previous = localStorage.getItem('codexview-server') || '';
    const d = ui.modal(t("账号与同步"), `<form class="editor cloud-login"><p class="muted">${t("登录后，电脑发来的资料会在打开应用时自动接收。离线阅读仍然可用。")}</p><label>${t("HTTPS 服务地址")}<input type="url" name="server" required placeholder="https://sync.example.com" value="${escape(previous)}"></label><label>${t("用户名")}<input name="username" required pattern="[A-Za-z0-9_]{3,32}" placeholder="${t("3–32 位字母、数字或下划线")}" autocomplete="username"></label><label>${t("密码")}<input name="password" type="password" required minlength="12" maxlength="128" placeholder="${t("至少 12 位")}" autocomplete="current-password"></label><button class="primary" type="submit" name="login">${t("登录")}</button><button class="secondary" type="submit" name="register">${t("注册新账号")}</button><p class="preview-notice">${t("服务地址由你的同步服务提供。注册后会生成接收 ID；在电脑管理器中使用 ID 与手机配对码进行授权。")}</p></form>`);
    d.querySelector('form')!.onsubmit = async e => {
      e.preventDefault(); const form = e.target as HTMLFormElement; const data = new FormData(form);
      const buttons = [...d.querySelectorAll<HTMLButtonElement>('[type=submit]')]; buttons.forEach(b => b.disabled = true);
      try {
        const server = serverURL(String(data.get('server')));
        const mode = (e as SubmitEvent).submitter?.getAttribute('name') === 'register' ? 'register' : 'login';
        const result = await request(server, `/v1/auth/${mode}`, 'POST', { username: String(data.get('username')), password: String(data.get('password')) }, false);
        await persist({ server, token: result.token, user_id: result.user_id, username: result.username });
        localStorage.setItem('codexview-server', server); setStatus(t("已登录"));
        await ui.changed(0); cloudDialog(); void syncNow();
      } catch (error) { ui.notify(error instanceof Error ? error.message : t("无法登录，请检查服务地址和网络。")); }
      finally { buttons.forEach(b => b.disabled = false); }
    };
    return;
  }
  const d = ui.modal(t("账号与同步"), `<div class="editor"><div class="cloud-account"><strong>${escape(session.username)}</strong><span class="muted">${escape(session.server)}</span></div><label>${t("我的接收 ID")}<input class="mono" readonly value="${escape(session.user_id)}" aria-label="${t("我的接收 ID")}"></label><button class="secondary" data-copy-id>${t("复制接收 ID")}</button><button class="secondary" data-pair>${t("生成一次性配对码")}</button><div data-pair-result hidden></div><p class="cloud-sync-state" data-sync-status>${escape(status)}</p><button class="primary" data-sync>${t("立即接收资料")}</button><button class="secondary" data-restore>${t("重新接收云端资料")}</button><p class="preview-notice">${t("打开应用时每 15 秒检查新资料，切回应用也会检查。需要后台推送的功能尚未加入。删除手机资料后不会自动反复下载，可用“重新接收”恢复。")}</p><button class="danger" data-logout>${t("退出此账号")}</button><p class="hint">${t("退出后会隐藏此账号下载的云端资料，重新登录后可继续查看。手动导入的资料保留。")}</p></div>`);
  const active = session;
  d.querySelector('[data-copy-id]')!.addEventListener('click', async () => {
    try { await navigator.clipboard.writeText(active.user_id); ui.notify(t("接收 ID 已复制。")); }
    catch { d.querySelector<HTMLInputElement>(t("[aria-label=\"我的接收 ID\"]"))!.select(); ui.notify(t("请长按复制已选中的接收 ID。")); }
  });
  d.querySelector('[data-pair]')!.addEventListener('click', async e => {
    const button = e.target as HTMLButtonElement; button.disabled = true;
    try {
      const result = await request(active.server, '/v1/pair-code', 'POST');
      const target = d.querySelector<HTMLElement>('[data-pair-result]')!; target.hidden = false;
      target.innerHTML = `<label>${t("配对码 · 10 分钟内有效")}<input class="mono" readonly aria-label="${t("手机配对码")}" value="${escape(result.pairing_code)}"></label><p class="hint">${t("在电脑管理器中填入接收 ID 和此码。一次使用后失效，请勿交给无关人员。")}</p>`;
    } catch (error) { ui.notify(error instanceof Error ? error.message : t("生成配对码失败。")); }
    finally { button.disabled = false; }
  });
  d.querySelector('[data-sync]')!.addEventListener('click', () => void syncNow(true));
  d.querySelector('[data-restore]')!.addEventListener('click', () => { localStorage.removeItem(seenKey()); void syncNow(true); });
  d.querySelector('[data-logout]')!.addEventListener('click', async () => {
    try { await request(active.server, '/v1/auth/logout', 'POST'); }
    catch { ui.notify(t("本机将退出；服务端会话未能即时注销。")); }
    await persist(null); setStatus(t("尚未登录")); await ui.changed(0); cloudDialog();
  });
}
export async function initCloud(controls: UI) {
  ui = controls;
  try {
    const raw = Capacitor.isNativePlatform() ? (await Vault.get()).value : sessionStorage.getItem('codexview-session');
    if (raw) {
      const parsed = JSON.parse(raw) as Session;
      parsed.server = serverURL(parsed.server);
      if (parsed.token && parsed.user_id && parsed.username) session = parsed;
    }
  } catch { session = null; }
  setStatus(session ? t("等待同步") : t("尚未登录"));
  setInterval(() => { if (navigator.onLine) void syncNow(); }, 15000);
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') void syncNow(); });
  window.addEventListener('online', () => void syncNow());
  if (session) void syncNow();
}
