# Contributing to Tastentier

Thanks for your interest. Bug reports, ideas, corrections to the lesson material and pull requests
are all welcome.

## Getting started

Requirements: Node.js 24 or newer, Docker (the database tests start a throwaway PostgreSQL), and a
Chromium-based browser for Web MIDI.

```sh
npm ci
# a development database (any PostgreSQL 18 works)
docker run -d --name tastentier-dev-db -e POSTGRES_PASSWORD=dev -e POSTGRES_DB=tastentier \
  -p 127.0.0.1:5432:5432 postgres:18-alpine
export DATABASE_URL=postgres://postgres:dev@127.0.0.1:5432/tastentier
DEV_USER=dev npm run dev        # API on :8080, web client with hot reload on http://localhost:5173
```

`DEV_USER` logs you in without a password and is meant for local development only. Leave it out to
use the normal local accounts. All settings are described in `.env.example`.

## Checks

Run these before you open a pull request; CI runs the same commands.

| Command | What it does |
| --- | --- |
| `npm run lint` | Type check (`tsc --noEmit`) |
| `npm test` | Unit tests (API tests are skipped without `DATABASE_URL`) |
| `npm run test:db` | Unit and API tests against a throwaway PostgreSQL in Docker |
| `npm run build` | Production build of web client and server |
| `npm run test:e2e` | End-to-end tests: built server, PostgreSQL, Chromium, MIDI keyboard emulator |

`scripts/with-postgres.mjs` starts the throwaway database. If `DATABASE_URL` is already set it uses
that database instead and starts nothing.

### End-to-end tests

The E2E suite plays notes into Chromium through the Linux kernel module `snd-virmidi`, so it only
runs on Linux:

```sh
sudo modprobe snd-virmidi
npm run test:e2e
```

Your user needs access to `/dev/snd/*` (usually membership in the `audio` group). The browser is
taken from `CHROMIUM_PATH` (default `/usr/sbin/chromium`). `npm run emulator` starts the same MIDI
keyboard emulator interactively. On GitHub Actions the E2E job is informational
(`continue-on-error`), because hosted runners do not reliably provide the kernel module; run the
suite locally when you change a user-facing flow.

## Pull requests

- Keep changes focused, and add or adjust tests for what you change: unit tests for logic, E2E
  tests where a user-facing flow changes.
- The app is bilingual. Every user-facing string needs a German and an English version (see the
  `*.i18n.ts` files and `src/shared/curriculum`).
- Database changes are new SQL files in `src/server/migrations`, applied in file name order. Never
  edit a migration that has already been released.
- New environment variables must be documented in `.env.example` (a test enforces this).
- Never commit secrets or personal data. Use `example.org` for hosts and obviously fake values in
  test fixtures.

## Licence

By contributing you agree that your contribution is licensed under the [MIT License](LICENSE).
