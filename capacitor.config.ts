import type { CapacitorConfig } from '@capacitor/cli';
const config: CapacitorConfig = {
  appId: 'com.codexrestorer.reader', appName: 'niguang Study', webDir: 'dist',
  android: { allowMixedContent: false },
  plugins: { SystemBars: { insetsHandling: 'css', initialViewportFitValueHint: 'cover' } }
};
export default config;
