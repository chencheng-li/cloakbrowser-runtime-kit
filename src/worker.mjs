import fs from 'fs';
import os from 'os';
import path from 'path';
import { chromium } from 'playwright-core';

async function getPage(cdpPort, pageUrl) {
  const browser = await chromium.connectOverCDP(`http://127.0.0.1:${cdpPort}`);
  const context = browser.contexts()[0];
  const page = context.pages()[0] || (await context.newPage());
  if (pageUrl) {
    await page.goto(pageUrl, { waitUntil: 'domcontentloaded' });
  }
  return { browser, page };
}

async function runOpen(payload) {
  const { browser, page } = await getPage(payload.cdpPort, payload.url);
  const result = {
    url: page.url(),
    title: await page.title(),
  };
  await browser.close();
  return result;
}

async function runCaptureFullPage(payload) {
  const { browser, page } = await getPage(payload.cdpPort, payload.pageUrl);
  const filename = `${payload.profileId}-${Date.now()}.png`;
  const outPath = path.join(os.tmpdir(), filename);
  await page.screenshot({ path: outPath, fullPage: true });
  await browser.close();
  return { outPath, filename };
}

async function readStdin() {
  const chunks = [];
  for await (const chunk of process.stdin) {
    chunks.push(chunk);
  }
  return Buffer.concat(chunks).toString('utf8');
}

async function main() {
  const payload = JSON.parse(await readStdin());
  let result;
  switch (payload.action) {
    case 'open':
      result = await runOpen(payload);
      break;
    case 'capture-full-page':
      result = await runCaptureFullPage(payload);
      break;
    default:
      throw new Error(`Unsupported worker action: ${payload.action}`);
  }
  process.stdout.write(JSON.stringify(result));
}

main().catch((error) => {
  process.stderr.write(`${error instanceof Error ? error.message : String(error)}\n`);
  process.exit(1);
});

