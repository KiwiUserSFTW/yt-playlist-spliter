import { chromium, expect, test } from '@playwright/test';

const CDP_ENDPOINT = process.env.CDP_ENDPOINT ?? 'http://127.0.0.1:9222';
const PLAYLIST_URL = 'https://music.youtube.com/playlist?list=LM';
const TARGET_PLAYLIST = 'playrwright-test';
const CYRILLIC_TEXT = /\p{Script=Cyrillic}/u;
const MAX_TRACKS = Number.parseInt(process.env.MAX_TRACKS ?? '', 10);
const SKIP_TRACKS = Number.parseInt(process.env.SKIP_TRACKS ?? '0', 10);

test('add every Cyrillic track currently in the DOM to the target playlist', async () => {
  test.setTimeout(10 * 60 * 1_000);
  let browser;

  try {
    browser = await chromium.connectOverCDP(CDP_ENDPOINT, {
      noDefaults: true,
      timeout: 10_000,
    });
  } catch (error) {
    throw new Error(
      `Could not connect to Chrome at ${CDP_ENDPOINT}. Run "npm run chrome:automation" first.`,
      { cause: error },
    );
  }

  try {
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
      await page.goto(PLAYLIST_URL, { waitUntil: 'domcontentloaded' });
    }

    await page.bringToFront();
    await page.keyboard.press('Escape');

    const rows = page.locator('ytmusic-responsive-list-item-renderer');
    await expect(rows.first()).toBeVisible({ timeout: 15_000 });

    // Link text covers title, artists and album while excluding localized dates
    // and control labels that would otherwise create false Cyrillic matches.
    const rowTexts = await rows.evaluateAll((items) => items.map((item) =>
      Array.from(item.querySelectorAll('a'))
        .map((link) => link.textContent ?? '')
        .join(' ')
        .replace(/\s+/g, ' ')
        .trim(),
    ));
    const allCyrillicRowIndices = rowTexts
      .map((text, index) => ({ index, text }))
      .filter(({ text }) => CYRILLIC_TEXT.test(text));
    const remainingCyrillicRows = allCyrillicRowIndices.slice(SKIP_TRACKS);
    const cyrillicRowIndices = Number.isFinite(MAX_TRACKS)
      ? remainingCyrillicRows.slice(0, MAX_TRACKS)
      : remainingCyrillicRows;

    console.log(
      `Found ${allCyrillicRowIndices.length} Cyrillic tracks among ${rowTexts.length} DOM rows; processing ${cyrillicRowIndices.length}.`,
    );

    for (const { index, text } of cyrillicRowIndices) {
      console.log(`Processing DOM row ${index + 1}: ${text}`);
      const row = rows.nth(index);
      await row.scrollIntoViewIfNeeded();

      const menuButton = row
        .locator('.menu > yt-button-shape > .ytSpecButtonShapeNextHost')
        .first();
      await expect(menuButton, `Menu button for DOM row ${index + 1}`).toBeVisible();
      console.log(`Opening menu for DOM row ${index + 1}.`);
      await menuButton.evaluate((button: HTMLButtonElement) => button.click());

      const saveToPlaylist = page.getByRole('menuitem', {
        name: 'Зберегти в списку відтворення',
      });
      const savedNotifications = page
        .locator('yt-notification-action-renderer')
        .filter({ hasText: `Збережено в списку відтворення "${TARGET_PLAYLIST}"` });
      const duplicateNotifications = page
        .locator('yt-notification-action-renderer')
        .filter({ hasText: 'Ця композиція вже є в списку відтворення' });
      const savedBefore = await savedNotifications.count();
      const duplicatesBefore = await duplicateNotifications.count();

      await expect(saveToPlaylist).toBeVisible();
      console.log(`Opening playlist picker for DOM row ${index + 1}.`);
      await saveToPlaylist.locator('#navigation-endpoint').click();

      const playlist = page.getByRole('link', {
        name: TARGET_PLAYLIST,
        description: TARGET_PLAYLIST,
        exact: true,
      });
      const closeLatestDuplicate = async () => {
        const duplicateNotification = duplicateNotifications.last();
        const closeButton = duplicateNotification.locator(
          '#close-button button[aria-label="Закрити"], #close-button button[aria-label="Close"]',
        );
        await expect(closeButton, 'Duplicate notification close button').toBeVisible();
        await closeButton.click({ timeout: 10_000 });
        await expect(duplicateNotification.locator('#toast')).toBeHidden();
      };
      const waitForOutcome = async (
        initialSavedCount: number,
        initialDuplicateCount: number,
        allowPicker: boolean,
      ) => expect.poll(async () => {
        if (await duplicateNotifications.count() > initialDuplicateCount) return 'duplicate';
        if (await savedNotifications.count() > initialSavedCount) return 'saved';
        if (allowPicker && await playlist.isVisible().catch(() => false)) return 'picker';
        return 'pending';
      }, {
        message: `Expected the ${TARGET_PLAYLIST} picker, duplicate notification, or save notification`,
        timeout: 10_000,
      }).not.toBe('pending');
      let wasDuplicate = false;

      await waitForOutcome(savedBefore, duplicatesBefore, true);

      if (await playlist.isVisible().catch(() => false)) {
        const savedBeforeSelection = await savedNotifications.count();
        const duplicatesBeforeSelection = await duplicateNotifications.count();
        console.log(`Selecting ${TARGET_PLAYLIST} for DOM row ${index + 1}.`);
        await playlist.click({ timeout: 10_000 });

        await waitForOutcome(savedBeforeSelection, duplicatesBeforeSelection, false);
        if (await duplicateNotifications.count() > duplicatesBeforeSelection) {
          wasDuplicate = true;
          await closeLatestDuplicate();
        }
      } else if (await duplicateNotifications.count() > duplicatesBefore) {
        wasDuplicate = true;
        await closeLatestDuplicate();
      } else {
        console.log(`YouTube Music saved DOM row ${index + 1} directly to ${TARGET_PLAYLIST}.`);
      }

      console.log(
        wasDuplicate
          ? `Skipped duplicate DOM row ${index + 1}: ${text}`
          : `Added DOM row ${index + 1}: ${text}`,
      );
    }

    console.log(`Finished: ${cyrillicRowIndices.length} tracks processed.`);
  } finally {
    await browser.close();
  }
});
