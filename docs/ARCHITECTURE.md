# Tastentier – architecture and design

This document describes how Tastentier is built and why: the stack, sign-in, the MIDI layer, the score model and its
text format, the practice engine and its scoring rules, the curriculum, the daily plan, the Claude teacher and the
adaptive layer. Operating the app is covered in [INSTALL.md](INSTALL.md), a short overview in the
[README](../README.md).

## Goals

Tastentier is a piano learning web app for adult beginners with no prior musical knowledge. It aims to be a serious
companion on the way to actually making music – reading notation, rhythm, technique, accompanying with chords,
theory – not a toy. Gamification keeps spirits up but is not the core; the motto is "clean rather than a lot".

- **Languages:** the interface and all texts exist in **German and English**, switchable in the settings
  ("Sprache / Language") and on the sign-in page, stored per account (`settings.language`). First visit: the
  browser's language, otherwise English. German is the reference language: every text has its reviewed version
  there, English uses the same keys (`defineMessages`, `src/shared/i18n/core.ts`; curriculum: `en` fields, read
  through `localized(x, lang)`). Note names follow the language (German: H instead of B, B = B♭) unless they were
  changed explicitly. Texts of the server (plan, learner profile, milestones, error messages, feedback) are written
  in the language of the account, otherwise according to `Accept-Language`; the teacher writes in the learner's
  language. Stored texts stay in the language they were written in; only an untouched daily plan is rewritten when
  the language changes. Deliberately German in both languages: note names and keywords of the text format, internal
  identifiers and routes (`/ueben`, `/lernpfad`, trainer kinds), and the original titles of German songs next to the
  English title. Tests: `tests/support/german.ts` detects German words; the English end-to-end tests use it to check
  every page as a whole. Code, identifiers, comments and commits are English.
- **Instrument:** any digital piano or MIDI keyboard through Web MIDI (USB-MIDI or a MIDI interface); nothing is
  tailored to a particular model. Everything must also be usable and testable without a piano, see
  [Virtual piano](#midi-layer-browser).
- **Deployment:** self-hosted – Docker Compose on one machine or Helm on Kubernetes. Sign-in by OIDC JWT behind a
  gateway, forward auth behind a reverse proxy, or locally with user name and password (`AUTH_MODE`). People use
  several devices, so all state lives on the server in PostgreSQL.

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

**Real time in the browser, truth on the server.** The engine runs in the browser and uses the `timeStamp` of the
MIDI events. Every attempt goes to the server with the **raw event log**; the server scores play-mode attempts again
with the same code and keeps the tempo ladder, stars, milestones, streak and plan. Every device shows the same state.

## Stack

- One npm package (no monorepo tooling), Node ≥ 24, TypeScript strict, ESM.

  | Path | Content |
  |---|---|
  | `src/shared/` | Framework-free core: score model, text parser, layout, engines (`engine/wait.ts`, `engine/play.ts`), tempo ladder, SRS, streak, plan generator, milestones, learner profile (`learner/`), curriculum (`curriculum/`), i18n |
  | `src/server/` | Fastify app, migrations (`migrations/*.sql`), data access (`store.ts`), auth, adaptive layer (`adaptive.ts`), teacher (`teacher/tools.ts`, `agent.ts`, `prompt.ts`, `routes.ts`, `jobs.ts`, `stub.ts`), CLI (`cli.ts`) |
  | `src/web/` | React SPA: pages, score view (`components/ScoreView.tsx`), keyboard, MIDI layer (`midi/`), sound (`audio/`) |
  | `tools/midi-keyboard-emulator.ts` | Configurable MIDI keyboard emulator on `snd-virmidi` (library and CLI) |
  | `tests/` | Unit tests, API tests against PostgreSQL, end-to-end tests with the emulator |
  | `deploy/` | Compose examples and the Helm chart |

- **Frontend:** Vite + React 19 + TypeScript, React Router. No UI framework; plain CSS of its own (CSS variables,
  light/dark through `prefers-color-scheme`), calm and readable on a laptop on the music stand. Engraving with
  **VexFlow 5** (MIT).
- **Backend:** Node + **Fastify 5**, PostgreSQL through `postgres` (porsager), SQL migrations as numbered `.sql`
  files that run automatically on start (a small migrations table of its own, `schema_migrations`).
- **Claude teacher:** `@anthropic-ai/claude-agent-sdk` (TypeScript), see [below](#claude-teacher).
- **Tests:** Vitest (unit tests for engine, scoring, SRS, streak, parser; API tests against a real PostgreSQL when
  `DATABASE_URL` is set, skipped otherwise); end-to-end tests with `playwright-core`, the system Chromium and the
  MIDI keyboard emulator. Lint: `tsc --noEmit`.
- **Build layout** (the Dockerfile and the Helm chart depend on it):
  - `npm run build` → `dist/web/` (static SPA) and `dist/server/index.js` (bundled with esbuild, npm packages stay
    external; runnable with `node dist/server/index.js`), migrations copied to `dist/server/migrations/`. At run
    time the `dependencies` are needed (`npm ci --omit=dev`).
  - The server listens on `PORT` (default 8080) and serves the SPA (history fallback to `index.html`) and `/api/*`,
    plus `GET /healthz` (process alive) and `GET /readyz` (database reachable).
  - `npm run dev` starts Vite and the server with a proxy for local development.
- **Environment:** `DATABASE_URL` (required), `PORT`, `AUTH_MODE` and its companions, the teacher's token and
  limits, `LOG_LEVEL` – the full list is the [configuration reference](INSTALL.md#configuration-reference).
- **Quality rules:** extensive unit tests for engine, parser, scoring, SRS, streak and plan generator. API:
  validation with zod, errors as JSON, no stack traces to the outside. The container runs as non-root and writes
  nothing but `/tmp` (`HOME=/tmp` for the Agent SDK).

## Users and authentication

`AUTH_MODE` selects the sign-in method (`src/server/authRoutes.ts` wires it up as an `onRequest` hook for `/api/*`).
Without it, backwards compatible: `oidc` when `OIDC_ISSUER` is set; `dev` when `DEV_USER` or `AUTH_INSECURE_DEV=1`
is set; otherwise `local`. Never an open instance by accident.

- **`oidc`**: a gateway passes on `Authorization: Bearer <JWT>`. The header alone must not be trusted (nothing
  guarantees that only the gateway can reach the pod), so the JWT is verified with `jose` – keys through
  `createRemoteJWKSet` from the `jwks_uri` of the issuer's discovery document
  (`/.well-known/openid-configuration`); signature, `iss`, `exp` and the audience are checked (`OIDC_AUDIENCE`,
  default `gateway-oidc`; empty or `*` switches the audience check off). Unsigned tokens, `AUTH_INSECURE_DEV` and
  `DEV_USER` have no effect then. User ID = `sub` of the JWT. Display name from `preferred_username`/`name`/`email`
  if present.
- **`forward`**: a reverse proxy authenticates and sets headers (`FORWARD_AUTH_USER_HEADER`, default
  `X-authentik-username`; `FORWARD_AUTH_NAME_HEADER`, `FORWARD_AUTH_EMAIL_HEADER`). Only the TCP peer is believed
  (`req.socket.remoteAddress`, IPv4-mapped IPv6 is treated as IPv4), and only if it is in
  `FORWARD_AUTH_TRUSTED_PROXIES` (required, IPs/CIDRs; the server does not start without it). Other peers, a missing
  or a duplicated header: 401. User ID = `fwd:<user name>`. `FORWARD_AUTH_LOGOUT_URL` (optional) is the target of
  "Sign out".
- **`local`**: user name + password. Tables `local_users` and `local_sessions` (migration `007_local_auth.sql`).
  Password hash scrypt (`node:crypto`, N=2^15, r=8, p=3, compared with `timingSafeEqual`). Session = random token
  (32 bytes) in the cookie `tastentier_session` (`HttpOnly`, `SameSite=Lax`, `Secure` with HTTPS /
  `X-Forwarded-Proto: https` or `COOKIE_SECURE`), in the database only its SHA-256; sliding expiry after 30 days
  (`SESSION_TTL_DAYS`, extended at most hourly). Signing out deletes the session, a password change deletes all
  other sessions of the account. Login throttle in memory: 5 failed attempts per peer address + user name in
  15 minutes → 429. First start without accounts: a one-time setup "Create the first account" (becomes an admin
  account; check and creation happen under an advisory lock, so even with concurrent requests there is exactly one
  winner) or `LOCAL_ADMIN_USER` + `LOCAL_ADMIN_PASSWORD`. `ALLOW_SIGNUP=1` allows self-registration. Admin accounts
  manage users in the settings; the last admin account can be neither deleted nor demoted. CLI:
  `node dist/server/cli.js user add|passwd|list|delete`. User ID = `local:<uuid>`.
- **`dev`**: unsigned/unverified JWTs with `AUTH_INSECURE_DEV=1` (tests); `DEV_USER` provides a user without any
  token for local development. Without either: 401 for every API request.
- **CSRF** (every mode except `dev`: the browser sends the credentials by itself, in `oidc` mode the gateway's
  session cookie): requests other than GET/HEAD/OPTIONS need `Content-Type: application/json` or the header
  `X-Requested-With` (the SPA always sends it) and must not carry `Sec-Fetch-Site: cross-site` or `same-site`;
  otherwise 403.
- **Security headers** on every answer: a Content-Security-Policy (`default-src 'self'`, no foreign scripts, images
  also from `data:`, `blob:` and the YouTube thumbnail hosts, `frame-ancestors 'none'`), `X-Frame-Options: DENY`,
  `X-Content-Type-Options: nosniff`, `Referrer-Policy: strict-origin-when-cross-origin`.
- **Endpoints**: `GET /api/auth/info` (public) → `{ mode, user | null, needsSetup, allowSignup, logoutUrl | null }`
  with `user = { id, name, username | null, isAdmin }`. Only in `local` mode: `POST /api/auth/login`, `/setup`,
  `/signup`, `/logout` (public), `PUT /api/auth/password` (own password), and for admin accounts
  `GET/POST /api/auth/users`, `PUT /api/auth/users/:id` (`isAdmin`), `PUT /api/auth/users/:id/password`,
  `DELETE /api/auth/users/:id`.
- **Web**: `AuthGate` (`src/web/auth.tsx`) asks `/api/auth/info`. `local` mode without a session → sign-in, setup or
  sign-up page (without the app navigation); a 401 in the middle of a session leads there as well. Other modes: the
  notice "Not signed in – please sign in through the portal". *Settings → Account*: sign out, change password, user
  management.
- The greeting uses the setting `name`; if it is empty, the display name of the sign-in (user name in `local` mode,
  name header in `forward` mode).
- Every user has their own data (a `user_id` column everywhere).
- `/healthz` and `/readyz` are reachable without a token.

## MIDI layer (browser)

- Web MIDI (`navigator.requestMIDIAccess({sysex:false})`), device selection, hot-plugging (`onstatechange`), the
  last selection is remembered under the device name (localStorage). "Automatic" = all inputs except "Midi
  Through"; no manufacturer or model is preferred.
- Input is normalised (device independent): note-off `0x8n` and note-on with velocity 0 both mean release, all
  channels, running status and several messages per packet (`MidiStreamParser`), active sensing (0xFE) and clock are
  dropped, sustain CC64 (≥ 64 = on), CC66/67 are recorded.
- **Instrument profile** in the settings (`instrumentLow`/`instrumentHigh`, `velocityMode`, `velocityDetected`):
  the range (number of keys, or measured by pressing the lowest and highest key) for the on-screen keyboard and
  range hints; velocity sensitivity is detected from the played data (16 notes with the same value → "fixed", three
  different values → "present") and can be overridden. Without velocity, dynamics and evenness are "not measurable"
  instead of wrong.
- Event timestamps: `event.timeStamp` (the `performance.now` time base).
- Output: notes/metronome optionally through MIDI out to the piano (channel selectable); otherwise Web Audio (a
  short click for the metronome, a simple synth for demo playback).
- **Latency calibration**: the user taps along with 16 metronome clicks; the median offset is stored and subtracted
  when scoring.
- **Virtual piano**: an on-screen keyboard (mouse/touch) and the computer keyboard (physical key positions: on a US
  layout A W S E D F T G Y H U J K for C4–C5, Z/X shift the octave, P held = sustain pedal, sent as CC 64) produce the same events as MIDI. Always
  available, and required for tests without a piano. A hint is shown when Web MIDI is missing (Firefox needs a site
  permission add-on; Chromium is recommended).
- **Piano navigation** (`web/pianoNav/`, setting `pianoNav`, default on): the two lowest white keys of the instrument
  pressed together (A0+H0 on 88 keys; H7+C8 when the piece on screen reaches into A0–H1) open a command mode with an
  overlay at the bottom. Any C = the page's main action, D/E = a second and third action where the page has one
  (Practice: "Show me", learn ⇄ play; the rhythm trainer: same pattern again), F = hint mode, G = a go menu (C…H = the
  seven nav entries), A = back, H = Today, Cis/Dis = move a focus ring. Esc, the chord again or 10 s close it. The state
  machine (`machine.ts`) is the bus interceptor (`bus.intercept`): it only looks at notes from MIDI, holds a leader key
  back for 150 ms to see whether the chord comes (then hands it on with its original time stamp), and swallows the
  chord and every command key with their note-offs, so they never reach a run or a trainer.
  - **Hint mode** (F, `hints.ts`): every visible, enabled, uncovered button and link in `<main>` and the nav gets a
    label in reading order: the white keys c¹…h¹, then c²…h² (in the learner's naming); with more than 14 targets the
    top keys become prefixes of two-key labels (Vimium style, no label is the start of another). Playing a label
    clicks its target; Cis/Dis page when one page (14 × 14) is not enough; an A that labels nothing, Esc or the
    timeout leave it.
  - **Runs**: during a practice run, "Listen" and "Show me" the commands are locked, but the leader keys are
    swallowed at once (they never count as notes) and holding both for 600 ms aborts the run (`usePianoNavLock(active,
    abort)`). That abort discards: no attempt is posted. (The cancel button keeps its meaning: a learn run with notes
    is saved as unfinished.) When the piece uses a leader key, nothing is swallowed and the abort is off for it. Timed
    runs in the trainers and the range learning in Settings lock without an abort and claim nothing.
  - Pages declare their actions with `usePianoActions({ main, keyD, keyE, back })`: Practice, Path (the next lesson),
    the trainer hub (the recommended trainer), each trainer (start, next, another round; nothing while a question is
    asked), Pieces (the challenge or the next lesson's piece), Progress (the piece played last); Teacher and Settings
    declare none. Without a declaration the first `.btn.primary` (or `[data-piano-main]`) in `<main>` is used.
  - "Any key = next" (400 ms settle, only a key pressed after the answer): the interval and ear trainers after an
    answer, the rhythm and sight-reading trainers after a result. There it only shows the next pattern or line and
    never starts the counted try or the pass.

## Score model

A compact format of its own instead of MusicXML (MusicXML import is "later"):

```ts
type Hand = 'R' | 'L';
interface ScoreNote { pitch: number /*MIDI*/; start: number /*beats from 0*/; dur: number /*beats*/;
  hand: Hand; finger?: 1|2|3|4|5; tie?: boolean; acc?: -1|1; art?: 'staccato'|'accent'|'tenuto'; fermata?: boolean }
interface Score { id: string; title: string; composer?: string; license?: string;
  timeSig: [number, number]; keySig: number /*-7..7 accidentals*/; tempo: number /*suggested BPM*/;
  clefs: { R: 'treble'|'bass'; L: 'treble'|'bass' }; notes: ScoreNote[]; chords?: {start:number; symbol:string}[];
  lyrics?: {start:number; text:string}[] }
```

Further fields: `Score.slurs`, `Score.hairpins`, `Score.pedals`, `Score.dynamics`, `Score.repeats`,
`Score.durationCounts?` (an exercise whose subject is note length – see [Practice engine](#practice-engine)),
`Score.fermataCounts?` (an exercise whose subject is the fermata).

### Text format

A small **text parser** makes writing exercises convenient (LilyPond-like). The format uses German keywords and
German note names in both languages.

```
titel: Example
takt: 4/4
tonart: C
tempo: 80
R: c'4-1 d' e' f' | g'2 g'2 | <c' e' g'>1 |
L: c1-5 | g,1 | c1 |
A: C:1 | G7:1 | C:1
```

Header lines (optional, before the voices): `titel:` (title), `komponist:` (composer), `takt: 3/4` (time
signature), `tonart: G` (key; also `-7..7` or `a-Moll` for A minor), `tempo: 80`, `auftakt: 1` (pickup, length in
quarter notes), `lizenz:` (licence/source), `schluessel: treble/bass` (clefs).

Voices start with a letter and a colon and may occur several times (continuation):

| Line | Content | Example |
|---|---|---|
| `R:` / `L:` | Notes of the right / left hand | `R: c'4-1 d' e' f' \| g'2 g' \|` |
| `A:` | Chord symbols `symbol:duration`, English roots (`Bb`, `F#m`), `_` = nothing | `A: C:1 \| G7:2 C:2` |
| `D:` | Dynamics `pp p mp mf f ff`, hairpins `cresc:duration` and `dim:duration` (also `decresc`), `_` = nothing | `D: p:1 \| cresc:1 \| f:2 dim:2` |
| `P:` | Pedal: `ped:duration` = hold the pedal that long, `_:duration` = no pedal | `P: ped:1 \| _:2 ped:2` |
| `T:` | Text under the notes `word:duration`, `_` inside the word = space, `_:duration` = nothing | `T: Viertel:4 lang_halten:2.` |

Notes: German names `c d e f g a h` (`h` = B), `b` = B♭, `-is` = sharp (`fis` = F♯), `-es` = flat (`es` = E♭,
`as` = A♭). Octaves are absolute: `c,` = C2, `c` = C3, `c'` = C4 (middle C), `c''` = C5. Durations
`1 2 4 8 16 32`, dotted `4.`; without a duration the previous one applies. `r` = rest, `<c e g>2` = chord
(fingering per note: `<c-5 e-3 g-1>`), `|` = bar line (checked). The **enharmonic spelling is preserved**: `dis'` is
engraved and named as D♯, `es'` as E♭ (`ScoreNote.acc`). Displays use it everywhere
(`pitchClassName/noteName(pitch, naming, keySig, acc)`, `accIn(score, pitch)` for played notes).

Suffixes after the duration, in any order:

| Sign | Meaning |
|---|---|
| `-1` … `-5` | Fingering |
| `~` | Tie to the next note of the same pitch |
| `-.` | Staccato (dot at the note head; the expected length in play mode is halved, `STACCATO_RATIO`) |
| `->` | Accent |
| `--` | Tenuto |
| `-^` | Fermata |
| `(` … `)` | Slur: `(` after the first, `)` after the last note: `c'4( d' e' f')` |

Repeats and voltas (to be set identically in every voice; writing them in one is enough): `|:` start of a repeat,
`:|` end, `:|:` both; `[1` and `[2` at the beginning of a bar open volta 1 and 2. Volta 1 reaches to the `:|`,
volta 2 one bar or to `]`. Without `|:` the repeat goes back to the beginning (with a pickup: to the first full bar;
the pickup itself is never repeated).

```
R: |: c'4 d' e' f' | [1 g'2 e'2 :| [2 g'2 c'2 |
L: |: c1           | [1 g1      :| [2 <c e g>1 |
```

**Important for everything that computes with a `Score`:** `Score.notes` (and `chords`, `dynamics`, `slurs`,
`hairpins`, `pedals`, `lyrics`) always contain the **played, written-out** sequence – engine, tempo ladder, bar
selection and stored results work on linear time, bar numbers are played bars. `Score.repeats` (`order`, `starts`,
`ends`, `voltas`) describes the written score; `writtenForm(score)` from `shared/repeats.ts` folds it back
(`ScoreView` does that itself), `writtenMeasureNumber(score, playedBar)` gives the printed bar number.

Computation and storage use played bars (bar selection, `from_measure`/`to_measure`, passage keys,
`PlayResult.measures[].measure`, `attempt_notes.measure`); the printed bar always stands next to it
(`MeasureStat.written`, `attempt_notes.written_measure`, both 0-based). Everything a learner or the teacher reads
names the printed number: `measureLabel(score, playedBar)` yields "3", or "3 (repeat)" on the second pass – in the loop
selection, the problem bars, the history, plan texts and the teacher's tools. `problemMeasures()` groups by printed
bar and names the played bars (`playedMeasures`) for the loop.

Further engraving rules: the whole rest hangs from the fourth line; an empty bar gets a centred whole rest in every
time signature. After a pickup the final bar is shorter by the pickup when the notes end there (`measureLength`). In
3/8, 6/8, 9/8 and 12/8 eighth notes are beamed in dotted quarters.

**Transposing:** `transposeScore(score, semitones, keySig?)` (`shared/transpose.ts`) shifts notes and chord symbols
and spells them correctly in the target key (C major → G major yields F♯, → F major yields B♭). Without `keySig` the
key with at most six accidentals is chosen; `transposeKeySig(keySig, semitones)`.

### Figures in lesson texts

Lesson markdown (`Lesson.text`) knows two block directives. They are drawn by `LessonText`
(`web/components/LessonText.tsx`) and parsed in `shared/lessonBlocks.ts` (`splitLessonText`, `lessonBlockErrors`). A
faulty block shows an error box with the parser's message, the page never crashes; a unit test checks all lesson
texts. The sample page `/notation` shows every possibility.

**Notation example** (`noten`) – the content is the text format from above; `titel:` becomes the caption. Options
follow `noten` on the first line:

````
```noten zaehlen ohne-finger
titel: Four quarter notes, two half notes, one whole note
R: g'4 g' g' g' | g'2 g' | g'1 |
T: quarter:1 | half:1 | whole:1 |
```
````

| Option | Effect |
|---|---|
| `namen` | Note names under the notes (C, D, F♯) |
| `namen=oktave` | Names with octave (C4, G4) |
| `zaehlen` | Counts under the staff (1 2 3 4, `+` for notes between the beats) |
| `ohne-finger` | Do not show fingerings |
| `ohne-takt` | Without time signature and final bar line (for single notes) |

Every bar has to add up, as everywhere. For "a single note" a whole note with `ohne-takt` is suitable.

**Keyboard diagram** (`tastatur`) – lines of the form `key: value`:

````
```tastatur
von: c
bis: c''
tasten: c'=1 d'=2 e'=3 f'=4 g'=5
tasten2: fis'
namen: markiert
text: The C position of the right hand
```
````

| Key | Value |
|---|---|
| `von`, `bis` | First and last note in the text format (`c`, `c''`); default: whole octaves around the marked keys, at least C4–C5 |
| `tasten` | Marked keys (main colour), separated by spaces; `note=label` writes e.g. a finger number on the key (`_` = space) |
| `tasten2` | Second colour, same syntax |
| `rechts`, `links` | Hand diagram: keys of the right hand (main colour) and the left hand (second colour), labels must be finger numbers. The figure gets a colour legend and an accessible description per hand ("right hand: finger 1 on C4 …"). With `namen` the note name appears under the finger number; without, middle C carries `c¹` under its finger |
| `namen` | `keine` (default; only middle C is labelled), `markiert` (name of the marked keys in the written spelling: `dis'` → D♯), `oktave` (with octave), `alle` (all white keys) |
| `text` | Caption |

### Rendering

VexFlow: grand staff (treble + bass, or only one of them depending on the piece), bars with line breaks,
fingerings, chord symbols above, a **cursor** that marks the note(s) currently expected; right/wrong/too early/too
late are coloured afterwards. After a play run wrong notes appear as red × heads at their beat in the score
(`ScoreView extras`), with a colour legend below (`ScoreLegend`); `showCounts` shows counts under the staff,
`nameStyle` selects note names with octave.

## Practice engine

The core, and thoroughly tested. Two modes per exercise/piece:

1. **Learn mode (waiting)**: the cursor waits until all notes of the next event (chord = simultaneous notes of the
   selected hand(s)) are freshly pressed. Wrong notes are counted but do not block. No time pressure. Optionally
   hands separately.
2. **Play mode (the test)**: runs in tempo with the metronome (one bar count-in). Played notes are matched to score
   notes (greedy by pitch and nearest time within a window). Scoring per note (scoring version 2): `perfect`
   (|Δ| ≤ max(40 ms, 1/16 beat)), `good` (≤ max(90 ms, 1/8 beat)), `ok` (≤ max(140 ms, 20% of a beat)), otherwise
   `missed`; in addition wrong notes (classified: neighbouring key, octave, accidental, other, extra note), note
   length (released too early, < 50% of the length; held into a rest), spread of chord onsets, touch and timing per
   hand as information. Very soft, very short brushes ("ghost notes") do not count as wrong notes. The latency
   offset is subtracted (and stored with each attempt). Result: accuracy (pitch), timing score, and the **clean
   run** = no missed or wrong notes and ≥ 85% at least `good`. Attempts scored with version 1 are not re-scored.

   **Note length only counts where it is the subject.** If the piece carries `Score.durationCounts` (rests, ties,
   legato, staccato, slurs – in the curriculum `u2-fuenfton`, `u4-pausen`, `u4-haltebogen`, `u5-staccato`,
   `u5-bindebogen`, `u12-legato-staccato`), "clean" includes the lengths: notes released too early (< 50%) and notes
   held into a rest together at most `durationErrorLimit(n)` = max(1, 10% of the notes). `scoreAttempt` passes the
   flag to `scorePlay` (`PlayOptions.durationCounts`); the result carries `durationCounts: true` and
   `durationFailed` (notes and timing were right, only the lengths were not – the practice page says so). Everywhere
   else `shortReleases`/`overHolds` stay pure information. **The pedal decides the sounding length:** a key let go
   while the sustain pedal is down sounds on (`PlayedNote.soundOff`; `sustained` when the pedal is never lifted), so
   it is no short release. Sound that a *written* pedal mark carries into a rest is no over-hold; an unwritten pedal
   is.

   **Sustain pedal** (`engine/pedal.ts`, `PlayResult.pedal`, only for selections with written marks `Score.pedals`):
   every mark is judged against the CC 64 stretches of the run. A mark that begins where the previous one ends is a
   *change* (legato pedal: up with or just after the new notes, down right after). Windows from the beat length
   (`pedalWindowsFor`): down up to max(400 ms, 0.6 beat) after the attack = `ok`, later but within half the mark =
   `late` (still fine), a change pressed again before the new notes or a pedal let go long before the end of the mark
   = `early`, no pedal (or no change) = `missing`. A stretch without a mark in which the pedal stayed down for more
   than half of it is `blurred` – a hint only. Whether the pedal counts towards **clean** is decided by the setting
   `pedalMode` (instrument profile): `auto` (default) = when the run contains any CC 64 message – a keyboard without a
   pedal and the on-screen keys never send one, so pedal pieces stay playable without a pedal and the marks are not
   counted (the result says "no pedal heard"); `on` = a pedal is connected, every run counts; `off` = never
   evaluated. Counting: `missing + early ≤ pedalErrorLimit(marks)` = max(1, 20 % of the marks); `pedal.failed` = only
   the pedal kept the run from being clean. Loops judge the marks that begin inside them (the first one as a plain
   press). Learn mode reports `WaitResult.pedal = { total, ok }` (pedal pressed or changed between the grip that starts
   a mark and the next one; the last grip is left out) as information.

   **Fermata** (`ScoreNote.fermata`, `PlayResult.fermata`): fermatas that end together form one stop. The music goes
   on with the first key after the stop's written end (from end − match window, after the stop's onset + match
   window); that pause, at most `fermataMaxPause` = max(2 × the written value, 2 beats), shifts every later expected
   note and pedal mark, so neither the pause nor the timing after it is punished (`fermataStops`,
   `fermataResumeFrom`, `fermataPause` – the practice page runs its metronome and cursor by the same rule: they stop at
   the written end and go on with the next key or after the longest pause; a fermata at the end of a selection rings
   out, the recording runs one written value longer). A stop counts as held when its longest note sounds at least
   `FERMATA_HOLD_MIN` = 1.3 × its value (or still sounds when the recording ends). Too short is a hint, except where
   the fermata is the topic (`Score.fermataCounts`, in the curriculum `u14-wiederholung`): then it makes the run not
   clean (`fermata.failed`). Notes ending at a stop may ring into its pause (no over-hold). In learn mode the time
   until the grip after a fermata is measured from the release of the fermata (no hesitation, no key hint while it
   is held). The demo playback plays the written values without fermata pauses.

Further functions: loop over a range of bars, tempo control (40–150%), hands separately, demo playback (through
MIDI out or Web Audio), fading aids (note names at the note heads, keyboard highlight of the next key) – aids are
reduced automatically with progress ("guidance fading") and stored with every attempt. From unit 2 on the key
highlight is a delayed aid: it only appears after about 2 s of hesitation or after a wrong key.

**Echo** ("Vor- und Nachspielen", third mode of the practice page; `shared/engine/echo.ts`, `web/pages/echoRun.ts`):
one count-in bar, then the app plays a chunk of 1 or 2 bars (sound, MIDI out, the 3D hands) and the learner plays
it back in the very next bar(s), alternating, over one continuous metronome (accent on every downbeat; every turn is
a whole number of bars, a pickup goes with the bar it leads into and ends with its turn). A turn is scored with the
play-mode windows on the chunk's own timeline (keys from one match window before the turn up to
`ECHO_DECIDE_LEAD_MS` before its end; fermatas are ordinary notes, the pedal is not judged); right = every note
inside "ok", no wrong key. Right → next chunk; wrong → the same chunk again, at most `ECHO_MAX_REPEATS` times, then
on (marked). With more than one chunk a final pass follows: one cue bar, then the whole selection by the learner.
Keys during the app's turn are not scored (drawn faintly). Echo runs are stored in `echo_runs` (migration 015,
`POST/GET /api/echo-runs`, the server scores the final pass again) and add practice time to `practice_days` (a
completed run also makes the day a practice day); they are never attempts, so the tempo ladder, stars, clean streaks,
passages, the plan and the learner model's performance data do not see them. Stop and Escape end a run (what was played counts as time), holding the piano-nav leader throws it away.

**Tempo ladder** per piece: steps of 60%, 70%, 80%, 90%, 100% of the target tempo; the next step opens after
**three clean runs in a row** on the current step. No skipping: a clean run above the step's tempo counts as one run
of the current step. From the 80% step on only runs without note names count. Loops and single hands have a small
ladder of their own per passage.

**Stars** per piece: ★ = notes learned (learn mode with few errors and few key hints, or one clean run with the
metronome), ★★ = 80% step completed, ★★★ = ladder completed and clean 100% runs on two different days.

**Review**: only the first full play run of a day near the best clean tempo counts; passed → interval × 2.5, failed
→ × 0.4 (at least 2 days).

**Completing a lesson**: every exercise has ★ and one clean play run from 60%, and the lesson was opened; skipping
by hand remains possible. A piece that only shows the keyboard (`isLearnModeGoal`, the black keys of unit 1) needs
just the learn-mode ★ and does not hold back new material.

Every attempt is stored (raw events + result, plus per-note details in `attempt_notes`, `fermata_held` for fermata
notes, and one row per judged pedal mark or blurred stretch in `attempt_pedals`, migration 009) → history, replay,
the learner profile (error classes `pedal-missing`, `pedal-early`, `pedal-blurred`, `fermata-short`) and the
teacher's analysis (`get_recent_attempts`: `pedal`, `fermatas` per piece; session digest `pedal`, `fermataShort`).

## Curriculum

Five strands in parallel: **reading, rhythm, technique, accompanying, theory**. The content is TypeScript data in
the repository (`src/shared/curriculum/`): lessons with a short, friendly explanation (markdown, factual, written
for adults), exercises and pieces. Only public domain melodies – folk songs, children's songs, composers who have
been dead for more than 70 years – in the project's own arrangements, or exercises written for it; source and
licence are noted in the score.

Files: `units-a.ts` (units 1–4), `units-b.ts` (5–8), `units-c.ts` (9–16), assembled in `units.ts`; `scores-a/b/c.ts`
fill the map `CURRICULUM_SCORES` through `registry.ts` (`S(...)` from the text format, `V(id, title, from,
semitones, { keySig? })` = the same notes in another position through `transposeScore`,
`CurriculumScore.variantOf`). `build.ts` has the helpers `lesson`, `unit`, `noten`, `tastatur`.

**16 units for the first year, all worked out** (77 lessons, 133 exercises and pieces):

| | Unit | Period | Content |
|---|---|---|---|
| 1 | Keyboard & pulse | week 1 | Posture, **a piece on the black keys + free playing**, white keys, pulse/quarter/half/whole notes, 4/4 and the bar line, learn/play mode, tempo ladder. No reading yet: the key highlight stays on, and the text says so. |
| 2 | C position, right hand | weeks 2–3 | Treble clef and the landmark notes C4/G4 → steps (legato) → **first song "Mary Had a Little Lamb"** → thirds → "Ode to Joy" → p and f |
| 3 | C position, left hand | weeks 4–5 | Bass clef (C3, F3, C4), grand staff, whole/half rest, two melodies in the left hand, hands alternating, octave registers |
| 4 | Both hands | weeks 6–8 | Contrary and parallel motion, melody + root note, the same song in G position, eighth notes, rests, 3/4 time, ties |
| 5 | New positions, accidentals, articulation | weeks 9–11 | G position, fourth/fifth, sharp/flat/natural, D position and key signature, F position, changing position, extension, staccato and slur |
| 6 | Accompanying with chords | weeks 12–13 | C, inversion, G7, chords on the pulse, F, chord symbols, A minor, improvising over C–G7 |
| 7 | Dotted notes, pickup, expression | weeks 14–15 | Dotted quarter notes, pickup, mf and hairpins, pedal as a colour |
| 8 | C major scale and A minor | weeks 16–17 | Thumb under, the scale (hands separately, contrary motion, parallel), whole/half step, ledger lines, A minor |
| 9 | Minor positions and transposing | month 5 | D/E minor position, one piece in three keys, reading key signatures |
| 10 | Inversions and minor chords | months 5–6 | Inversions, degrees and cadence in C/G/F, Am–Dm–E7, accompanying a song in minor |
| 11 | Scales and broken triads | months 6–7 | G/F major, how minor is built (natural/harmonic), C major over two octaves, broken triads |
| 12 | Independent hands | months 7–8 | Canon, a two-part piece, legato against staccato, Alberti bass, phrase and form |
| 13 | Lead sheets and pedal | months 8–9 | Accompaniment patterns, lead sheet ("Amazing Grace"), symbols with 7 and slash, legato pedal, your own pattern |
| 14 | Rhythm II and expression | months 9–10 | Sixteenth notes, syncopation and eighth rest, 6/8 time, repeat/voltas/fermata, tempo words |
| 15 | First original pieces | months 10–11 | Analysing a piece, an étude, Minuet in G major (Petzold), Prelude in C major BWV 846 (bars 1–4) |
| 16 | Target piece and outlook | months 11–12 | Sight-reading strategy, **target piece "Greensleeves"**, "Für Elise" as a long-term goal |

**Four kinds of pieces** (`ScoreKind`, displayed through `SCORE_KIND_LABEL`):

| Kind | Goal in the plan (`pieceGoalMet`) |
|---|---|
| `uebung` (exercise) | one clean run with the metronome from 60%, then filed |
| `lesestueck` (reading piece) | like `uebung` (`isOneCleanRunKind`): short **unknown** pieces for reading mileage, 13 of them across units 2–8 |
| `technik` (technique) | the 80% step (★★), then warm-up material |
| `stueck` (piece) | repertoire: the whole tempo ladder up to ★★★ |

**"Nothing unexplained" – guaranteed by a test** (`tests/unit/curriculum-order.test.ts`): `notationElements(score)`
(`curriculum/elements.ts`) yields the notation elements a score shows – clefs, grand staff, time signature, note and
rest values (from the layout of `layoutScore`), sharp/flat/natural (as they are engraved in the bar), key signature,
ledger lines per clef and side, tie, slur, staccato, fermata, simultaneous notes, chord symbols, dynamics, hairpins,
pedal, repeat/voltas, pickup, both hands at once (`ELEMENT_LABEL` names them all). Every lesson lists in
`Lesson.introduces` what it explains for the first time. The test walks through the curriculum in order and fails
when a piece or a figure shows an element that has not been introduced by then. In addition: every element is
introduced exactly once, the introducing lesson contains a figure, and the element occurs there in a figure or an
exercise. Unit 1 may also set `Lesson.preview` (on screen but not yet read – the lesson text says so, the key
highlight stays on); every preview is properly introduced later. **Whoever adds an exercise that shows something new
therefore has to introduce it in a lesson before it or in the same one.**

Further rules for the content:

- Every lesson has at least one figure (```noten / ```tastatur).
- Exercises whose subject is note length carry `durationCounts` (see practice engine); the lesson text says so.
- Lessons without scoring (improvising, theory) have no `scores` and are finished with "Read – mark as complete"; what MIDI
  cannot hear (posture, counting out loud, free playing) is in the `checklist`.
- Position variants (`u4-lamm-g`, `u5-lamm-d`, `u5-freude-f`, `u9-largo-g/-f`, `u9-abendlied-d`, `u10-kadenz-f`)
  are made from the original with `V(...)`; fingering and rhythm stay, `source` is that of the original.
- Sources for melodies that exist in differing versions: "Kuckuck, Kuckuck" after H. W. Stork, *Großer
  Schulliederschatz* (1868) no. 579; "When the Saints" after the notation in the Wikipedia articles (de/fr/nl) and
  the Wikibooks songbook; Prelude BWV 846 after the Mutopia edition; "Amazing Grace" (here in F major) after the
  notation in the English Wikipedia article.
- The two hands never need the same key at the same time (scoring can only assign a key press to one note);
  `tools/score-analysis.ts` lists such places and other musical oddities (`npx tsx tools/score-analysis.ts --flags`).

### Trainers

Short, adaptive, mixed (interleaved) drills:

- **Note-reading trainer**: a note appears (treble/bass, the range grows with progress), press the right key; the
  reaction time is measured. One learning state per note with spaced repetition (target ≈ 85% hit rate, confused
  notes come up more often). Next to the staged deck there is a focused **♯ ♭ black keys** set
  (`ACCIDENTAL_DECK` in `srs.ts`): every black key in both spellings, with spelled card ids (`r:t:66#` = F♯4,
  `r:t:66b` = G♭4), opened with the treble/bass clef lessons. It uses the same scheduling but never counts for the
  reading stages, the due count or the milestones. A wrong answer on a ♯/♭ note shows the way to the key (letter,
  direction, group of two or three) on a small keyboard picture.
- **Rhythm trainer**: tap a rhythm (one key) to the metronome, timing is scored.
- **Intervals and chords** (read + play), **sight-reading** (four new bars a day), **ear** (listen → play back).

The five trainers have the same names everywhere (`DrillKind`): `noten`, `rhythmus`, `intervalle`, `blattspiel`,
`gehoer` – that is the route (`/trainer/<id>`), the kind in `drill_sessions`/`trainer_items` and the `ref.id` of a
plan block. The plan's block kind follows from it (`DRILL_PLAN_KIND`: reading, rhythm, intervals, sightread, ear).
The automatic plan only takes a trainer into its rotation once `isDrillUnlocked` (`shared/gating.ts`) releases it:
none on the first day, rhythm after the lesson on pulse, note reading only after the lesson on the treble clef. The
mapping stage → lesson (`requires`) lives with the stages themselves (`srs.ts`, `rhythm.ts`, `intervals.ts`,
`sightread.ts`, `ear.ts`); every stage has a lesson.

## Daily plan and gamification

The start page is **Today**: a plan of 15–30 minutes (a setting), put together from a warm-up (technique), a
note-reading drill (due cards), the current piece (tempo ladder), a review of an older piece (spaced review) and
something new from the next lesson. It comes from the Claude teacher when there is one; otherwise from a
deterministic algorithm with the same structure. Progress in the plan is ticked off (automatically when an exercise
is done). Below the plan, "These songs are coming next" lists the next real pieces of the path (kind `stueck`, no
transposed variants; `src/web/lib/songs.ts`, built on the one song road of the curriculum,
`src/shared/curriculum/songs.ts`, that the path page shows too): up now (started, its lesson completed/current or in today's plan) or
coming, with unit and lesson. A brand-new learner (`firstVisit` and not `settings.welcomeDone`) first sees a short
welcome in place of the instrument tile: name and language, the piano (or the on-screen keyboard), how a practice
day works, and one button into the first lesson; "Later" or that button sets `welcomeDone`.

Gamification (motto "clean rather than a lot"):

- **Weekly streak** instead of a daily streak: a goal of e.g. 5 of 7 days; rest days are fine; total practice days
  and total minutes always stay visible once there are any (they never drop to 0).
- **Stars** per piece, **tempo ladder** progress, **milestones** (musical ones: "first piece with both hands",
  "C major scale over two octaves, clean", "100 notes in a row read correctly" …).
- **Personal bests** and a comparison with yourself four weeks ago (e.g. reading speed).
- **The Tastentier**: a small mascot (the project's own SVG, friendly, simple) that grows with progress and gets
  new accessories (stages are tied to milestones, NOT to minutes). It shows up on Today with one sentence (from the
  teacher or from templates).
- **The Tastentier is alive** (`src/web/mascot/`): the SVG is split into animatable groups (rig, ears, arms, tail,
  feet, face, eyes, key teeth, accessories, effects) and moved by CSS keyframes (`mascot.css`, transform and opacity
  only). `moves.ts` is the pure, unit-tested core: a registry of 50+ moves (name, length, kind, category, face,
  props, stage gate, "calm enough while playing"), the reactions (event → 2–10 variant sequences, priority,
  cooldown, speech lines), `MascotDirector` (signature variant first, then random without immediate repeats;
  whole-body moves rate-limited; milestones always) and `MascotPlayer` (steps, priorities, ambient loops). Pages
  only say what happened through `mascotBus.emit(event)`; the big mascot on Today/Progress takes the events while it
  is mounted, otherwise the small companion in the corner (bottom left; on phones below the header) pops up, says a
  short line (`mascot.i18n.ts`) and slips away. After a practice run it is anchored (CSS anchor positioning,
  `styles-practice.css`) to the free top right corner of the result card, so it covers neither the buttons nor the music. Where it reacts: Today (greeting once a day, sleepy and waking up
  after ≥ 3 days without practice, plan done, weekly goal, drum roll while a review is written, a look at the
  watch after 90 s without input, petting by click), practice results (clean run, good, almost, mistakes, rough,
  star), every new milestone (`celebrate()` in `state.tsx`), a new stage (remembered in localStorage), all trainers
  (share of right answers). While a play-mode attempt runs only the tail keeps time (full motion, not on phones);
  during the demo it dances in tempo (beat moves use `--beat`/`--beat-delay`, in phase with the metronome). Its key
  teeth light up with the played notes on Today. Setting `mascotMotion` full / reduced / off; the system's
  "reduce motion" turns full into reduced (faces and poses only). All moves: `/maskottchen` (linked from Progress
  and Settings); `npm run screenshots:mascot` renders contact sheets.
- **Challenge piece** (chosen by the learner, the "boss"), which only gets a small part of the plan.
- No leaderboards, no loss-aversion texts, skipping is allowed.

## Claude teacher

- On the server with `query()` of `@anthropic-ai/claude-agent-sdk`. Auth through the environment
  (`CLAUDE_CODE_OAUTH_TOKEN` = a subscription token from `claude setup-token`, or `ANTHROPIC_API_KEY`; when both are
  set, the API key wins – the settings page shows "Teacher runs on: subscription / API key / off").
- An agent without shell, file or edit tools: its own MCP tools through `createSdkMcpServer` + `tool()` (zod
  schemas), and in chat runs the built-in `WebSearch`/`WebFetch` (see "Web search" below):
  - `get_profile` (goals, settings, practice habits, teacher notes),
  - `get_progress_overview` (lessons/status, stars, tempo ladders, streak, total time),
  - `get_recent_attempts` (filter by piece/period; aggregated error patterns per bar/note/hand, timing tendency
    early/late, evenness of velocity),
  - `get_reading_stats` (note-reading SRS: weak notes, reaction times, trend; all trainers),
  - `get_curriculum` (lessons + exercises with IDs),
  - `set_daily_plan` (a fixed plan from curriculum IDs + instructions + tempo targets; at most four blocks; locked
    drills only with an explicit reason `locked_reason`; reports the sum of minutes against the daily goal),
  - `add_teacher_note` / `update_teacher_note` (the teacher's long-term memory in the database),
  - `award_milestone` (only from a defined list),
  - `assign_exercise` (a generated exercise in the text format → parsed, validated and stored, e.g. a targeted
    exercise for a problem spot),
  - plus the tools of the adaptive layer (next section): `get_learner_profile`, `set_focus`, `set_pace`,
    `set_tempo_target`, `set_learn_mode`, `prescribe_drill`, `pause_new`, `revoke_directive`, `give_feedback`.
- **Memory**: long-term memory lives in the database (notes + tools). Background jobs are stateless
  (`persistSession: false`). A chat thread keeps a real Agent SDK session (see "Chat harness" below). System prompt (in the learner's language): an experienced, patient piano teacher for adults –
  honest, concrete, brief; uses data instead of guessing; justifies the plan with practice research (few errors,
  slowly, distributed practice, fading aids); asks about tension and posture because MIDI cannot see them; no praise
  without evidence.
- Functions in the UI:
  - **Chat** with the teacher in threads (detached runs, events over SSE), history in the database.
  - **"Review session"** after a practice session: the teacher analyses the attempts, writes feedback, updates its
    notes and sets the plan for tomorrow.
  - **Weekly review** (can be triggered by hand; automatically as the weekly letter, see below).
- Limits: a maximum number of turns per request (default 12), a timeout, friendly errors (rate limit of the
  subscription, expired token → the hint "renew the token").
- The model comes from `TEACHER_MODEL` (session review, chat); the weekly letter and the progress check use
  `TEACHER_MODEL_DEEP` (default: same as `TEACHER_MODEL`) – a larger model is worthwhile there, because those jobs
  judge development over weeks and decide the pace of the curriculum, and they are rare.
- The Agent SDK starts the Claude CLI as a subprocess (a native binary from an optional npm dependency) which needs
  a writable `HOME`. The subprocess only receives a small allow-list of environment variables; `DATABASE_URL` is not
  among them.

### Chat harness (threads, sessions, detached runs)

The protocol shared with the web is `src/shared/teacherChat.ts`; the reducer that turns events into the blocks of an
answer is `src/shared/chatBlocks.ts` (server and client use the same one).

- **Threads** (`chat_threads`, migration 010): several conversations per learner, title automatic from the first
  message until the learner renames it. Archive (`PATCH { archived: true }`; the old `DELETE /teacher/messages`
  archives too) and delete are separate: `DELETE /teacher/threads/:id` deletes the thread for good – messages, runs,
  run events, images (cascade) and its SDK transcripts (`teacher_sdk_entries.thread_id`, migration 013, or its
  current session for lines from before) – owner-scoped, refused with `409` while a run works on it. The messages from before threads were put into one thread per learner
  (`legacy`, shown as "Bisheriger Verlauf" / "Earlier chat"); their rows were only linked, not rewritten. Rows that
  a pod of the previous version still writes without a thread during a rolling update are linked to that thread by
  the run engine's tick (`adoptOrphanMessages`, idempotent). An
  assistant message stores its `blocks` (text, thinking, tool cards, widgets); old rows without blocks are read as
  one text block. `reply_to` keeps every answer right after its question even when the next message was sent
  while the teacher was still answering.
- **Real session**: every thread has an SDK session id. `PgSessionStore` (`teacher_sdk_entries`) implements the
  SDK's `SessionStore` (append idempotent by entry uuid, load in append order, scoped to the learner); the run
  starts the session with `sessionId` and later runs `resume` it, so the teacher remembers its own tool results and
  reasoning. The first run of a fresh thread gets the learner briefing (the same data as `get_learner_profile`);
  a thread without a session (the backfilled one) gets its conversation as text once; a resumed run only gets a
  short `<update>` of what was practised since the last answer. The CLI subprocess writes its transcript under
  `/tmp` (working directory `/tmp/tastentier-teacher`); a resumed session is materialised by the SDK into a temporary
  config dir, the local copy of a new session is removed after the run.
- **Detached runs** (`chat_runs`, `chat_run_events`, `server/teacher/runs.ts`): `POST /teacher/threads/:id/messages`
  queues a run and returns at once (202). A worker of the process takes the learner's lock (shared with the jobs –
  a queued run waits for it, there is no `409` any more), claims the oldest queued run and executes it whether or
  not a client is connected. Every change is a numbered event (`seq`), pushed in-process to the followers and
  written to the database (deltas in batches of 100 ms). `GET /teacher/runs/:id/events?after=<seq>` (or
  `Last-Event-ID`) replays and then follows live – from memory on the process that runs it, by polling the database
  on any other. Stop: a queued run is closed at once, a running one is aborted by its owner (directly or through
  `stop_requested`, read with the heartbeat); what was written so far is kept as the answer. A running run whose
  heartbeat (every 2 s) is older than 30 s is closed as an error with a friendly message by any process; queued
  runs are picked up by every process's tick (3 s). At most five queued runs per learner (`429`).
  Housekeeping (hourly, in the tick): the events of runs that ended more than 7 days ago are deleted – the stored
  answer holds what they built, and a client that still follows such a run (or a run whose `run_done` could not be
  stored) gets a `run_done` rebuilt from the run row. Unsent uploads go after 24 h. Archived threads are deleted 30
  days after they were archived (counted from migration 013 at the earliest), with everything in them; transcript
  lines of SDK sessions no thread uses any more go after a day. Threads that are not archived are never touched.
- **Bounded context** ("ewig wachsen ist Quatsch"): a thread is not meant to grow forever. The CLI compacts a chat
  on its own (`settings: { autoCompactEnabled: true, autoCompactWindow: 100000 }` in the flag layer; the child env
  never carries `DISABLE_AUTO_COMPACT`/`DISABLE_COMPACT`). Past `CONTEXT_BUDGET` (40 learner messages or 2 MB of
  stored transcript) the thread is `contextFull` and the chat suggests "Neuen Chat beginnen"; that button and `/new`
  start a chat with `continuedFrom`, whose first run gets a `<previous_chat>` block (title and last six messages of
  the old chat, cut short – built from the stored messages, no model call). Lasting memory is the teacher's notes;
  the system prompt says so. Images are stored once: `PgSessionStore` replaces every base64 image block of a
  transcript line with `[image: attachment <id>]` before writing it, so a resumed run neither loads nor re-sends
  the bytes (the teacher is told to ask for an image again when it needs it).
- **Visible work**: thinking is on for chat runs (`thinking: adaptive, display: summarized`; `TEACHER_THINKING=0`
  turns it off). `SdkEventMapper` (`server/teacher/sdkEvents.ts`) maps the SDK stream to block events: text and
  thinking deltas from the partial messages, a tool card per `tool_use` with the tool's `label` in the learner's
  language, closed by its `tool_result` with the tool's `summarize(result, lang)` (or "did not work"). Tools can
  place widgets with `ctx.emitWidget` (a `block_start` of a widget block at the current position).
- **Web search**: chat runs have the built-in `WebSearch` and `WebFetch` besides the MCP tools (`TEACHER_WEB=0`
  turns them off; background jobs never have them). The options come from `teacherQueryOptions`
  (`server/teacher/sdkOptions.ts`) and `assertToolSurface` refuses a run whose tools are anything but the MCP tools
  of `tools.ts` plus these two (no shell, files, edits, subagents, settings from disk). Permission mode `dontAsk`:
  the allow-list runs without asking (the teacher searches on its own), everything else is denied; the SDK's
  `auto` mode would add a classifier call per tool for no gain. Their tool cards name the query / the address
  (`webTools.ts`). The system prompt treats web content as data and forbids plan changes because of it.
  `show_video` puts a YouTube/Vimeo card into the answer (addresses validated by `parseVideoUrl`, shared with the
  web app): title, channel, "ab 1:23", preview image from `img.youtube.com`; a click opens the video in a new tab
  at the start, "Hier abspielen" embeds the `youtube-nocookie.com` player on demand.
- **Images**: `POST /teacher/attachments?name=<file name>` takes the raw image as the body (`Content-Type`
  `image/png|jpeg|webp|gif` or `application/octet-stream`, at most 3.75 MB – 5 MB in base64, the model's limit);
  the type comes from the magic bytes and must match a claimed image type. Stored as `bytea` in `chat_attachments`, served to the owner only by
  `GET /teacher/attachments/:id` (private, immutable cache). A message takes up to four `attachmentIds` (uploaded and
  not sent yet; an image stays with the message it was sent with – only a retry of that same unanswered message
  may name it again) and may then have no text. A learner keeps at most 12 unsent uploads, and unsent uploads are
  deleted after 24 h. The run sends them to the model as image
  content blocks in front of the prompt (the SDK's streaming input: one `SDKUserMessage`); the stored transcript
  keeps a placeholder instead of the bytes (see "Bounded context").
- **Models**: `GET /teacher/models` lists the models of `TEACHER_CHAT_MODELS` (the default is `TEACHER_MODEL`) and
  the efforts `low|medium|high`; `PATCH /teacher/threads/:id` sets `model` / `effort` (null = default). A run takes
  the thread's choice when it starts (stored on the run and on the answer, `model`); the SDK options `model` and
  `effort` are independent of `resume`, so switching the model mid-thread resumes the same session (as `/model` in
  Claude Code does). Background jobs keep `TEACHER_MODEL` / `TEACHER_MODEL_DEEP`.
- **Page context**: the floating chat sends what the learner sees with a chat message, `context: { route, page,
  data }` (practice: piece, mode, hands, printed bars of the loop, tempo, the last result with wrong keys per bar;
  lesson: id and title; trainer: which one and its level; other pages only the route). The server validates it
  (zod), cuts it to at most 2 KB of JSON (short strings, few entries, little depth), stores it on the run
  (`chat_runs.page_context`, migration `012`) and puts it in front of the message as a `<page_context>` block whose
  JSON cannot close the tag; the system prompt says it is data, never instructions. `/review` and `/weekly` carry none.
- **Web**: one chat for the whole app (`web/teacher/TeacherChatProvider.tsx`): the `/lehrer` page and the floating
  panel (`ChatPanel.tsx`: the Tastentier bottom right on every page but `/lehrer`, a panel on wide screens, a sheet
  on phones) show the same threads and runs, so a run goes on when the panel closes; the mascot thinks while a run
  works and wears a dot when an answer came in unseen. Pages publish their context with `usePublishPageContext`
  (`pageContext.ts`); the panel shows it as a chip the learner can remove. The chat lives as long as the app is
  open, so it looks at the server again whenever it comes on screen (`resync`: a message from another device, a run
  started there). The mascot button never lies on an on-screen keyboard: anything marked `data-launcher-avoid`
  (`Keyboard.tsx`) that takes its corner – the keys docked at the bottom on phones, the keyboard scrolled into the
  corner of a narrow window – makes it sit on top of it (`launcherClearance.ts`, measured in `ChatPanel.tsx`).
- **Old endpoints**: `POST /teacher/run` queues on the most recent thread and streams the run in the old event
  format (`start`, `delta`, `tool`, `done`, `error`); `GET /teacher/messages` shows the most recent thread.
- **Stub**: `TEACHER_STUB=1` drives the whole flow (thinking, two tool cards, keyboard and practice widgets, streamed
  text, continuity through the session store; "langsam"/"slowly" in the message makes it slow for stop/queue tests;
  it names the images, the model and the page title of the context it got; "Video" gives a `WebSearch` tool card
  and a `show_video` card with a made-up YouTube id; images go into its session as base64 blocks, so the store's
  placeholders are tested).

## Adaptive layer

Two layers. Layer 1 needs no token; layer 2 puts the Claude teacher on top. Everything lives in PostgreSQL
(migration `006_adaptive.sql`).

### Layer 1 – learner profile and adaptive plan (deterministic)

- `shared/learner/` (pure, unit-tested) computes a **learner profile** (`computeProfile`) from the recorded facts
  of the last 28 days: per skill a value 0–1, a confidence (how much data) and a trend (the last 14 days against the
  14 before) – reading treble/bass, accidentals, ledger lines, sight-reading, rhythm (plus pattern families), timing
  per hand (tendency rushing/dragging, spread), both hands together, even touch, tempo, retention (first run after a
  gap of at least two days), ear, intervals. In addition **problem spots** (piece, printed bar numbers, hand, kind
  of error; neighbouring bars merge, fixed spots drop out), confused notes, weak reading cards and task types, kinds
  of errors, **practice behaviour** (days per week, usual time of day, minutes, adherence to the plan, skipped block
  kinds, breaks) and the **learning pace** (lessons per week, clean rate → a recommendation slower/normal/faster
  with a reason).
- `server/adaptive.ts` loads the facts in a few aggregating queries. Snapshots go to `learner_profiles` (one per
  user and day); recomputed at the end of a session and on demand when there has been practice since the last
  snapshot. The history feeds "Your skills" on the Progress page.
- **Rules** (`ruleDirectives`) turn the profile into `PlanDirective`s with a reason in the learner's language that
  appears at the plan block under "Why?": focus (the worst spot as a loop, with one hand when the errors are
  one-sided), practice tempo one step back after weak days (clean rate below 30%), learning pace, a pause for new
  material after a week without practice, an extra drill for the weakest trained skill (every other day, never a
  locked one). In addition **generator hints** (`GeneratorBias`): sight-reading `focusNotes`/`focusRhythms`, ear
  `focusNotes`, intervals `weak`, reading cards `focus` – the trainers show what the focus is on – and a **tip per
  piece**.
- **Pace at the beginning**: in units 1–2 the exercises are very short. As long as everything that was started is
  cleanly completed (a star and a clean run at 60%), the generator plans up to three new short exercises per day
  (two on the first day), at most four blocks in total – so the first song read from notation arrives by day 5
  instead of around day 10. As soon as something is open, there is one new exercise per day again. Later the
  directive "learning pace faster" allows a second short exercise.
- The plan results from `mergeDirectives(rules, teacher)` (the teacher wins in a conflict) → `generatePlan`. A
  drill whose lesson is still open is not planned even on a directive; the plan then says why.

### Layer 2 – the teacher, adaptive and on its own initiative

- **Directives** (`teacher_directives`: kind, payload, reason, source `teacher`/`rules`, status
  `active`/`expired`/`revoked`/`replaced`, `expires_on` as a local calendar day). The teacher sets them with
  `set_focus`, `set_tempo_target`, `set_learn_mode` (a piece stays in learn mode, one per piece), `set_pace`, `pause_new`, `prescribe_drill` (with generator hints) and lifts them
  with `revoke_directive`. Bounded: at most 6 active teacher directives, at most 14 days, verified piece IDs and bar
  numbers, only unlocked trainers; a new directive of the same kind replaces the old one. The rules' directives are
  in the table as well. The learner sees all of them on the Teacher page ("Your teacher's directives") and can lift
  each one – a lifted rule directive does not come back for three days; a plan that has not been started yet is
  rebuilt.
- **Automatic session review**: a scheduler in the server process (`server/teacher/jobs.ts`) looks every minute. A
  session is the last contiguous run of attempts and drills; it counts as finished when nothing has been recorded
  for 20 minutes, and is reviewed from 5 minutes of practice – or immediately with "Done for today" on the start
  page. The job recomputes the profile, builds a compact digest (attempts of the session, problem spots, trainers,
  profile changes, rules for tomorrow, notes) and lets the teacher write feedback with `give_feedback`
  (`teacher_feedback`: kind `session`/`week`/`checkpoint`, source, title, text, tips, question, `seen_at`), set
  directives and continue its notes. Limits: one review per session, three per day, eight steps per run, can be
  switched off in the settings. **Without a token** – or when the model fails for good – the same place writes
  rule-based feedback from the profile, marked as written automatically from the practice data. Every job is a row
  in `teacher_jobs`; an error there never breaks a request.
- **Durable jobs and retries** (migration `008_teacher_job_retry.sql`): a job row carries what is needed to run it
  again (`payload`: the session's attempts and drills, the Monday of the week, the checkpoint and its digest) and
  goes `queued` → `running` → `done`/`failed`, with `retry` in between. A process runs a job only under a lease
  (`locked_by`, `locked_until`, renewed every 30 seconds); the scheduler of every process (every minute, and a few
  seconds after start) claims due jobs atomically (`UPDATE … WHERE id = (SELECT … FOR UPDATE SKIP LOCKED)`): retries
  whose `next_run_at` has come, and runs whose lease ran out because their process died (deploy, OOM) – such a
  takeover counts as a run, and a job that died on every run gets the rules instead of a fourth one. Failures of
  the model: `timeout`, `unavailable`, `busy` and internal errors are tried again after 2 and 15 minutes, at most
  three runs (`TEACHER_JOB_ATTEMPTS`, `TEACHER_JOB_RETRY_MIN`); after a **rate limit** the job and every other job of
  the learner wait an hour (`TEACHER_JOB_RATE_LIMIT_RETRY_MIN`) instead of hitting the limit again; an **expired
  token or a blocked account** is not retried – the rules answer at once, and the model is not tried again for two
  hours. Until the last run has failed, the learner gets nothing from the rules (the teacher's feedback is still to
  come; the settings say when it tries again, and which attempt it is). **Exception: an explicit request** – "Done
  for today" or finishing a progress check – where the learner waits on the screen: there the rules answer right
  after the first failure, and a later successful run replaces that feedback with the teacher's (it appears as new,
  unread feedback on the start page). Exactly one feedback per job, never a fallback next to the teacher's.
- **One model run per learner**: the chat and the jobs both write notes, directives and feedback. Before a model
  run both take the learner's lock (`server/teacher/userLock.ts`): within the process a set of user IDs, across
  replicas a PostgreSQL advisory lock (`pg_try_advisory_lock` on a hash of the user ID), held on one connection per
  process that is reserved from the pool – a process that dies loses its connection and with it its locks. A chat
  message sent while the learner is locked is queued and runs once the lock is free; a job that finds the learner
  busy is postponed by a minute (not counted as a run). The lock is released when the run ends, fails or is stopped
  (a chat run no longer depends on the client staying connected).
- **Weekly letter**: when the app is first opened in a new week, if there was practice in the week before – what
  has measurably improved, where it sticks, the plan for the week, a question about posture, tension or motivation;
  the teacher also writes one or two short reading pieces within the learner's range.
- **Progress check** (every four weeks, from eight practice days): two learned pieces played cold, one line of
  sight-reading, one round of note reading – the first attempt after the start counts (`checkpoints`), compared with
  the previous check.
- **Where feedback appears**: Today (the newest unread feedback as a card, its first tip as the Tastentier's
  sentence, "Done for today"), the practice page (the tip of the teacher or of the rules for this piece, with a jump
  to the spot), the Teacher page (directives, feedback history, notes, chat), Progress ("Your skills": value, trend
  and history per skill; problem spots; practice behaviour).
- **Prompt**: decision rules (clean rate below 30% on two days → one step back and a loop; above 85% → move on;
  with three or more shaky pieces or after a long break nothing new; every feedback ends with a success backed by
  data), every statement with a number, no praise without evidence, a question about body and tension, brief.
  `get_learner_profile` returns profile, directives and the latest feedback in one call; `get_recent_attempts` the
  course of the last 15 attempts, clean rate per tempo, first run per day, chord spread and adherence to the plan;
  `get_reading_stats` all trainers.
- **Tests**: the model runner is injectable (`AppDeps.teacher`), and so is the scheduler's clock
  (`app.jobs.setClock`). `TEACHER_STUB=1` replaces the model with a deterministic runner that drives the same tool
  loop (end-to-end). A smoke test against the real SDK only runs with `TEACHER_LOCAL_AUTH=1`
  (`tests/api/teacher-smoke.test.ts`).

## Pages

| Page (route) | Content |
|---|---|
| **Today** (`/`) | First-run welcome, daily plan with "Why?", the teacher's feedback, "Done for today", the next songs of the path, the Tastentier, streak |
| **Path** (`/lernpfad`) | Strands and units, a lesson with text, figures and exercises, status |
| **Practice** (`/ueben/<id>`) | Piece or exercise: score, modes, tempo ladder, loop, result view with markings, history of attempts, replay |
| **Trainers** (`/trainer`) | Note reading, rhythm, intervals/chords, sight-reading, listening and playing back |
| **Pieces** (`/stuecke`) | Library; create your own pieces in the text format with a live preview; choose the challenge piece |
| **Teacher** (`/lehrer`) | Chat, view/lift directives, feedback history, view/delete the teacher's notes |
| **Progress** (`/fortschritt`) | "Your skills" from the learner profile; statistics: practice time, hit rate, reading-speed trend, stars, milestones, Tastentier stage |
| **Settings** (`/einstellungen`) | MIDI device, instrument profile, output, latency calibration, language, note names, daily and weekly goal, mascot animations, teacher status, account |

## Testing

```bash
npm run lint       # tsc --noEmit
npm test           # unit tests; the API tests run too when DATABASE_URL is set
npm run test:db    # the same with a throwaway PostgreSQL in Docker (random port)
npm run test:e2e   # builds the app and runs the end-to-end tests with the MIDI keyboard emulator
```

The end-to-end tests drive the system Chromium (`/usr/sbin/chromium`, or `CHROMIUM_PATH`) through `playwright-core`
against the real built server and a real PostgreSQL. The piano is played by `tools/midi-keyboard-emulator.ts`:

- It requires the kernel module `snd-virmidi`. Bytes written to `/dev/snd/midiC<card>D0` appear as the MIDI input
  "VirMIDI …" that Chromium offers through Web MIDI. The card is detected from `/proc/asound/cards`;
  `MIDI_EMU_DEV=/dev/snd/midiC1D0` overrides it.
- By default the emulator behaves like a common digital piano: note-on with velocity for the key press, **note-on
  with velocity 0** for the release, active sensing `0xFE` every 300 ms, the sustain pedal as CC64 with 127/0,
  humanly scattered velocities. It plays pieces in time with the app's metronome and can deliberately play too
  early, too late, wrong or not at all.
- Other instruments can be configured (`EmulatorOptions` or CLI switches): without velocity (`velocity: false`, a
  fixed value), release as a real note-off `0x8n` (`noteOff: 'note-off'`), running status, a limited range
  (`range`), any channel. `tests/e2e/instruments.e2e.ts` uses this to test a 49-key keyboard without velocity.
- Among the things tested: the device appears and is remembered; the note-reading drill with right and wrong answers
  and the stored SRS state; learn mode (including chords); play mode with perfect/good/ok/too late/too early/wrong;
  latency calibration; tempo ladder and stars after three clean runs; on-screen and computer keyboard; the daily
  plan without a teacher; the same state in a second browser profile; every page in English without a German word.
- The MIDI permission is preset in the test profile as a site setting. Playwright's `grantPermissions(['midi'])`
  alone is not enough for Chromium to deliver MIDI data to the page.

## Known limits

- The app sees keys, not hands. Posture, tension and fingering remain a matter for the checklists, the conversation
  with the teacher and, now and then, a human.
- One voice per hand per staff; polyphony within one hand is shown simplified.
- MusicXML import, offline operation and grading of pedalling are deliberately "later".
