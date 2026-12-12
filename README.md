<h1><img src="src/web/public/favicon.svg" width="40" height="40" alt="" align="top"> Tastentier</h1>

[![CI](https://github.com/tonobo/tastentier/actions/workflows/ci.yml/badge.svg)](https://github.com/tonobo/tastentier/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)
[![Container image](https://img.shields.io/badge/ghcr.io-tonobo%2Ftastentier-2f6f6a?logo=docker&logoColor=white)](https://github.com/tonobo/tastentier/pkgs/container/tastentier)

**Tastentier is a self-hosted piano learning web app for adult beginners.** It teaches from real sheet music instead
of falling notes, listens to any USB-MIDI keyboard or digital piano through Web MIDI, and grades what you play to
the millisecond. A curriculum for the first year, short adaptive drills and a daily plan that follows your practice
data keep you moving; optionally Claude acts as your teacher, reviews your sessions and steers the plan. The app
speaks German and English. (*Tastentier* is German for "key creature" – the mascot that grows with your progress.)

![The Today page: greeting, the teacher's review of the last session and the plan of the day](docs/images/today-desktop.webp)

## Screenshots

| | |
|---|---|
| **Lessons** explain one thing at a time, with engraved examples and keyboard diagrams.<br><br>![A lesson with a notation example and a keyboard diagram](docs/images/lesson-desktop.webp) | **Learn mode** waits for the right notes – no time pressure, wrong keys are only counted.<br><br>![Practice page in learn mode, cursor halfway through the piece](docs/images/practice-learn-desktop.webp) |
| **Play mode** runs with the metronome and grades every note: perfect, good, ok, early, late, missed, wrong.<br><br>![Result of a run in play mode with coloured notes and statistics](docs/images/practice-result-desktop.webp) | **Your skills** are computed from everything you played in the last four weeks.<br><br>![Progress page with the skill overview](docs/images/progress-desktop.webp) |
| **Five trainers**: note reading with spaced repetition, rhythm, intervals and chords, sight-reading, ear.<br><br>![Overview of the trainers](docs/images/trainers-desktop.webp)<br><br>![Note-reading trainer asking for a key](docs/images/trainer-reading-desktop.webp) | **The teacher** (Claude) reviews sessions, sets directives for the plan and answers questions.<br><br>![Teacher page with chat, directives, notes and feedback](docs/images/teacher-desktop.webp) |

Works on a phone next to the music stand, and in the dark:

<p>
  <img src="docs/images/today-phone.webp" width="24%" alt="Today page on a phone">
  <img src="docs/images/practice-phone.webp" width="24%" alt="Practice page on a phone">
  <img src="docs/images/practice-result-phone.webp" width="24%" alt="Result of a run on a phone">
</p>

![Practice page in dark mode with a minuet](docs/images/practice-dark.webp)

All screenshots are generated from the running app with demo data (`scripts/screenshots-readme.ts`).

## Features

- **Real notation.** Grand staff engraved with VexFlow, a cursor on the note you are expected to play, fingerings,
  chord symbols, dynamics, pedal marks, repeats and voltas. Note names and key highlights are aids that fade out as
  you get better.
- **Any MIDI instrument.** Everything the browser sees through Web MIDI works: digital pianos, stage pianos, MIDI
  keyboards, anything behind a USB-MIDI interface – with or without velocity, with 25 to 88 keys. Hot-plugging,
  sustain pedal, optional sound through MIDI out. Without an instrument, the on-screen keyboard and the computer
  keyboard do the same job.
- **Two ways to practise.** *Learn mode* waits for the right notes. *Play mode* runs with a metronome and judges
  every note against fixed, versioned rules (see [Scoring](#scoring)). Hands separately, bar loops, tempo 40–150%,
  demo playback, history with replay.
- **A curriculum for the first year.** 16 units, 77 lessons and 133 exercises and pieces in five strands – reading,
  rhythm, technique, accompanying with chords, theory – from finding middle C to a Petzold minuet and "Greensleeves". Only public
  domain melodies. A test guarantees that no piece shows a notation element before a lesson has explained it.
- **Five trainers.** Note reading with spaced repetition, tapping rhythms, intervals and chords, sight-reading
  (four fresh bars every day), listening and playing back.
- **An adaptive daily plan.** A learner profile is computed from the recorded practice data (reading, timing per
  hand, hands together, even touch, tempo, retention, recurring problem bars). The plan of the day (15–30 minutes)
  follows it and says *why* for every block. This works without any AI.
- **Optional AI teacher.** With a Claude token the teacher reviews each session, writes a weekly letter, sets
  directives for the plan (focus on a passage, slow down, pause new material), writes small exercises for problem
  spots and answers questions in a chat. It only has tools for your practice data – no shell, no files, no web.
- **Motivation without pressure.** Stars and a tempo ladder per piece, musical milestones, a weekly instead of a
  daily streak, comparison only with yourself – and the Tastentier, which grows with milestones, not minutes.
- **Your own pieces** in a compact text format with live preview.
- **German and English**, switchable per account: interface, all lesson texts, piece titles, plan, feedback, the
  teacher. Note names follow the language (German H/B, English B/B♭).
- **Self-hosted and multi-user.** One container plus PostgreSQL; sign-in with local accounts, a forward-auth
  reverse proxy or OIDC. Every user has their own progress. Light and dark theme, desktop, tablet and phone.

## Quick start

Requirements: Docker with the Compose plugin (2.24 or newer) on Linux x86-64 or ARM64 (or Docker Desktop).

```bash
git clone https://github.com/tonobo/tastentier.git
cd tastentier
cp .env.example .env          # change POSTGRES_PASSWORD; the rest is fine to start with
docker compose up -d          # pulls ghcr.io/tonobo/tastentier and starts app + PostgreSQL
```

Open **<http://localhost:8080>** and create the first account (it becomes the admin). Plug in your keyboard, allow
MIDI access when the browser asks, and pick the device under *Settings*. No keyboard at hand? The on-screen keyboard
and the computer keyboard work everywhere (the home row plays the white keys from C4 to C5, the row above the black
keys; the two leftmost keys of the bottom row shift the octave – `A W S E D F T G Y H U J K` and `Z`/`X` on a US
layout).

To build the image from the checkout instead of pulling it: `docker compose up -d --build`.

Everything else – HTTPS, sign-in options, the teacher's token, backups, updates, Kubernetes – is in
[docs/INSTALL.md](docs/INSTALL.md).

## Requirements

| | |
|---|---|
| **Browser** | A Chromium-based browser (Chrome, Chromium, Edge, Brave, Vivaldi; also Chrome on Android and ChromeOS). Firefox works with restrictions (site permission add-on). Safari and all browsers on iPhone/iPad have no Web MIDI – there only the on-screen keyboard works. |
| **Secure context** | Web MIDI is only available on `http://localhost` or over **HTTPS**. `http://192.168.1.20:8080` loads the page, but the piano never shows up. If the server is not the machine the piano is plugged into, put an HTTPS proxy in front ([INSTALL: HTTPS](docs/INSTALL.md#setting-up-https)). |
| **Instrument** | Any class-compliant USB-MIDI keyboard or digital piano; older instruments through a USB-MIDI interface. 88 keys are not needed – 61 are enough for the first months. |
| **Server** | Docker, 1–2 GB of RAM (the teacher's subprocess needs a few hundred MB while it runs), PostgreSQL 18 (bundled in the compose file). Outbound HTTPS to `api.anthropic.com` only if the teacher is enabled. |

## Configuration

All settings are environment variables; [`.env.example`](.env.example) lists every one with its default. The ones
you are most likely to touch:

| Variable | Purpose |
|---|---|
| `POSTGRES_PASSWORD` | Password of the bundled database (compose). Set before the first start |
| `TASTENTIER_BIND` | Address and port published on the host, default `127.0.0.1:8080` |
| `TASTENTIER_IMAGE` | Image to run, default `ghcr.io/tonobo/tastentier:latest` |
| `AUTH_MODE` | `local` (user name and password, default), `forward` (reverse proxy sets a user header), `oidc` (gateway passes a JWT), `dev` (development only) |
| `ALLOW_SIGNUP` | `1` lets anyone who reaches the page create an account (`local`), default off |
| `CLAUDE_CODE_OAUTH_TOKEN` / `ANTHROPIC_API_KEY` | Access to Claude for the teacher; without either the teacher is off |
| `TEACHER_MODEL`, `TEACHER_MODEL_DEEP` | Models for chat and session reviews, and for the weekly letter and progress check |
| `APP_TIMEZONE` | Time zone used for "usual practice time" in the learner profile |
| `DATABASE_URL`, `PORT` | Only without compose: PostgreSQL connection (required) and port (default `8080`) |

The full reference, including the forward-auth and OIDC variables and the Helm values, is in
[docs/INSTALL.md](docs/INSTALL.md#configuration-reference).

## The AI teacher

The teacher is optional. Without a token the app is complete: the plan, tips and session feedback then come from the
built-in rules and is marked as written automatically from your practice data.

Access to Claude is configured **per instance**, not per user – every account of an instance draws on the same
quota. So each instance brings its own token:

| Situation | Use | Variable |
|---|---|---|
| Your own instance, just for you, with a Claude subscription (Pro/Max) | a subscription token from `claude setup-token` (Claude Code CLI; valid for about a year) | `CLAUDE_CODE_OAUTH_TOKEN` |
| An instance shared by several people (family, a team) | an API key from the Claude Console, billed by usage | `ANTHROPIC_API_KEY` |
| Not yet | nothing | – |

If both are set, the API key wins. A personal subscription token is not meant to be shared between people; whether
it is intended for a self-hosted single-user app at all is something Anthropic's terms decide, not this project –
the API key is the robust route. *Settings* shows which one the teacher runs on, and a rate limit or an expired
token produces a readable message while everything else keeps working.

The teacher runs on the server through the [Claude Agent SDK](https://www.npmjs.com/package/@anthropic-ai/claude-agent-sdk)
with no shell or file tools – only its own tools on your practice data (profile, attempts, reading statistics,
curriculum, plan, directives, notes, feedback) and, in the chat, web search to find explanations and short videos
(`TEACHER_WEB=0` turns that off). Its lasting memory is the notes; chats can be started anew, deleted, and are
compacted when they grow long – all on the *Teacher* page. Details:
[INSTALL: The teacher](docs/INSTALL.md#the-teacher-token-or-api-key).

## Scoring

The rules are fixed and versioned (`src/shared/engine/play.ts`); the server re-scores every play-mode attempt from
the raw MIDI events with the same code.

- Per note: **perfect** (|Δ| ≤ max(40 ms, 1/16 beat)), **good** (≤ max(90 ms, 1/8 beat)), **ok** (≤ max(140 ms,
  20% of a beat)), otherwise **missed**; plus wrong notes (classified: neighbouring key, octave, accidental, other,
  extra note),
  notes released too early, rushing or dragging per hand, evenness of touch.
- **Clean run** = nothing missed, nothing wrong, at least 85% "good" or better. Note lengths count only in the
  exercises that are about them (rests, ties, staccato, legato).
- **Tempo ladder** 60/70/80/90/100% of the target tempo: the next step opens after three clean runs in a row.
- **Stars**: ★ notes learned, ★★ the 80% step completed, ★★★ the ladder completed and clean at 100% on two
  different days.
- Instruments without velocity are detected; dynamics and evenness are then "not measurable" instead of wrong.

## Development

Requirements: Node.js ≥ 24, Docker (for the test database), Chromium.

```bash
npm ci

docker run -d --name tastentier-db -e POSTGRES_PASSWORD=tastentier -e POSTGRES_DB=tastentier \
  -p 127.0.0.1:5432:5432 postgres:18-alpine
export DATABASE_URL=postgres://postgres:tastentier@localhost:5432/tastentier

DEV_USER=dev npm run dev      # server on :8080 (restarts on change), Vite on http://localhost:5173
```

`DEV_USER` signs in a local user without a password – for development only.

| Command | |
|---|---|
| `npm run dev` | Server and Vite dev server with a proxy for `/api` |
| `npm run build` | `dist/web/` (static SPA) and `dist/server/` (esbuild bundle with migrations); start with `npm start` |
| `npm run lint` | Type check (`tsc --noEmit`) |
| `npm test` | Unit tests; the API tests run too when `DATABASE_URL` is set |
| `npm run test:db` | The same against a throwaway PostgreSQL in Docker |
| `npm run test:e2e` | Builds the app and runs the end-to-end tests with Chromium and the MIDI keyboard emulator |
| `npm run emulator -- help` | The MIDI keyboard emulator as a command-line tool |
| `npm run screenshots -- <dir>` | Screenshots of all pages with demo data (also `:phone`, `:tablet`, `:notation`, `:adaptive`) |

### End-to-end tests and the MIDI keyboard emulator

The end-to-end tests drive the system Chromium (`/usr/sbin/chromium`, or `CHROMIUM_PATH`) with `playwright-core`
against the real built server and a real PostgreSQL. The piano is played by `tools/midi-keyboard-emulator.ts` through
the Linux kernel module `snd-virmidi` (`sudo modprobe snd-virmidi`): bytes written to `/dev/snd/midiC<card>D0` show
up as the MIDI input "VirMIDI …" that Chromium offers through Web MIDI. By default the emulator behaves like a common
digital piano (note-on with velocity, note-on with velocity 0 for release, active sensing, sustain as CC64) and can
deliberately play early, late, wrong or not at all; options turn it into a 49-key keyboard without velocity, switch to
real note-off messages, running status or another channel.

```bash
npm run emulator -- info
npm run emulator -- note c4
npm run emulator -- score u4-haenschen --tempo 60 --jitter 10
npm run emulator -- score u2-echo --no-velocity --note-off --keys 49
```

`TEACHER_STUB=1` replaces the model with a deterministic stand-in that runs the same tool loop (used by the E2E
tests, and handy for trying the adaptive flow without a token). A run against the real model costs tokens and only
happens on request: `TEACHER_E2E=1 npm run test:e2e`.

The README images are regenerated with
`npm run build && node scripts/with-postgres.mjs npx tsx scripts/screenshots-readme.ts`.

See [CONTRIBUTING.md](CONTRIBUTING.md) for the workflow and [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) for how
the pieces fit together.

## Your own pieces: the text format

```
titel: Example
takt: 4/4
tonart: C
tempo: 80
R: c'4-1 d' e' f' | g'2 g'2 | <c' e' g'>1 |
L: c1-5 | g,1 | c1 |
A: C:1 | G7:1 | C:1
```

`R:`/`L:` are the hands, `A:` chord symbols. The format grew up in German and uses the same keywords and note names
in both languages: `c d e f g a h` (`h` = B, `b` = B♭), `-is` for sharps (`fis`), `-es` for flats (`es`, `as`);
`c'` is middle C. Durations `1 2 4 8 16`, dots, rests `r`, chords `<c e g>2`, fingering `-1` … `-5`, ties `~`, bar
lines `|` (checked). The complete syntax – dynamics, pedal, lyrics, slurs, articulation, repeats – is in
[docs/ARCHITECTURE.md](docs/ARCHITECTURE.md#text-format).

## Tech stack

- **Frontend:** React 19, Vite, TypeScript, React Router, [VexFlow 5](https://www.vexflow.com/) for engraving,
  Web MIDI and Web Audio; plain CSS with light and dark theme.
- **Backend:** Node.js 24, Fastify 5, PostgreSQL 18 through `postgres`, SQL migrations applied on start, zod for
  validation, `jose` for OIDC.
- **Teacher:** `@anthropic-ai/claude-agent-sdk` with custom in-process tools.
- **Tests:** Vitest; end-to-end with `playwright-core`, system Chromium and a virtual MIDI keyboard.
- **Packaging:** one container image (linux/amd64 and linux/arm64) on ghcr.io, Docker Compose files and a Helm chart
  under [`deploy/`](deploy).

```
Browser (Chromium)                         Server (Node, one process)
┌────────────────────────────────┐         ┌──────────────────────────────────────┐
│ React SPA (Vite)               │  /api   │ Fastify 5                            │
│  Web MIDI ─┐                   │ ──────▶ │  auth: local, proxy header or OIDC   │
│  on-screen / computer keys ────┼▶ bus    │  attempts, progress, SRS, plan       │──▶ PostgreSQL
│  practice engine (real time)   │         │  re-scores play mode from raw events │
│  VexFlow engraving             │  SSE    │  Claude teacher (Agent SDK, only its │──▶ api.anthropic.com
│  Web Audio / MIDI out          │ ◀────── │  own tools on the practice data)     │
└────────────────────────────────┘         └──────────────────────────────────────┘
```

## Project status

Tastentier started as a personal project and is young: expect rough edges, and expect changes to scoring or the
curriculum to reset stars now and then (accounts, settings and teacher notes are kept; database
migrations run automatically). Known limits:

- The app sees keys, not hands. Posture, tension and fingering remain a matter for the checklists in the lessons,
  the conversation with the teacher – and, now and then, a human.
- One voice per hand per staff; polyphony within one hand is simplified.
- No MusicXML import, no offline mode, no grading of pedalling.
- The curriculum covers roughly the first year (to about RCM level 1).
- Web MIDI limits real-instrument use to Chromium-based browsers.

Bug reports and contributions are welcome – see [CONTRIBUTING.md](CONTRIBUTING.md); security issues:
[SECURITY.md](SECURITY.md).

## License

[MIT](LICENSE) © Tastentier contributors. The pieces in the curriculum are public domain melodies in the project's
own arrangements, or written for it; each score names its source.
