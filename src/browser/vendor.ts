import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import type { BrowserContext } from '@playwright/test';

/** Public CDN scripts with a local, checksum-verified fallback (see vendor/README.md). */
const VENDORED: Array<{ url: string; file: string; sri: string }> = [
  {
    url: 'https://cdnjs.cloudflare.com/ajax/libs/jquery/3.5.1/jquery.min.js',
    file: 'jquery-3.5.1.min.js',
    sri: 'sha256-9/aliU8dGd2tb6OSsuzixeV4y/faTqgFtohetphbbj0=',
  },
];

const cache = new Map<string, Buffer>();
function load(file: string, sri: string): Buffer {
  let body = cache.get(file);
  if (!body) {
    body = fs.readFileSync(path.join(__dirname, '..', '..', 'vendor', file));
    const actual = `sha256-${crypto.createHash('sha256').update(body).digest('base64')}`;
    if (actual !== sri) throw new Error(`vendor/${file} checksum ${actual} does not match ${sri}`);
    cache.set(file, body);
  }
  return body;
}

/**
 * Tries each vendored script's real CDN first; if the request fails or is refused
 * (runner network blocks the CDN), serves the verified local copy instead.
 * `onFallback` is told which URLs needed the fallback, for the run notes.
 */
export async function useVendoredScripts(context: BrowserContext, onFallback?: (url: string) => void): Promise<void> {
  for (const v of VENDORED) {
    const body = load(v.file, v.sri);
    await context.route(v.url, async (route) => {
      try {
        const res = await route.fetch({ timeout: 10_000 });
        if (res.ok()) return route.fulfill({ response: res });
      } catch {
        // fall through to the local copy
      }
      onFallback?.(v.url);
      await route.fulfill({ body, contentType: 'application/javascript; charset=utf-8', headers: { 'access-control-allow-origin': '*' } });
    });
  }
}
