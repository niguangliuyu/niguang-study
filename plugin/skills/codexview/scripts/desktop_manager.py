"""Windows sender UI; credential/session handling is shared with the Codex skill."""
import os
import pathlib
import queue
import threading
import tkinter as tk
from tkinter import filedialog, messagebox, ttk
from pack import tr
from client import api, config_path, load_config, save_config, upload


class Manager(tk.Tk):
    def __init__(self):
        super().__init__()
        self.title(tr('CodexView 电脑管理器', "CodexView desktop manager"))
        self.geometry('830x790')
        self.minsize(700, 650)
        self.configure(bg='#f7f8f4')
        self.jobs = queue.Queue()
        self.working = False
        self.config = {}
        try:
            self.config = load_config()
        except Exception:
            pass
        style = ttk.Style(self)
        style.theme_use('clam')
        style.configure('.', font=('Microsoft YaHei UI', 10), background='#f7f8f4')
        style.configure('Treeview', rowheight=31, fieldbackground='white', background='white')
        style.configure('TButton', padding=(10, 7))
        style.configure('Title.TLabel', font=('Microsoft YaHei UI', 21, 'bold'), foreground='#47664b')
        page = ttk.Frame(self, padding=24)
        page.pack(fill='both', expand=True)
        header = ttk.Frame(page)
        header.pack(fill='x')
        self.reopen = False
        def switch_language():
            if self.working:
                return
            os.environ['CODEXVIEW_LANG'] = tr('en', 'zh')
            self.reopen = True
            self.destroy()
        ttk.Button(header, text=tr('English', '简体中文'), command=switch_language).pack(side='right')
        ttk.Label(header, text=tr('把好回答，送到手机', "Send replies to your phone"), style='Title.TLabel').pack(anchor='w')
        ttk.Label(page, text=tr('这个管理器与 CodexView 插件共用发送配置。只有已配对 ID 能接收。', "This manager shares settings with the CodexView plugin. Only paired receivers get files.")).pack(anchor='w', pady=(7, 18))
        login = ttk.LabelFrame(page, text=tr('发送账号', "Sender account"), padding=12)
        login.pack(fill='x')
        self.server = tk.StringVar(value=self.config.get('server', ''))
        self.username = tk.StringVar(value=self.config.get('username', ''))
        self.password = tk.StringVar()
        login.columnconfigure(1, weight=1)
        ttk.Label(login, text=tr('HTTPS 服务地址', "HTTPS server")).grid(row=0, column=0, sticky='w', padx=(0, 12))
        ttk.Entry(login, textvariable=self.server).grid(row=0, column=1, columnspan=3, sticky='ew', pady=4)
        ttk.Label(login, text=tr('用户名', "Username")).grid(row=1, column=0, sticky='w')
        ttk.Entry(login, textvariable=self.username).grid(row=1, column=1, sticky='ew', pady=4)
        ttk.Label(login, text=tr('密码', "Password")).grid(row=1, column=2, padx=8)
        ttk.Entry(login, textvariable=self.password, show='●', width=23).grid(row=1, column=3, sticky='ew')
        actions = ttk.Frame(login)
        actions.grid(row=2, column=0, columnspan=4, sticky='ew', pady=(8, 0))
        ttk.Button(actions, text=tr('登录并保存', "Sign in and save"), command=lambda: self.authenticate('login')).pack(side='left')
        ttk.Button(actions, text=tr('注册新账号', "Create account"), command=lambda: self.authenticate('register')).pack(side='left', padx=8)
        ttk.Button(actions, text=tr('退出登录', "Sign out"), command=self.logout).pack(side='left')
        self.identity = ttk.Label(page, text=self.identity_text(), foreground='#47664b')
        self.identity.pack(anchor='w', pady=(13, 12))
        targets = ttk.LabelFrame(page, text=tr('接收 ID 名单 · 每次自动发送给当前名单', "Receivers \u00b7 Each upload goes to everyone on this list"), padding=12)
        targets.pack(fill='both', expand=True)
        self.recipients = ttk.Treeview(targets, columns=('id', 'label'), show='headings', height=4, selectmode='browse')
        self.recipients.heading('id', text=tr('手机接收 ID', "Phone receiver ID"))
        self.recipients.heading('label', text=tr('备注', "Label"))
        self.recipients.column('id', width=330)
        self.recipients.column('label', width=200)
        self.recipients.pack(fill='both', expand=True)
        fields = ttk.Frame(targets)
        fields.pack(fill='x', pady=10)
        self.receiver_id = tk.StringVar()
        self.pairing_code = tk.StringVar()
        self.label = tk.StringVar()
        for column, (text, variable, width) in enumerate([(tr('接收 ID', "Receiver ID"), self.receiver_id, 27), (tr('手机配对码', "Pairing code"), self.pairing_code, 17), (tr('备注', "Label"), self.label, 15)]):
            ttk.Label(fields, text=text).grid(row=0, column=column, sticky='w')
            ttk.Entry(fields, textvariable=variable, width=width).grid(row=1, column=column, padx=(0, 10), pady=5, sticky='ew')
            fields.columnconfigure(column, weight=1)
        buttons = ttk.Frame(targets)
        buttons.pack(fill='x')
        ttk.Button(buttons, text=tr('配对并添加 ID', "Pair and add"), command=self.add).pack(side='left')
        ttk.Button(buttons, text=tr('删除选中的 ID', "Remove selected"), command=self.remove).pack(side='left', padx=8)
        ttk.Button(buttons, text=tr('刷新名单', "Refresh"), command=self.refresh).pack(side='left')
        ttk.Label(targets, text=tr('在手机“账号与同步”里生成配对码，10 分钟内有效。删除 ID 会撤销尚未下载的访问权限。', "Generate a code in Account & sync. Codes expire in 10 minutes. Removal revokes future downloads."), font=('Microsoft YaHei UI', 9)).pack(anchor='w', pady=(10, 0))
        sent = ttk.LabelFrame(page, text=tr('已上传文件', "Uploaded files"), padding=12)
        sent.pack(fill='both', expand=True, pady=(14, 0))
        self.files = ttk.Treeview(sent, columns=('title', 'size'), show='headings', height=3, selectmode='browse')
        self.files.heading('title', text=tr('标题', "Title"))
        self.files.heading('size', text=tr('大小', "Size"))
        self.files.column('title', width=500)
        self.files.column('size', width=100)
        self.files.pack(fill='both', expand=True)
        tools = ttk.Frame(sent)
        tools.pack(fill='x', pady=(8, 0))
        ttk.Button(tools, text=tr('手动上传展示包', "Upload a package"), command=self.manual_upload).pack(side='left')
        ttk.Button(tools, text=tr('删除选中的云端文件', "Delete selected from server"), command=self.delete_sent).pack(side='left', padx=8)
        self.status = tk.StringVar(value=tr('登录后添加接收 ID；启用 CodexView 技能即可在完成回答时发送。', "Sign in and add a receiver. Invoke $codexview to send a reply."))
        ttk.Label(page, textvariable=self.status, wraplength=750, foreground='#697566').pack(anchor='w', pady=(14, 0))
        self.after(100, self.poll)
        if self.config:
            self.after(200, self.refresh)

    def identity_text(self):
        return tr(f"已登录：{self.config.get('username', '')}  ·  发送账号 {self.config.get('user_id', '')}", f"Signed in as {self.config.get('username', '')}  \u00b7  Sender {self.config.get('user_id', '')}") if self.config else tr('尚未登录 · 密码至少 12 位，用户名使用 3–32 位字母、数字或下划线', "Signed out \u00b7 Use 3\u201332 letters, digits or underscores for the username and at least 12 characters for the password.")

    def run_job(self, job, done):
        if self.working:
            return
        self.working = True
        self.status.set(tr('正在连接服务，请稍候…', "Connecting\u2026"))
        def worker():
            try:
                self.jobs.put((done, job(), None))
            except Exception as error:
                self.jobs.put((done, None, str(error)))
        threading.Thread(target=worker, daemon=True).start()

    def poll(self):
        try:
            while True:
                done, result, error = self.jobs.get_nowait()
                self.working = False
                if error:
                    self.status.set(error)
                    messagebox.showerror(tr('操作未完成', "Could not complete action"), error, parent=self)
                else:
                    try:
                        done(result)
                    except Exception as failure:
                        self.status.set(str(failure))
                        messagebox.showerror(tr('操作未完成', "Could not complete action"), str(failure), parent=self)
        except queue.Empty:
            pass
        self.after(100, self.poll)

    def authenticate(self, mode):
        server, username, password = self.server.get().strip(), self.username.get().strip(), self.password.get()
        def done(result):
            self.config = {'server': server, **result, 'recipients': []}
            save_config(self.config)
            self.password.set('')
            self.identity.configure(text=self.identity_text())
            self.refresh()
        self.run_job(lambda: api({'server': server}, 'POST', '/v1/auth/' + mode, {'username': username, 'password': password}), done)

    def refresh(self):
        if not self.config:
            self.status.set(tr('请先登录发送账号。', "Sign in to the sender account first."))
            return
        def job():
            return api(self.config, 'GET', '/v1/recipients'), api(self.config, 'GET', '/v1/sent')
        def done(result):
            recipient_result, sent_result = result
            self.config['recipients'] = recipient_result['recipients']
            save_config(self.config)
            self.recipients.delete(*self.recipients.get_children())
            self.files.delete(*self.files.get_children())
            for row in recipient_result['recipients']:
                self.recipients.insert('', 'end', iid=row['receiver_id'], values=(row['receiver_id'], row['label']))
            for row in sent_result['files']:
                self.files.insert('', 'end', iid=row['id'], values=(row['title'], f"{row['size']/1024:.1f} KB"))
            self.status.set(tr(f"当前 {len(recipient_result['recipients'])} 个接收 ID。下一次技能上传将使用此服务端名单。", f"Paired receivers: {len(recipient_result['recipients'])}. The next upload will use this server list."))
        self.run_job(job, done)

    def add(self):
        body = {'receiver_id': self.receiver_id.get().strip(), 'pairing_code': self.pairing_code.get().strip(), 'label': self.label.get().strip()}
        def done(_):
            self.pairing_code.set('')
            self.refresh()
        self.run_job(lambda: api(self.config, 'POST', '/v1/recipients', body), done)

    def remove(self):
        selected = self.recipients.selection()
        if selected and messagebox.askyesno(tr('撤销接收授权', "Revoke access"), tr('删除此 ID？它将无法继续从服务端下载相关文件；已下载副本仍留在手机。', "Remove this receiver? Future downloads will be blocked. Copies already saved on the phone will remain."), parent=self):
            self.run_job(lambda: api(self.config, 'DELETE', '/v1/recipients/' + selected[0]), lambda _: self.refresh())

    def delete_sent(self):
        selected = self.files.selection()
        if selected and messagebox.askyesno(tr('删除云端文件', "Delete from server"), tr('从服务端删除此文件？已下载的离线副本不受影响。', "Delete this file from the server? Existing offline copies will remain."), parent=self):
            self.run_job(lambda: api(self.config, 'DELETE', '/v1/files/' + selected[0]), lambda _: self.refresh())

    def manual_upload(self):
        path = filedialog.askopenfilename(parent=self, filetypes=[(tr('CodexView 展示包', "CodexView package"), '*.codexview *.zip'), (tr('所有文件', "All files"), '*.*')])
        if path:
            def done(result):
                self.status.set(tr('已上传。手机打开应用后会自动接收。', "Uploaded. Open the phone app to receive the file.") if result['status'] == 'uploaded' else result.get('reason', tr('未上传', "Not uploaded")))
                self.refresh()
            self.run_job(lambda: upload(path), done)

    def logout(self):
        if not self.config:
            return
        def done(_):
            config_path().unlink(missing_ok=True)
            self.config = {}
            self.identity.configure(text=self.identity_text())
            self.recipients.delete(*self.recipients.get_children())
            self.files.delete(*self.files.get_children())
            self.status.set(tr('已退出。手机本地资料仍可离线阅读。', "Signed out. Files on the phone remain available offline."))
        self.run_job(lambda: api(self.config, 'POST', '/v1/auth/logout'), done)


if __name__ == '__main__':
    while True:
        manager = Manager()
        manager.mainloop()
        if not manager.reopen:
            break
