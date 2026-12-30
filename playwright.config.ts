import { defineConfig } from '@playwright/test';
export default defineConfig({
  testDir: './e2e', timeout: 45000, workers: 1,
  use: { baseURL: 'http://127.0.0.1:4173', headless: true, locale: "zh-CN", channel: process.env.CHROME_CHANNEL },
  webServer: [
    { command: 'npx vite preview --host 127.0.0.1 --port 4173 --strictPort', url: 'http://127.0.0.1:4173', reuseExistingServer: false },
    { command: 'python -m uvicorn relay.app:app --host 127.0.0.1 --port 18956 --no-access-log', url: 'http://127.0.0.1:18956/health', reuseExistingServer: false, env: { CODEXVIEW_DATA_DIR: '.test-relay-data', CODEXVIEW_CORS_ORIGINS: 'http://127.0.0.1:4173' } }
  ],
});
