# Sync troubleshooting

Check the status in the JSON response. A zero exit code can still indicate an upload failure.
For `local_only` or `upload_failed` keep and link the existing archive. Sign in with the desktop manager if necessary. Generate a fresh one-time pairing code on the receiver when no accounts are paired. Never request credentials in chat or print sender.json. Verify the configured HTTPS endpoint without disabling certificate checks.
For `uploaded` report the count only. Open the receiving app and use Sync now or wait for the next foreground check. Revocation blocks further downloads but cannot erase existing offline copies. For `export_failed` inspect the reported file, size or format problem and preserve the original reply.

# 同步结果与排障

## 状态是脚本的 JSON 字段

| status | 含义 | 最终回复 |
| --- | --- | --- |
| `uploaded` | 服务端确认接收，含 `file_id`、`recipient_count` 和 `recipients` | 报告实际接收账号数量，并给本地包链接。不能据此宣称手机已下载。 |
| `local_only` | 用户指定本地保存，或没有配置/配对 | 给本地包链接；按 `reason` 说明本次没有上传。 |
| `upload_failed` | 文件已制作，但同步请求失败 | 保留并链接 `path`，说明可重传已有文件。原任务照常交付。 |
| `export_failed` | 正文或附件无法打包 | 根据 `reason` 修正一次明确的输入问题；仍失败时诚实说明，不伪造产物。 |

`export_reply.py` 为了保留正常任务交付，可能在 `upload_failed` 时仍返回退出码 0，所以不能只凭退出码判断上传成功。

## 只排查实际报告的问题

- **未配置 / 登录失效**：让用户在“CodexView 电脑管理器”中登录并保存。密码只输入管理器，不索取聊天中的密码或令牌。
- **没有已配对 ID**：手机“同步”页生成一次性配对码，在管理器中添加接收 ID；现有配对有效时不重复要求这一步。
- **网络或证书失败**：说明上传失败并保留本地文件。服务地址既可为域名 HTTPS，也可为公网 IP HTTPS；按管理器配置使用，不硬编码地址，不关闭证书校验。不要直接修改服务器、防火墙或系统 DNS。
- **不支持或缺失的附件**：只处理原任务授权交付的文件。支持图片、HTML、PDF、DOCX/DOC；源码文件不作为附件自动打包。缺少素材时说明具体缺项。
- **文件过大**：展示包上限 50 MB，正文 2 MB。可按用户原任务内容拆分，而不是静默删正文或把它变成摘要。
- **已上传但手机未显示**：手机需要登录已授权的接收账号；打开应用保持前台，等约 15 秒或点击“立即接收资料”。应用暂不提供后台系统推送，也没有供脚本读取的手机已下载回执。

配置保存在系统用户目录，与插件版本缓存分离。Windows 的 `%LOCALAPPDATA%/CodexView/sender.json` 由脚本内部使用，登录凭证受 DPAPI 保护；不要用 `Get-Content` 等把该文件内容送入聊天或展示包。插件升级不需要重新注册账号、重新部署服务或重新配对。

服务端对同一发送账号的同一文件使用 SHA-256 幂等；用户要求重试时可以重新上传同一份文件。撤销 ID 会阻止后续云端下载，已经下载的离线副本无法收回。
