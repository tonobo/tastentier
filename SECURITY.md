# Security policy

## Supported versions

Tastentier is developed on `main`. Security fixes go into `main` and the next image published as
`ghcr.io/tonobo/tastentier:latest`; older images are not patched.

## Reporting a vulnerability

Please do **not** open a public issue for a security problem.

Report it privately through GitHub: **Security → Report a vulnerability** on
<https://github.com/tonobo/tastentier/security/advisories/new>. Include what you found, how to
reproduce it and which version (image tag or commit) is affected.

This is a volunteer project without a guaranteed response time; expect a first answer within about
a week. Please give us reasonable time to publish a fix before disclosing details.

## Scope

In scope: the application (server, web client, user CLI), the container image, and the compose
files and Helm chart in `deploy/`.

Things worth knowing when you assess a finding:

- `AUTH_MODE=dev` and `AUTH_INSECURE_DEV=1` switch authentication off on purpose. They exist for
  local development and automated tests only.
- In `AUTH_MODE=forward` the app trusts identity headers from the addresses listed in
  `FORWARD_AUTH_TRUSTED_PROXIES`. A deployment that lists more than the proxy there is misconfigured.
- The Claude token or API key (`CLAUDE_CODE_OAUTH_TOKEN`, `ANTHROPIC_API_KEY`) belongs to the
  instance, not to a user. It is read from the environment and never sent to the browser.

## Secrets

Never commit a real `.env`, token or key. `.env.example` documents every variable with empty or
obviously fake values, and the tests use throwaway credentials only.
