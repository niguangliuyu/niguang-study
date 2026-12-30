# Contributing

Issues and pull requests in English or Simplified Chinese are welcome. Use synthetic examples and remove all credentials and personal data. Explain how you tested your change.

## Local checks

Use Node.js 24 and a Python 3.12 virtual environment. Activate it before running the following from the repository root.

```sh
npm ci
python -m pip install -r relay/requirements.txt pytest httpx
npm test
python -m pytest -q relay deploy
npm run build
npx playwright install chromium
npx playwright test
```

Playwright starts the built reader on 127.0.0.1 port 4173 and a separate test relay on port 18956. To use an installed Chrome, set `CHROME_CHANNEL=chrome`. The DPAPI test requires Windows. Optional Compose and Caddy integration tests look for `docker-compose.exe` and `caddy/caddy.exe` under `DEPLOYMENT_CHECKS` or `.toolchain/deployment-checks`.

## Localization

Keep UI strings in `src/en.json`, keyed by their Simplified Chinese source. Use `t(key, value)` from `src/i18n.ts` and preserve placeholder numbers such as `{0}`. Do not translate imported content. Check narrow-screen layout at 390 px and switch languages while offline. Android launcher labels live under `android/app/src/main/res/values*`. Python tools use `tr(zh, en)` and `CODEXVIEW_LANG`.

Keep both copies of `pack.py` identical. After editing the packer or file format guides, run `python tools/create_demo.py` to refresh the public samples and toolkit. The generated packages contain creation timestamps.

## Source archives

Review the staged file list before committing. Run `python tools/release.py` to package the latest commit under `release/`. It reads Git objects, so uncommitted edits, local profiles, build output and deployment secrets are excluded unless deliberately committed. Check archive contents before distribution.

欢迎用中文提交问题和改动。请使用模拟资料，标明验证步骤，并检查简体中文、英文界面和离线切换。请勿上传个人数据、真实地址、签名密钥或部署配置。
