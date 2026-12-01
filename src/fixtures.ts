import { test as base } from '@playwright/test';
import { SiteConfig } from './config/types';
import { SiteClient } from './http/client';
import { useVendoredScripts } from './browser/vendor';

export interface SiteOptions { site: SiteConfig }

export const test = base.extend<SiteOptions & { client: SiteClient }>({
  site: [undefined as unknown as SiteConfig, { option: true }],
  client: async ({ request, site }, use) => {
    if (!site) throw new Error('Playwright project has no "site" in use{}; projects are built from sites/*.json in playwright.config.ts');
    await use(new SiteClient(request, site));
  },
  // Browser tests get the vendored-script fallback (vendor/README.md).
  context: async ({ context }, use, testInfo) => {
    await useVendoredScripts(context, (url) => noteFallback(testInfo, url));
    await use(context);
  },
});

/** Records once per test that a CDN script came from the local fallback. */
export function noteFallback(testInfo: import('@playwright/test').TestInfo, url: string): void {
  const description = `CDN blocked on this runner; served vendored copy of ${url}`;
  if (!testInfo.annotations.some((a) => a.description === description)) testInfo.annotations.push({ type: 'coverage', description });
}

export { expect } from '@playwright/test';
