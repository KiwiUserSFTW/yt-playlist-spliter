import {
  chromium,
  expect,
  type Browser,
  type Locator,
  type Page,
  test,
} from '@playwright/test';

const CONFIG = {
  cdpEndpoint: process.env.CDP_ENDPOINT ?? 'http://127.0.0.1:9222',
  playlistName: 'playrwright-test',
  playlistUrl: 'https://music.youtube.com/playlist?list=LM',
  timeout: 10_000,
} as const;

const TEXT = {
  duplicate: 'Ця композиція вже є в списку відтворення',
  saveToPlaylist: 'Зберегти в списку відтворення',
  saved: `Збережено в списку відтворення "${CONFIG.playlistName}"`,
} as const;

const SELECTOR = {
  closeNotification: [
    '#close-button button[aria-label="Закрити"]',
    '#close-button button[aria-label="Close"]',
  ].join(', '),
  menuButton: '.menu > yt-button-shape > .ytSpecButtonShapeNextHost',
  notification: 'yt-notification-action-renderer',
  row: 'ytmusic-responsive-list-item-renderer',
  toast: '#toast',
} as const;

const CYRILLIC = /\p{Script=Cyrillic}/u;
const SKIP_TRACKS = readNonNegativeInteger('SKIP_TRACKS') ?? 0;
const MAX_TRACKS = readNonNegativeInteger('MAX_TRACKS');

type Outcome = 'duplicate' | 'picker' | 'saved';
type PendingOutcome = Outcome | 'pending';
type NotificationCounts = Readonly<{ duplicate: number; saved: number }>;
type Track = Readonly<{ index: number; text: string }>;

function readNonNegativeInteger(name: string): number | undefined {
  const value = Number(process.env[name]);
  return Number.isInteger(value) && value >= 0 ? value : undefined;
}

async function connectToPlaylist(): Promise<{ browser: Browser; page: Page }> {
  let browser: Browser;

  try {
    browser = await chromium.connectOverCDP(CONFIG.cdpEndpoint, {
      noDefaults: true,
      timeout: CONFIG.timeout,
    });
  } catch (cause) {
    throw new Error(
      `Could not connect to Chrome at ${CONFIG.cdpEndpoint}. Run "npm run chrome:automation" first.`,
      { cause },
    );
  }

  const context = browser.contexts()[0];
  if (!context) {
    await browser.close();
    throw new Error('Chrome has no browser context available over CDP.');
  }

  const existingPage = context.pages().find((candidate) =>
    candidate.url().startsWith(CONFIG.playlistUrl),
  );
  const page = existingPage ?? context.pages()[0] ?? await context.newPage();

  if (!existingPage) {
    await page.goto(CONFIG.playlistUrl, { waitUntil: 'domcontentloaded' });
  }

  return { browser, page };
}

async function collectTracks(rows: Locator): Promise<Track[]> {
  return rows.evaluateAll((elements) => elements.map((element, index) => ({
    index,
    text: Array.from(element.querySelectorAll('a'))
      .map(({ textContent }) => textContent ?? '')
      .join(' ')
      .replace(/\s+/g, ' ')
      .trim(),
  })));
}

function applyLimits(tracks: Track[]): Track[] {
  const end = MAX_TRACKS === undefined ? undefined : SKIP_TRACKS + MAX_TRACKS;
  return tracks.slice(SKIP_TRACKS, end);
}

function createOutcomeMonitor(page: Page, playlistOption: Locator) {
  const notifications = page.locator(SELECTOR.notification);
  const savedNotifications = notifications.filter({ hasText: TEXT.saved });
  const duplicateNotifications = notifications.filter({ hasText: TEXT.duplicate });

  async function snapshot(): Promise<NotificationCounts> {
    const [saved, duplicate] = await Promise.all([
      savedNotifications.count(),
      duplicateNotifications.count(),
    ]);
    return { duplicate, saved };
  }

  async function detect(
    before: NotificationCounts,
    allowPicker: boolean,
  ): Promise<PendingOutcome> {
    const [saved, duplicate, pickerVisible] = await Promise.all([
      savedNotifications.count(),
      duplicateNotifications.count(),
      allowPicker ? playlistOption.isVisible().catch(() => false) : false,
    ]);

    if (duplicate > before.duplicate) return 'duplicate';
    if (saved > before.saved) return 'saved';
    if (pickerVisible) return 'picker';
    return 'pending';
  }

  async function waitForOutcome(
    before: NotificationCounts,
    allowPicker: boolean,
  ): Promise<Outcome> {
    let outcome: PendingOutcome = 'pending';

    await expect.poll(async () => {
      outcome = await detect(before, allowPicker);
      return outcome;
    }, {
      intervals: [100, 200, 500],
      message: `Expected ${CONFIG.playlistName} picker or notification`,
      timeout: CONFIG.timeout,
    }).not.toBe('pending');

    return outcome as Outcome;
  }

  async function closeLatestDuplicate(): Promise<void> {
    const notification = duplicateNotifications.last();
    await notification.locator(SELECTOR.closeNotification).click({
      timeout: CONFIG.timeout,
    });
    await expect(notification.locator(SELECTOR.toast)).toBeHidden();
  }

  return { closeLatestDuplicate, snapshot, waitForOutcome };
}

async function processTrack(
  row: Locator,
  saveAction: Locator,
  playlistOption: Locator,
  monitor: ReturnType<typeof createOutcomeMonitor>,
): Promise<Exclude<Outcome, 'picker'>> {
  await row.scrollIntoViewIfNeeded();
  await row
    .locator(SELECTOR.menuButton)
    .first()
    .evaluate((button: HTMLButtonElement) => button.click());

  const beforeSave = await monitor.snapshot();
  await expect(saveAction).toBeVisible();
  await saveAction.locator('#navigation-endpoint').click();

  let outcome = await monitor.waitForOutcome(beforeSave, true);
  if (outcome === 'picker') {
    const beforeSelection = await monitor.snapshot();
    await playlistOption.click({ timeout: CONFIG.timeout });
    outcome = await monitor.waitForOutcome(beforeSelection, false);
  }

  if (outcome === 'picker') {
    throw new Error('Playlist picker remained open after selecting the target playlist.');
  }
  if (outcome === 'duplicate') await monitor.closeLatestDuplicate();

  return outcome;
}

test('add every Cyrillic track currently in the DOM to the target playlist', async () => {
  test.setTimeout(10 * 60_000);
  const { browser, page } = await connectToPlaylist();

  try {
    await page.bringToFront();
    await page.keyboard.press('Escape');

    const rows = page.locator(SELECTOR.row);
    await expect(rows.first()).toBeVisible({ timeout: 15_000 });

    const allTracks = await collectTracks(rows);
    const matchingTracks = allTracks.filter(({ text }) => CYRILLIC.test(text));
    const tracks = applyLimits(matchingTracks);

    console.log(
      `Found ${matchingTracks.length} Cyrillic tracks among ${allTracks.length} DOM rows; processing ${tracks.length}.`,
    );

    const saveAction = page.getByRole('menuitem', { name: TEXT.saveToPlaylist });
    const playlistOption = page.getByRole('link', {
      name: CONFIG.playlistName,
      description: CONFIG.playlistName,
      exact: true,
    });
    const monitor = createOutcomeMonitor(page, playlistOption);

    for (const track of tracks) {
      const outcome = await processTrack(
        rows.nth(track.index),
        saveAction,
        playlistOption,
        monitor,
      );
      const status = outcome === 'duplicate' ? 'Skipped duplicate' : 'Added';
      console.log(`${status} DOM row ${track.index + 1}: ${track.text}`);
    }

    console.log(`Finished: ${tracks.length} tracks processed.`);
  } finally {
    await browser.close();
  }
});
