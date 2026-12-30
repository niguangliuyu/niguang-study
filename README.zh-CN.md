# niguang 的随身书房

[English](README.md) · [中文示例](public/demo.codexview) · [文件格式](docs/FORMAT.md) · [自建同步服务](docs/DEPLOYMENT-OPTIONS.md)

从 Codex 复制到手机时，公式、图片和附件很容易丢失。配套插件把一条完整回复保存为 `.codexview` 文件。你可以直接传给手机，用安卓应用或网页版离线阅读，也可以自建服务，自动发送给已配对的接收账号。

## 先试试阅读器

在电脑安装 Node.js 24 和 npm，然后运行以下命令。本地阅读不需要登录或配置服务器。

```sh
git clone https://github.com/niguangliuyu/niguang-study.git
cd niguang-study
npm ci
npm run build
npm run preview
```

打开终端给出的本机网址，点击「体验示例资料」。等离线缓存完成后，可以断网刷新。首页和阅读页的「阅读设置 → 界面语言」都可以切换简体中文、英文或跟随系统。导入的资料、标签和文件名保留原文。

- 阅读 Markdown、公式、流程图和宽表格。支持预览图片、静态 HTML、PDF 和 DOCX。旧版 DOC 可导出给其他应用打开。
- 使用可展开的多层文件夹、收藏和搜索管理资料。移动资料时，保存的长图和 PDF 一起移动。
- 单独设置正文、公式、图片大小，以及字色、底色和引用框配色。夜间模式使用黑底白字。
- 可以分享原始展示包、图片型 PDF、竖版或横版长图。超长图片分段前会提示。开启「保存生成的分享文件」后，相同排版可直接复用。部分聊天软件会压缩图片。

清理浏览器数据或卸载前，请把重要资料导出为展示包。文件夹结构、阅读设置和生成的分享版本保存在本机。

## 用 Codex 插件保存回答

需要 Python 3.12 和支持本地插件市场的 Codex CLI。在仓库根目录运行下列命令，Windows 也可以使用 [安装脚本](tools/install-plugin.ps1)。

```sh
codex plugin marketplace add . --json
codex plugin add codexview@codexview-local --json
```

新建聊天，第一次可以用这个例子。

> $codexview 请用表格和公式讲解如何计算平均速度，把完整回答仅保存在本地，不上传。

在手机「资料库 → 导入」中选择生成的文件。插件默认只处理指定任务。配置好[账号与配对](docs/NETWORK.md)后，启用技能且没有指定仅本地时，会尝试发送到**当前全部已配对的接收账号**。上传成功表示服务器已接收，手机需打开应用进行同步。

插件不会读取私人对话历史。只有明确选定的支持文件才会随包交付。仅凭纯文本无法恢复缺失的图片、附件或原应用的互动组件。详见[技能说明](plugin/skills/codexview/SKILL.md)。

## 不安装插件也能打包

将正文保存为 UTF-8 编码的 `reply.md`。以下命令只使用 Python 标准库。

```sh
python tools/pack.py reply.md --title "学习笔记" -o notes.codexview
```

如有附件，在专用目录 `assets` 放入文件，正文使用相对路径，并在命令末尾加 `--assets assets`。打包前确认目录中只有准备交付的附件。Python 工具默认使用系统语言，可通过环境变量 `CODEXVIEW_LANG=zh` 或 `en` 指定。电脑管理器也可在本次运行中切换语言。

## 构建安卓应用

准备 JDK 21、Android SDK 36、Build Tools 36.0.0，并设置 `JAVA_HOME` 和 `ANDROID_HOME`。首次先执行 `npm ci`。在项目根目录使用 PowerShell 运行以下命令。

```powershell
npm run android:sync
Set-Location android
.\gradlew.bat assembleDebug
```

生成文件位于 `android/app/build/outputs/apk/debug/app-debug.apk`。正式发布请自行签名。覆盖安装需要匹配原应用包名和签名，仓库不含私人签名密钥。

## 代码与许可

[src](src) 是阅读器，[android](android) 是安卓外壳，[plugin](plugin) 包含技能、打包器和 Windows 发送管理器，[relay](relay) 与 [deploy](deploy) 提供可选的同步服务。另见[测试说明](CONTRIBUTING.md)和[隐私说明](SECURITY.md)。

本项目为独立开发的工具，与 OpenAI 无隶属关系。CodexView 是本项目自定义的包格式。项目代码使用 [GPL-3.0-only](LICENSE) 许可，第三方组件保留各自许可。
