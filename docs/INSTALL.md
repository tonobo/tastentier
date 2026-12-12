# Running Tastentier yourself

This guide gets Tastentier running with Docker Compose on a single machine (a laptop, a mini PC, a small server).
For Kubernetes there is a Helm chart – see [Kubernetes (Helm)](#kubernetes-helm) at the end.

> **The most important thing first: Web MIDI needs a secure context.**
> The browser only hands the piano to pages loaded from **`http://localhost`** or over **HTTPS**.
> `http://192.168.1.20:8080` or `http://my-server:8080` do **not** work – the page loads, but the piano never shows
> up. Unless Tastentier runs on the machine the piano is plugged into, it therefore always needs an HTTPS proxy in
> front of it ([Setting up HTTPS](#setting-up-https)).

## Contents

1. [Quick start](#quick-start)
2. [Piano and browser](#piano-and-browser)
3. [Setting up HTTPS](#setting-up-https)
4. [Sign-in](#sign-in)
5. [The teacher: token or API key](#the-teacher-token-or-api-key)
6. [Backup and restore](#backup-and-restore)
7. [Updating](#updating)
8. [Operations in detail](#operations-in-detail)
9. [Configuration reference](#configuration-reference)
10. [Kubernetes (Helm)](#kubernetes-helm)

## Quick start

Requirements: Docker with the Compose plugin (version 2.24 or newer, `docker compose version`), about 2 GB of free
disk space for the images, an x86-64 or ARM64 machine with Linux (or Docker Desktop).

```bash
git clone https://github.com/tonobo/tastentier.git
cd tastentier
cp .env.example .env          # change POSTGRES_PASSWORD; the rest is fine to start with
docker compose up -d          # pulls ghcr.io/tonobo/tastentier and starts app + PostgreSQL
```

Then open **<http://localhost:8080>** in the browser. The first visit shows "Create the first account" – this
account is the admin. Connect the piano by USB, confirm the browser's MIDI prompt and choose the device under
**Settings**. Without a piano everything can be tried with the on-screen keyboard and the computer keyboard.

The checkout is only needed for `docker-compose.yml`, `.env.example` and the examples under `deploy/compose/`. To
build the image from the source instead of pulling it, run `docker compose up -d --build` (takes a few minutes and a
few GB of disk space), or set `TASTENTIER_PULL_POLICY=build` in `.env`.

Check that everything is running:

```bash
docker compose ps             # app and db are "healthy"
docker compose logs -f app
```

The teacher (Claude) is off without a token; the app works completely without it. To set it up see
[The teacher](#the-teacher-token-or-api-key).

## Piano and browser

**Piano.** Every digital piano or keyboard that announces itself as a MIDI device over USB ("class compliant" –
practically every current instrument with a USB-B or USB-C socket labelled "USB to Host") works without drivers on
Linux, macOS, Windows, ChromeOS and Android. Older instruments with round DIN sockets need a USB-MIDI interface.
88 keys are not necessary; the curriculum of the first months gets by with 61.

**Browser.**

| Browser | Web MIDI |
|---|---|
| Chrome, Chromium, Edge, Brave, Vivaldi (desktop) | yes – **recommended** |
| Chrome on Android / ChromeOS | yes (piano through a USB OTG adapter) |
| Firefox (desktop) | yes, with restrictions: on first access Firefox asks to install a "site permission add-on"; devices are sometimes only recognised when they were connected before the browser started |
| Safari (macOS) and **all** browsers on iPhone/iPad | no – no Web MIDI |

**Operating system.**

- **Linux:** The browser talks to the device through ALSA. `aconnect -l` or `amidi -l` shows whether the system
  sees the piano. Browsers from Snap or Flatpak have no access to MIDI devices on some distributions – use a
  package of the distribution then.
- **macOS:** Works out of the box. The device is visible in "Audio MIDI Setup" → MIDI Studio.
- **Windows:** Works out of the box. If another program (a DAW, the manufacturer's software) has the device open,
  the browser may not get it – close the other program.

**If the piano does not show up:** check the address bar (`https://…` or `http://localhost…`?), check the page's
MIDI permission (the icon next to the address), connect the cable directly instead of through a hub, reload the page.

**Latency.** Calibrate once under **Settings → Latency calibration**, especially when the sound comes from the
browser and not from the piano.

## Setting up HTTPS

As long as browser and Tastentier run on the same machine, `http://localhost:8080` is enough – this is the default
(`TASTENTIER_BIND=127.0.0.1:8080`), and the app is then not reachable from outside at all. Every other case (server
in the basement, laptop at the piano) needs HTTPS.

### Option A: Caddy with an automatic certificate (included)

Requirement: a DNS name that points to the machine, and ports 80 and 443 reachable from outside (for Let's
Encrypt). In `.env`:

```ini
COMPOSE_FILE=docker-compose.yml:deploy/compose/https-caddy.yml
TASTENTIER_DOMAIN=tastentier.example.org
```

```bash
docker compose up -d
```

Caddy obtains and renews the certificate itself. The app is then only reachable through Caddy (port 8080 is no
longer published), and the session cookie is set with `Secure`.

**Home network only, without a public domain:** enable the line `tls internal` in `deploy/compose/Caddyfile` and
use a name as `TASTENTIER_DOMAIN` that the devices in your network resolve (for example `tastentier.home.arpa`).
Caddy then issues a certificate from its own CA, whose root certificate has to be imported once on every device:

```bash
docker compose cp caddy:/data/caddy/pki/authorities/local/root.crt caddy-root.crt
```

### Option B: an existing reverse proxy

If a proxy with HTTPS is already running (nginx, Traefik, Caddy, a NAS, …), point it at `http://127.0.0.1:8080`.
Things to keep in mind:

- The teacher chat streams with server-sent events: **no buffering** for `/api/teacher/run` and a read timeout of
  at least 5 minutes (nginx: `proxy_buffering off; proxy_read_timeout 300s;`).
- In `local` mode set `COOKIE_SECURE=1` in `.env`.
- If the proxy runs in another container, use a shared Docker network instead of the published port.

### Option C: a tunnel

Services such as Tailscale (`tailscale serve`) or a Cloudflare Tunnel also provide HTTPS and point at
`http://127.0.0.1:8080`.

## Sign-in

`AUTH_MODE` in `.env` decides who signs users in. Changing the mode changes the user IDs (`local:<uuid>`,
`fwd:<name>`, OIDC `sub`) – practice data does not move with them. So decide at the beginning.

| Mode | For | User ID |
|---|---|---|
| `local` | **Default.** User name and password directly in the app | `local:<uuid>` |
| `forward` | A reverse proxy with single sign-on signs in and sets headers (Authentik, oauth2-proxy, Authelia) | `fwd:<user name>` |
| `oidc` | A gateway passes on a signed JWT; the app verifies it itself | the token's `sub` |
| `dev` | No sign-in, one fixed user – for development only, never on a network | value of `DEV_USER` |

If `AUTH_MODE` is not set: `oidc` when `OIDC_ISSUER` is set; otherwise `dev` when `DEV_USER` (or
`AUTH_INSECURE_DEV=1`) is set; otherwise `local`. There is never an open instance without sign-in by accident.

The web app asks `GET /api/auth/info` (reachable without sign-in) and shows the sign-in page in `local` mode;
in the other modes a missing sign-in produces the notice "Not signed in – please sign in through the portal".

### `local` – accounts in the app

- First visit: "Create the first account"; this account is the admin. If you do not want to leave the setup page
  open, create the admin account with `LOCAL_ADMIN_USER` and `LOCAL_ADMIN_PASSWORD` in `.env` (only effective as
  long as there is no account yet – changing the variables later does not change a password).
- Admins create further users under *Settings → Account*, reset passwords and delete accounts (including their
  progress). Everyone can change their own password and sign out there. The same on the command line:

  ```bash
  docker compose exec app node dist/server/cli.js user list
  docker compose exec app node dist/server/cli.js user add alex [--admin] [--generate]   # asks for the password or reads it from stdin
  docker compose exec app node dist/server/cli.js user passwd alex [--generate]          # forgot the password; signs the account out everywhere
  docker compose exec app node dist/server/cli.js user delete alex                       # deletes account and progress
  ```

  `--generate` creates a random password and prints it. `user passwd` always helps when a password is lost and no
  admin is at hand.
- The command line speaks the language of the shell (`LANG`, `LC_ALL`); `TASTENTIER_LANG=de` or `=en` fixes it,
  e.g. `docker compose exec -e TASTENTIER_LANG=en app node dist/server/cli.js user list`.
- `ALLOW_SIGNUP=1` lets anyone who reaches the page create an account for themselves (default: off).
- Everyone chooses the language of the app (German or English) themselves: on the sign-in page or under
  *Settings → Sprache / Language*. The default is the language of the browser.
- How it works: passwords are stored as scrypt hashes (`node:crypto`), sessions as a random token in the cookie
  `tastentier_session` (`HttpOnly`, `SameSite=Lax`, `Secure` over HTTPS); the database only holds its SHA-256. A
  session expires 30 days after its last use (`SESSION_TTL_DAYS`). Five failed attempts per address and user name
  lock the sign-in for 15 minutes (counter in memory). Behind a reverse proxy list it in `TRUSTED_PROXIES`, so that
  the address counted is the client's (from `X-Forwarded-For`), not the proxy's. Writing requests need `Content-Type: application/json` or the
  header `X-Requested-With` – a foreign page can send neither (CSRF protection).
- Behind a TLS proxy the proxy should set `X-Forwarded-Proto: https`, or set `COOKIE_SECURE=1` (the Caddy examples
  do).

### `forward` – sign-in by the reverse proxy

The proxy only lets signed-in requests through and writes the user into headers. The app believes these headers
**only** when the TCP connection comes from an address in `FORWARD_AUTH_TRUSTED_PROXIES`; without that list the
server does not start, and every other sender gets 401. `X-Forwarded-For` plays no part in this. A request in which
the user header arrives twice is rejected.

| Variable | Default | |
|---|---|---|
| `FORWARD_AUTH_TRUSTED_PROXIES` | – (**required**) | IPs/networks of the proxy, comma-separated |
| `FORWARD_AUTH_USER_HEADER` | `X-authentik-username` | User name (becomes the ID `fwd:<name>`) |
| `FORWARD_AUTH_NAME_HEADER` | `X-authentik-name` | Display name |
| `FORWARD_AUTH_EMAIL_HEADER` | `X-authentik-email` | E-mail |
| `FORWARD_AUTH_LOGOUT_URL` | – | Target of the sign-out link |

Two rules that make this safe:

1. **The app's port must not be published.** Requests through a published port come from the gateway address of the
   Docker network as far as the app can tell. If you trust a whole Docker network and leave the port open, anyone on
   the machine (or the network) can pose as any user with a header they set themselves. So: list only the **one
   address of the proxy** and remove the app's `ports`.
2. **The proxy must discard these headers from the client** before it sets its own.

**Caddy + Authentik (included).** In Authentik create a proxy provider in the mode "Forward auth (single
application)" with the external URL `https://tastentier.example.org`, assign it to an application and add it to the
(embedded) outpost. Then in `.env`:

```ini
COMPOSE_FILE=docker-compose.yml:deploy/compose/forward-auth-authentik.yml
TASTENTIER_DOMAIN=tastentier.example.org
AUTHENTIK_OUTPOST=http://authentik-server:9000
```

The file [`deploy/compose/forward-auth-authentik.yml`](../deploy/compose/forward-auth-authentik.yml) sets
`AUTH_MODE=forward`, removes the published port, gives Caddy the fixed address `172.30.87.2` in a network of its own
and lists exactly that address as trusted. The [`Caddyfile.forward-auth`](../deploy/compose/Caddyfile.forward-auth)
deletes `X-Authentik-*` from the client's request and takes the headers only from the outpost's response. If
Authentik runs in another compose project, attach its network to the service `caddy` as an external network; for an
outpost behind `https://`, enable the commented-out `header_up Host …` lines in the Caddyfile.

**Traefik (ForwardAuth).** Point the middleware at the outpost and pass the headers on; as above, Traefik needs a
fixed address that is listed in `FORWARD_AUTH_TRUSTED_PROXIES`:

```yaml
# labels on the service app (excerpt)
- traefik.http.routers.tastentier.rule=Host(`tastentier.example.org`)
- traefik.http.routers.tastentier.middlewares=authentik@docker
- traefik.http.services.tastentier.loadbalancer.server.port=8080
- traefik.http.middlewares.authentik.forwardauth.address=http://authentik-server:9000/outpost.goauthentik.io/auth/traefik
- traefik.http.middlewares.authentik.forwardauth.trustForwardHeader=true
- traefik.http.middlewares.authentik.forwardauth.authResponseHeaders=X-authentik-username,X-authentik-name,X-authentik-email
```

In addition the path `/outpost.goauthentik.io/` needs a router of its own to the outpost (see the Authentik
documentation, "Traefik"). For Authelia the headers are `Remote-User`, `Remote-Name`, `Remote-Email`.

**oauth2-proxy** (in front of Google, GitHub, Keycloak, …) as a proxy directly in front of the app
(`--upstream=http://app:8080`): it sets `X-Forwarded-User`, `X-Forwarded-Preferred-Username` and
`X-Forwarded-Email`. In `.env`:

```ini
AUTH_MODE=forward
FORWARD_AUTH_TRUSTED_PROXIES=<IP of the oauth2-proxy container>
FORWARD_AUTH_USER_HEADER=X-Forwarded-Preferred-Username
FORWARD_AUTH_NAME_HEADER=X-Forwarded-Preferred-Username
FORWARD_AUTH_EMAIL_HEADER=X-Forwarded-Email
FORWARD_AUTH_LOGOUT_URL=https://tastentier.example.org/oauth2/sign_out
```

### `oidc` – a JWT from an existing gateway

For environments in which a gateway (Envoy Gateway with an OIDC policy, oauth2-proxy with
`--pass-authorization-header`, an API gateway) handles the sign-in and passes `Authorization: Bearer <JWT>` on to
the app. The app does not trust the header blindly: it loads the issuer's discovery document, fetches the keys from
its `jwks_uri` and verifies signature, `iss`, `exp` and audience itself – so it must be able to reach the issuer
over HTTPS. Everything else gets 401.

```ini
AUTH_MODE=oidc
OIDC_ISSUER=https://id.example.org/application/o/tastentier/
OIDC_AUDIENCE=tastentier        # client ID of the application; * = do not check the audience
```

The user is the token's `sub`; the display name comes from `preferred_username`, `name` or `email`. The gateway has
to pass on a **JWT** (ID token or JWT access token), not an opaque access token.

### `dev` – development and tests

`DEV_USER` signs in one user without a token; `AUTH_INSECURE_DEV=1` accepts unsigned JWTs (tests). The server warns
loudly on start. Never run this reachable from a network.

## The teacher: token or API key

The teacher runs on the server and needs access to Claude. **This access applies to the whole instance**, not per
user: all accounts of an instance draw on the same quota.

| Situation | Recommendation | Variable in `.env` |
|---|---|---|
| Your own instance, just for you, with a Claude subscription (Pro/Max) | subscription token | `CLAUDE_CODE_OAUTH_TOKEN` |
| An instance for several people (family, team) | API key from the Claude Console, billed by usage | `ANTHROPIC_API_KEY` |
| Without it for now | set nothing – the daily plan comes from the built-in generator | – |

So people who want to use Tastentier are best served by **an instance of their own with their own token** each. A
personal subscription token is not meant to be shared by several people; for shared instances the API key is the
right way. Whether a subscription token is intended for a self-built app at all is not spelled out in Anthropic's
documentation – the API key is the robust route, and the two are interchangeable through the environment.

**Creating a subscription token** (on any machine with the Claude Code CLI installed):

```bash
claude setup-token        # sign in in the browser; prints a token valid for about a year
```

Put the token into `.env` as `CLAUDE_CODE_OAUTH_TOKEN=…`, then `docker compose up -d`. Under **Settings** the app
shows "Teacher runs on: subscription / API key / off".

- If both variables are set, **the API key wins**.
- The subscription shares its limits with Claude Code. When the limit is reached or the token has expired, the app
  shows a readable message ("renew the token") and stays fully usable. An expired token or a blocked account: the
  model is not tried again for two hours, feedback comes from the built-in rules in the meantime. The usage limit:
  automatic reviews wait an hour and are then written by the teacher. A timeout or an unreachable API: the review is
  tried again after 2 and 15 minutes before the rules write it (an explicit "Done for today" gets the rules' feedback
  at once, replaced by the teacher's once a later try succeeds). Background jobs live in the database: a restart or
  a second replica neither loses nor doubles them.
- Models: `TEACHER_MODEL` (chat, review after practising) and `TEACHER_MODEL_DEEP` (weekly letter, progress
  check). `TEACHER_REVIEWS_PER_DAY` and `TEACHER_MAX_TURNS` bound the cost per user; all knobs are in
  [`.env.example`](../.env.example) and the [configuration reference](#configuration-reference).
- The app needs outbound HTTPS to `api.anthropic.com` for this.
- What the teacher can do: it runs through the Claude Agent SDK with its own tools on the practice data and – in the
  chat only – the built-in `WebSearch` and `WebFetch` (to find explanations and short videos; `TEACHER_WEB=0` turns
  them off). No shell, no files, no edits. Its lasting memory is the notes; chats are threads the user can start
  anew, archive and delete on the *Teacher* page (archived chats are deleted after 30 days).
- The Agent SDK starts the Claude CLI as a subprocess. It ships as a native binary in an optional npm dependency
  (`@anthropic-ai/claude-agent-sdk-linux-x64`, or `-musl` on Alpine, about 430 MB) and needs a writable `HOME` – in
  the container `HOME=/tmp`. The app writes nothing else to the file system. The subprocess only gets a small
  selection of environment variables; `DATABASE_URL` is not among them.

## Backup and restore

All data (accounts, settings, practice history, the teacher's notes) lives in PostgreSQL, in the Docker volume
`tastentier_db`. The app itself stores nothing.

**Backup** (possible while running):

```bash
docker compose exec -T db pg_dump -U tastentier -d tastentier --clean --if-exists \
  | gzip > tastentier-$(date +%F).sql.gz
```

Regularly with cron, for example daily at 3 a.m., keeping 14 days:

```cron
0 3 * * * cd /opt/tastentier && docker compose exec -T db pg_dump -U tastentier -d tastentier --clean --if-exists | gzip > backup/tastentier-$(date +\%F).sql.gz && find backup -name 'tastentier-*.sql.gz' -mtime +14 -delete
```

Also back up the file `.env` (password, token).

**Restore** (also on a new machine: put `.env` back first, then):

```bash
docker compose up -d db                      # the database only
docker compose stop app                      # if the app is running
gunzip -c tastentier-2026-01-31.sql.gz \
  | docker compose exec -T db psql -v ON_ERROR_STOP=1 -U tastentier -d tastentier
docker compose up -d
```

The backup replaces the existing state completely. A backup from an older Tastentier version is fine – the app
applies missing migrations on start.

**Changing the database password later:** `POSTGRES_PASSWORD` only takes effect on the very first start.
Afterwards change it in the database first, then in `.env`:

```bash
docker compose exec db psql -U tastentier -d tastentier -c "ALTER USER tastentier PASSWORD 'newPassword'"
# adjust POSTGRES_PASSWORD in .env
docker compose up -d
```

## Updating

```bash
# back up first (see above)
git pull                      # new compose files and examples
docker compose pull
docker compose up -d
docker image prune -f         # clear away old images
```

`latest` follows the main branch. For reproducible updates pin a release or a commit in `.env`, e.g.
`TASTENTIER_IMAGE=ghcr.io/tonobo/tastentier:1.0.0`. If you build the image yourself, use
`docker compose build --pull && docker compose up -d` instead of `pull`.

Database migrations run **automatically when the app starts** (table `schema_migrations`); there is no separate
migration step. Going back to an older version after a migration is not supported – that is what the backup is for.
PostgreSQL stays on major version 18; changing the major version needs a dump and a restore into a new volume.

## Operations in detail

- **Services:** `app` (Node 24, one process, port 8080) and `db` (PostgreSQL 18). Both start by themselves after a
  reboot (`restart: unless-stopped`).
- **Health checks:** `GET /healthz` (process alive) and `GET /readyz` (database reachable, otherwise 503). Compose
  starts the app only once the database is ready; in addition the app waits up to 60 seconds for the database on
  start.
- **Hardening:** the app runs as the user `node` (uid 1000) without capabilities on a read-only file system; only
  `/tmp` (tmpfs) is writable, which the Claude CLI needs as `HOME`. The database is only reachable inside the
  compose network, not from the host.
- **Resources:** the app itself is frugal; during a teacher request the Claude CLI starts as a subprocess and
  briefly needs a few hundred MB of additional RAM (the Helm chart sets the limit to 1.5 GB). Because of the bundled
  Claude CLI (about 430 MB) the image is considerably larger than the app itself.
- **Without Docker:** `npm ci && npm run build`, then `node dist/server/index.js` with `DATABASE_URL` set (Node
  ≥ 24; tested with PostgreSQL 18). At run time only the `dependencies` are needed (`npm ci --omit=dev`). All
  variables from `.env.example` apply in the same way.
- **Removing everything:** `docker compose down` keeps the data; `docker compose down -v` **deletes** the database.

## Configuration reference

All settings are environment variables. With compose they go into `.env` ([`.env.example`](../.env.example) lists
them with comments); the compose-only variables are `POSTGRES_PASSWORD`, `TASTENTIER_BIND`, `TASTENTIER_IMAGE`,
`TASTENTIER_PULL_POLICY`, `POSTGRES_IMAGE`, `COMPOSE_FILE`, `TASTENTIER_DOMAIN` and `AUTHENTIK_OUTPOST`.

| Variable | Meaning |
|---|---|
| `DATABASE_URL` | **Required** (set by compose). PostgreSQL connection |
| `PORT` | Port of the server, default `8080` |
| `AUTH_MODE` | Sign-in method: `oidc`, `forward`, `local` or `dev` (see [Sign-in](#sign-in)). Unset: `oidc` when `OIDC_ISSUER` is set, `dev` with `DEV_USER` (or `AUTH_INSECURE_DEV=1`), otherwise `local` |
| `OIDC_ISSUER` | `oidc`: issuer of the gateway, e.g. `https://id.example.org/application/o/tastentier/`. Switches JWT verification on |
| `OIDC_AUDIENCE` | `oidc`: expected audience, default `gateway-oidc`. Empty or `*`: the audience is not checked |
| `FORWARD_AUTH_TRUSTED_PROXIES` | `forward`: **required.** IPs/CIDRs of the reverse proxy, comma-separated (e.g. `172.30.87.2` or `10.42.0.0/16,fd00::/8`). User headers are only believed from there |
| `FORWARD_AUTH_USER_HEADER` | `forward`: header with the user name, default `X-authentik-username` (e.g. `Remote-User`, `X-Forwarded-User`) |
| `FORWARD_AUTH_NAME_HEADER`, `FORWARD_AUTH_EMAIL_HEADER` | `forward`: display name and e-mail, default `X-authentik-name` and `X-authentik-email` |
| `FORWARD_AUTH_LOGOUT_URL` | `forward`: target of "Sign out" in the settings (optional) |
| `ALLOW_SIGNUP` | `local`: `1` lets anyone create an account on the sign-in page. Default: off |
| `LOCAL_ADMIN_USER`, `LOCAL_ADMIN_PASSWORD` | `local`: creates the first admin account on start as long as there is no account yet (instead of the setup in the browser) |
| `COOKIE_SECURE` | `local`: `1`/`0` forces or forbids the `Secure` attribute of the session cookie. Default: automatic (with HTTPS or `X-Forwarded-Proto: https`) |
| `SESSION_TTL_DAYS` | `local`: lifetime of a session without activity, default `30` |
| `TRUSTED_PROXIES` | `local`: IPs/CIDRs of the reverse proxy, comma-separated. From there the client address for the sign-in rate limit is taken from `X-Forwarded-For`. Default: none (the TCP peer counts) |
| `AUTH_INSECURE_DEV` | `dev`: `1` accepts unsigned JWTs – for tests only |
| `DEV_USER` | `dev`: local user without sign-in – for development only |
| `CLAUDE_CODE_OAUTH_TOKEN` | Subscription token from `claude setup-token` |
| `ANTHROPIC_API_KEY` | API key. If both are set, **the API key wins** |
| `TEACHER_MODEL` | Model of the teacher for session reviews and chat, default `claude-sonnet-5-5` |
| `TEACHER_MODEL_DEEP` | Model for the weekly letter and the progress check, default: same as `TEACHER_MODEL` |
| `TEACHER_MAX_TURNS`, `TEACHER_TIMEOUT_MS` | Limits per teacher request, default `12` and `180000` |
| `TEACHER_JOB_MAX_TURNS` | Steps per background job (session review, weekly letter, progress check), default `8` |
| `TEACHER_REVIEWS_PER_DAY` | Automatic session reviews per user and day, default `3` |
| `TEACHER_SESSION_IDLE_MIN`, `TEACHER_SESSION_MIN_MIN` | A session counts as finished after this many minutes without a recording (default `20`) and is reviewed from this many minutes of practice (default `5`) |
| `TEACHER_TICK_SEC` | Interval of the scheduler that looks for finished sessions, default `60` (`0` = off) |
| `TEACHER_JOB_ATTEMPTS` | Runs of the model per background job before the rules write the feedback, default `3` |
| `TEACHER_JOB_RETRY_MIN` | Minutes to wait before the next run after a transient failure (timeout, not reachable), comma-separated, the last value repeats; default `2,15` |
| `TEACHER_JOB_RATE_LIMIT_RETRY_MIN` | Minutes to wait after the usage limit was reached (other jobs of the learner wait as well), default `60` |
| `TEACHER_STUB` | `1`: deterministic stand-in for the model (end-to-end tests, trying things out locally) |
| `TEACHER_THINKING` | `0`: no extended thinking in chat answers (default: adaptive thinking, shown summarised and collapsed in the chat) |
| `TEACHER_WEB` | `0`: the chat teacher has no web search (default: the built-in `WebSearch` and `WebFetch` tools are on in chat runs, used without asking, e.g. to find short videos; background jobs never have them) |
| `TEACHER_CHAT_MODELS` | Models the learner can choose per chat thread, comma-separated; default `claude-sonnet-5-5,claude-opus-5-5,claude-haiku-5-5,claude-fable-5-2` (`TEACHER_MODEL` is always included and the default; background jobs keep `TEACHER_MODEL` / `TEACHER_MODEL_DEEP`) |
| `TEACHER_LOCAL_AUTH` | `1`: use the sign-in of a locally logged-in Claude CLI (development without a container only) |
| `APP_TIMEZONE` | Time zone for "usual practice time" in the learner profile, default `Europe/Berlin` |
| `LOG_LEVEL` | `info` (default), `debug`, `warn`, `silent` |
| `TASTENTIER_LANG` | Language of the command line (`cli.js user …`): `de` or `en`. Unset: the language of the shell (`LC_ALL`, `LC_MESSAGES`, `LANG`), otherwise English |

## Kubernetes (Helm)

The chart is in [`deploy/helm/tastentier`](../deploy/helm/tastentier). It does not bring a database but expects a
secret with the connection URI (for example from CloudNativePG).

```yaml
# values.yaml (minimal example)
image:
  repository: ghcr.io/tonobo/tastentier     # the default; point it at your own registry if you build yourself
  tag: latest
database:
  secretName: tastentier-db-app                   # secret with the key `uri`
  secretKey: uri
auth:
  mode: local                                     # or oidc / forward, see below
  local:
    cookieSecure: true
teacher:
  secretName: tastentier-teacher                  # optional: CLAUDE_CODE_OAUTH_TOKEN / ANTHROPIC_API_KEY
ingress:
  enabled: true
  className: nginx
  host: tastentier.example.org
  annotations:
    cert-manager.io/cluster-issuer: letsencrypt
```

```bash
helm upgrade --install tastentier deploy/helm/tastentier -n tastentier --create-namespace -f values.yaml
```

| Value | Meaning |
|---|---|
| `image.repository`, `image.tag` | The image, default `ghcr.io/tonobo/tastentier` |
| `auth.mode` | `oidc`, `forward`, `local`, `dev`; empty = the app decides as described above |
| `auth.oidcIssuer`, `auth.oidcAudience` | Mode `oidc` |
| `auth.forward.trustedProxies` (required in this mode), `.userHeader`, `.nameHeader`, `.emailHeader`, `.logoutUrl` | Mode `forward`; list the pod addresses of the ingress controller or proxy as trusted and restrict access to the pod to them with a NetworkPolicy |
| `auth.local.allowSignup`, `.cookieSecure`, `.adminSecretName` | Mode `local`; the admin secret contains `LOCAL_ADMIN_USER` and `LOCAL_ADMIN_PASSWORD` |
| `teacher.model`, `teacher.modelDeep`, `teacher.secretName` | Models and secret of the teacher |
| `ingress.enabled`, `.className`, `.host`, `.annotations`, `.tls.enabled`, `.tls.secretName` | Optional ingress; leave it off when a Gateway/HTTPRoute is maintained elsewhere |
| `extraEnv` | Further environment variables (list in Kubernetes format) |

Web MIDI needs HTTPS here as well, so terminate TLS at the ingress or gateway. User management in the cluster:
`kubectl exec deploy/tastentier -- node dist/server/cli.js user list`.
