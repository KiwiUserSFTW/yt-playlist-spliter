# YouTube Music session check

The test connects to an existing Chrome session over CDP, checks every track
row currently present in the DOM, and adds rows containing Cyrillic text to the
`playrwright-test` playlist.

## Run

Start a dedicated persistent Chrome session:

```bash
npm run chrome:automation
```

Sign in to YouTube Music in that Chrome window. You may open the playlist
manually; otherwise the test will open it in the same session.

Run the check:

```bash
npm run test:music
```

Skip a number of matching Cyrillic tracks from the start:

```bash
npm run test:music:opt:skip -- 10
```

The original test has its own skip command:

```bash
npm run test:music:skip -- 10
```

Open Playwright Inspector and record actions in the already running Chrome:

```bash
npm run codegen
```

Alternatively, close the automation Chrome first and let Codegen launch a new
browser process with the same persistent profile:

```bash
npm run codegen:closed-profile
```

The defaults can be overridden when Chrome exposes CDP on another endpoint:

```bash
CDP_ENDPOINT=http://127.0.0.1:9333 npm run test:music
```
