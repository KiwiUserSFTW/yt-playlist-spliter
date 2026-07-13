const { spawnSync } = require('node:child_process');

const optimized = process.argv[2] === '--opt';
const skipTracks = process.argv[optimized ? 3 : 2];
const command = optimized ? 'test:music:opt:skip' : 'test:music:skip';

if (!/^\d+$/.test(skipTracks ?? '')) {
  console.error(`Usage: npm run ${command} -- <number-of-tracks>`);
  console.error(`Example: npm run ${command} -- 10`);
  process.exit(1);
}

const playwrightArgs = optimized
  ? ['playwright', 'test', '--config=playwright.opt.config.ts']
  : [
      'playwright',
      'test',
      'tests/music-existing-session.spec.ts',
      '--project=chromium',
      '--workers=1',
    ];

const result = spawnSync(
  process.platform === 'win32' ? 'npx.cmd' : 'npx',
  playwrightArgs,
  {
    env: {
      ...process.env,
      SKIP_TRACKS: skipTracks,
    },
    stdio: 'inherit',
  },
);

if (result.error) {
  throw result.error;
}

process.exit(result.status ?? 1);
