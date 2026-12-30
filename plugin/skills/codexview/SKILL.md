---
name: codexview
description: Use when explicitly asked to save a complete Codex reply for offline reading or sync it to paired phones with $codexview. 用户启用 CodexView 回复同步、调用 $codexview，或要求将本次最终回复同时保存并发送到已配对手机时使用。正常完成原任务，打包完整回复与支持的附件，并复用电脑管理器的现有登录和配对自动上传。
---

# CodexView reply sync

Use the language of the user's request. The interface language must never determine the language or depth of their answer. Chinese instructions follow below.

Complete the requested task normally. Invoke this workflow once per explicit request. If invoked without a task, acknowledge readiness and use it on the next substantive task in this chat. Continue across turns only if explicitly requested for this chat.

1. Before replying, write the full final answer as UTF-8 Markdown, including the actual headings, emphasis, tables, quotes, links, math (`$...$` and display `$$`) and diagrams. Convert tool-only references into readable source links. Keep the full answer in chat as well.
2. Include only the local images, HTML, PDF or Word files intended and authorized for this reply. Never bundle project trees, credentials, logs, hidden context or unrelated conversations. Keep links to remote or unsupported resources and mention missing assets.
3. Resolve paths relative to this loaded skill. Use a new output filename and repeat `--asset` only for explicit attachments. Set `CODEXVIEW_LANG=en` or `zh` for script messages and the appended attachment heading as appropriate.

   ```sh
   python "<skill>/scripts/export_reply.py" reply.md --title "Field notes" --asset sketch.svg --output notes.codexview
   ```

4. Append `--local-only` whenever the user wants a local copy only. Otherwise this command attempts one upload to the sender's existing paired list. Never add recipients, redeploy the relay, request passwords in chat or include credentials or receiver IDs in output. Without a configured sender or paired accounts, deliver the local copy.
5. Read the JSON status, even on a zero exit code. Report `uploaded` with the recipient count as server acceptance only. For `upload_failed` or `local_only` link the local file and explain why. Report `export_failed` honestly. Keep the receipt and download link separate from the packaged body. Retry an existing file only on request with `python "<skill>/scripts/upload.py" notes.codexview`.

See [package format](references/FORMAT.en.md) and [sync troubleshooting](references/SYNC.md).

# CodexView 回复同步

沿用用户的回答语言。脚本提示与追加的附件标题可通过环境变量 `CODEXVIEW_LANG=zh` 或 `en` 控制。

照常完成用户原本的任务，正常展示完整答复。在最终交付前，额外制作 `.codexview` 并发送到电脑管理器中当前已配对的接收账号。

默认只处理启用时指定的这一次任务。若用户只启动技能而未附具体任务，简短告知已就绪，在本聊天下一条实质性任务的最终答复时执行一次。只有用户明确要求本聊天持续启用，才对之后的任务继续执行。不修改全局指令，不影响其他聊天。

## 正常使用直接复用现有配置

电脑管理器保存的登录会话和服务端配对名单是发送配置的来源。使用本技能自带脚本读取它们，不要求用户再次提供服务器地址、接收 ID、登录密码或配对码，也不重新部署服务器。不要把某台设备的地址、ID 或凭证写进技能、回复或展示包。

脚本路径始终相对于**当前加载的本技能目录**解析，不能引用旧版本插件缓存或某个固定项目路径。

## 在最终回复前

1. 完成原任务后，将准备交付的**完整最终回复主体**写成 UTF-8 Markdown，不用摘要或进度记录替代。保留标题、粗体、引用框、表格和真实链接；数学公式使用 `$...$` 或独立的 `$$...$$`。工具专用引用和交互卡片转为可读文字、说明及可用来源链接，不承诺复刻原应用界面。
2. 收集本次回复实际引用、且用户授权交付的本地图片、HTML、PDF、Word 文件，逐个通过 `--asset` 指定。保留原文件，不遍历并打包整个工作区、源码仓库、配置、密钥、日志、隐藏上下文或其他聊天。不支持的文件仍按原任务要求交付，但不强行塞入展示包。远程图片没有可用本地素材时保留普通链接，并说明它未离线打包。
3. 运行本技能目录的 [scripts/export_reply.py](scripts/export_reply.py)：

   ```text
   python "<本技能目录>/scripts/export_reply.py" "<完整回复.md>" --title "<标题>" --asset "<本地图片或附件路径>" --output "<允许写入的目录/唯一名称.codexview>"
   ```

   `--asset` 可重复，无附件时省略。使用唯一输出文件名，已有文件不能覆盖。脚本会改写指定附件的本地链接，并给尚未链接的附件追加列表。需要格式细节时读取 [references/FORMAT.md](references/FORMAT.md)。
4. 默认执行上述命令即会自动上传。启用技能及管理器保存的配对名单表示授权发送**这一份展示包**给当前已配对账号；不自动添加接收者、改变授权或扩大聊天导出范围。用户要求仅本地保存时加 `--local-only`。
5. 按脚本 JSON 结果交付：`uploaded` 才能说明“已上传到 N 个接收账号”；`local_only` 或 `upload_failed` 则保留本地文件并说明原因；`export_failed` 说明制作失败。正常最终答复照常完整展示，包内正文与之对应；本地下载链接及上传回执放在回复末尾即可。服务器确认不等于手机已经下载，未经手机端确认不能声称已收到。

每个生成包自动上传一次。失败后不循环重发、不重新生成一批同内容文件，也不阻塞原任务的正常答复。用户要求重试时运行 `scripts/upload.py "<已有文件.codexview>"`，重传同一文件。

仅在未配置、会话过期、权限为空、联网或文件校验失败时，读取 [references/SYNC.md](references/SYNC.md) 排查。不要将普通使用变成服务器部署或反复登录教程。
