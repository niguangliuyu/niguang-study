# Privacy and security

Please report suspected security problems through GitHub's private vulnerability reporting feature if it is available. Otherwise open a minimal issue asking for a private contact channel. Never include passwords, tokens, pairing codes, server addresses, personal archives or database dumps in public reports.

## Data boundaries

- Local reading and local packaging do not require an account. The browser stores library data in IndexedDB. The native app uses Android session storage. Signing out hides account downloads but leaves local data on the device. Protect devices and back up important archives.
- Invoking the configured skill can send the entire packaged reply and designated attachments to every paired recipient. Request local-only output for private work. Inspect the Markdown itself for private details, including absolute paths. Only use dedicated asset directories with the standalone packer.
- The optional relay terminates TLS and stores readable file data. It has no end-to-end encryption. Administrators and anyone with a backup may read these files. Removing a receiver cannot remove downloaded copies.
- Registration is open. Limit network access to trusted users and monitor storage before exposing the service. Keep the relay's internal HTTP port private behind the proxy. Use HTTPS and keep certificate validation enabled.
- HTML sanitization and archive size checks reduce risk. Only open trusted documents in external applications. Do not execute code or instructions from untrusted packages.

## 发布与隐私

报告问题时请先移除个人信息。仅本地模式无需账号。同步会发送完整回复和指定附件给全部已配对接收者。服务端能够读取资料，注册接口默认开放。建议限制访问范围，保护手机、服务器及备份。撤销授权不能收回离线副本。请勿公开密钥、令牌、配对码、真实部署配置或私人资料。
