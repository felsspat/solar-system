#!/usr/bin/env node
// Screenshot of the viewer in headless Chromium (software WebGL), for checking pictures without a browser:
//   node tools/screenshot.mjs out.png ["#body=earth"] [wait seconds] [js to run before the shot]
// Runs the Vite dev server itself. Needs playwright-core and Playwright's Chromium in ~/.cache/ms-playwright.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { chromium } from 'playwright-core';
import { createServer } from 'vite';

const [out = 'shot.png', hash = '', wait = '6', script = ''] = process.argv.slice(2);
const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const cache = path.join(os.homedir(), '.cache/ms-playwright');
const dir = fs.readdirSync(cache).filter(d => /^chromium-\d+$/.test(d)).sort().pop();
const executablePath = path.join(cache, dir, 'chrome-linux64/chrome');

const server = await createServer({ root, logLevel: 'error', server: { port: 5199, strictPort: false } });
await server.listen();
const url = server.resolvedUrls.local[0];
const browser = await chromium.launch({ executablePath: fs.existsSync(executablePath) ? executablePath : executablePath.replace('linux64', 'linux'),
  args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const page = await browser.newPage({ viewport: { width: 1600, height: 900 } });
page.on('console', m => { if (m.type() === 'error' || m.type() === 'warning') console.log('[page]', m.type(), m.text()); });
page.on('pageerror', e => console.log('[page error]', e.message));
await page.addInitScript(() => localStorage.setItem('lang', 'de'));
await page.goto(url + hash);
await page.waitForTimeout(+wait * 1000);
if (script) {
  await page.evaluate(script);
  await page.waitForTimeout(2500);
}
await page.screenshot({ path: out });
console.log('saved', out);
await browser.close();
await server.close();
