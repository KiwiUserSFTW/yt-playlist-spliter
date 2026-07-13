const { chromium } = require('@playwright/test');

const cdpEndpoint = process.env.CDP_ENDPOINT ?? 'http://127.0.0.1:9222';
const playlistUrl = 'https://music.youtube.com/playlist?list=LM';

async function main() {
  let browser;

  try {
    browser = await chromium.connectOverCDP(cdpEndpoint, {
      noDefaults: true,
      timeout: 10_000,
    });
  } catch (error) {
    throw new Error(
      `Could not connect to Chrome at ${cdpEndpoint}. Run "npm run chrome:automation" first.`,
      { cause: error },
    );
  }

  const context = browser.contexts()[0];
  if (!context) {
    throw new Error('Chrome has no browser context available over CDP.');
  }

  let page = context.pages().find((candidate) => {
    const url = new URL(candidate.url());
    return url.origin === 'https://music.youtube.com'
      && url.pathname === '/playlist'
      && url.searchParams.get('list') === 'LM';
  });

  if (!page) {
    page = context.pages()[0] ?? await context.newPage();
    await page.goto(playlistUrl, { waitUntil: 'domcontentloaded' });
  }

  await page.bringToFront();
  await page.pause();
  await browser.close();
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
