# niguang Study

**Keep a Codex reply on your phone, including the parts that disappear when you copy and paste.**

[简体中文](README.zh-CN.md) · [Example package](public/sample.en.codexview) · [File format](docs/FORMAT.en.md) · [Self-hosting](docs/SELF-HOSTING.md)

niguang Study is an offline library for Android and the web. Its companion Codex plugin saves one complete answer as a portable `.codexview` file. You can transfer it yourself or run a small HTTPS relay to send new replies to paired accounts.

<p align="center">
  <img src="docs/images/library.png" width="29%" alt="Compact library with search and folders">
  <img src="docs/images/reader.png" width="29%" alt="Offline article with a diagram and an equation">
  <img src="docs/images/share.png" width="29%" alt="Share a package, PDF or long image">
</p>

## Try the reader

Use Node.js 24 with npm. No account, API key or relay is needed for local reading.

```sh
git clone https://github.com/niguangliuyu/niguang-study.git
cd niguang-study
npm ci
npm run build
npm run preview
```

Open the local URL printed by Vite. Select **Explore a sample**, wait for offline caching to finish, then disconnect and reload. Change the interface in **Reading settings → Language**. System mode follows Chinese locales and falls back to English elsewhere. Switching languages preserves the text, titles, tags and filenames you imported.

- Read Markdown, KaTeX equations, Mermaid diagrams and tables. Preview bundled images, sanitized HTML, PDF and DOCX. Export legacy DOC files to another app.
- Organize replies in expandable folders. Search, favorite, rename and move items along with their saved exports.
- Adjust text, math and image sizes separately. Set page, text and highlight colors, or switch to black and white at night.
- Share an interactive package, an image-based PDF or portrait and landscape images. Very long images may split after confirmation. Matching layouts can be saved and reused. Messaging apps may compress images.

The original package is the portable copy. Back it up before clearing browser data or uninstalling the app. Library folders, preferences and generated exports stay on the device.

## Save your first reply

### With the Codex plugin

Use Python 3.12 and a Codex CLI installation that supports local plugin marketplaces. From the repository root, run these commands, or use [the Windows installer](tools/install-plugin.ps1).

```sh
codex plugin marketplace add . --json
codex plugin add codexview@codexview-local --json
```

Open a new chat and explicitly invoke the skill. Start with a local example.

> $codexview Explain how to calculate average speed with a table and an equation. Save the full answer locally only. Do not upload.

Import the resulting archive in **Library → Import**. After [pairing](docs/SELF-HOSTING.md), invoking the skill without a local-only instruction will attempt to send the package to **all currently paired receivers**. A successful upload confirms server acceptance. The phone checks for new items while the app is open.

The skill runs on the requested task only by default. It does not read chat history. It can include explicitly selected images and documents, but cannot reconstruct missing files or proprietary interactive widgets from plain text. See the [skill instructions](plugin/skills/codexview/SKILL.md).

### Without a plugin

Write a UTF-8 Markdown file named `reply.md`, then run either command from the repository root. Both use only Python's standard library.

```sh
python tools/pack.py reply.md --title "My notes" -o notes.codexview
python plugin/skills/codexview/scripts/export_reply.py reply.md --title "Field notes" --asset sketch.png --output field.codexview --local-only
```

For the second example, supply an existing `sketch.png`. Use `CODEXVIEW_LANG=en` or `zh` to override the system language in Python tools. The desktop manager also offers a language switch for the current session.

## Build for Android

Use JDK 21, Android SDK 36 and Build Tools 36.0.0. Set `JAVA_HOME` and `ANDROID_HOME`. Run `npm ci` once, then run the following from the repository root.

```sh
npm run android:sync
cd android
./gradlew assembleDebug
```

On Windows use `.\gradlew.bat assembleDebug` instead. The debug APK is written to `android/app/build/outputs/apk/debug/app-debug.apk`. Use your own signing key for distribution. Updates require the same application ID and signing key. This repository includes no private keys.

## Project map

| Path | Purpose |
| --- | --- |
| [src](src) | TypeScript reader, IndexedDB library, rendering, export and translations |
| [android](android) | Capacitor shell, orientation and Android session storage |
| [plugin](plugin) | Bilingual Codex skill, exporter and Windows sender |
| [tools](tools) | Standalone packer, sample builder and source archiver |
| [relay](relay) · [deploy](deploy) | Optional FastAPI and SQLite relay with Docker Compose and Caddy |
| [e2e](e2e) | Browser tests, including offline reading and paired delivery |

See [contributing and tests](CONTRIBUTING.md) and [privacy and security](SECURITY.md). This independent project is unaffiliated with OpenAI. CodexView is a project-specific archive format.

## License

Copyright © niguangliuyu. Project code is available under [GPL-3.0-only](LICENSE). Third-party components retain their own licenses.
