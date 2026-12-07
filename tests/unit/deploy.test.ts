// Guards the self-hosting files: .env.example has to document every variable the server reads,
// and compose/helm have to speak the auth contract (AUTH_MODE and friends).
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const root = path.resolve(import.meta.dirname, '../..');
const read = (p: string) => readFileSync(path.join(root, p), 'utf8');

function sources(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const p = path.join(dir, name);
    if (statSync(p).isDirectory()) return sources(p);
    return p.endsWith('.ts') ? [p] : [];
  });
}

// set by the server itself for the Claude CLI subprocess, or internal to tests
const INTERNAL = new Set(['HOME', 'WEB_DIR', 'DISABLE_AUTOUPDATER', 'DISABLE_TELEMETRY', 'DISABLE_ERROR_REPORTING', 'CLAUDE_AGENT_SDK_CLIENT_APP']);

const AUTH_CONTRACT = [
  'AUTH_MODE',
  'OIDC_ISSUER',
  'OIDC_AUDIENCE',
  'FORWARD_AUTH_USER_HEADER',
  'FORWARD_AUTH_NAME_HEADER',
  'FORWARD_AUTH_EMAIL_HEADER',
  'FORWARD_AUTH_TRUSTED_PROXIES',
  'FORWARD_AUTH_LOGOUT_URL',
  'LOCAL_ADMIN_USER',
  'LOCAL_ADMIN_PASSWORD',
  'ALLOW_SIGNUP',
  'COOKIE_SECURE',
  'DEV_USER',
];

const tracked = (dir: string): string[] =>
  readdirSync(path.join(root, dir), { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? tracked(path.join(dir, e.name)) : [path.join(dir, e.name)]));

describe('repository hygiene', () => {
  it('builds on GitHub Actions only and publishes to ghcr.io under the repository name', () => {
    expect(existsSync(path.join(root, '.gitlab-ci.yml'))).toBe(false);
    const image = read('.github/workflows/image.yml');
    expect(image).toContain('images: ghcr.io/${{ github.repository }}');
    expect(image).toContain('platforms: linux/amd64,linux/arm64');
    expect(image).toMatch(/packages: write/);
    // no personal access tokens: the workflow token is enough for ghcr.io
    for (const wf of tracked('.github/workflows')) expect([...read(wf).matchAll(/secrets\.(\w+)/g)].map((m) => m[1]).filter((s) => s !== 'GITHUB_TOKEN'), wf).toEqual([]);
  });

  it('workflows pin every action to a version', () => {
    for (const wf of tracked('.github/workflows')) {
      for (const m of read(wf).matchAll(/uses:\s*(\S+)/g)) expect(m[1], wf).toMatch(/@v\d+(\.\d+)*$|@[0-9a-f]{40}$/);
    }
  });

  it('is MIT licensed, consistently', () => {
    expect(read('LICENSE')).toMatch(/^MIT License\n\nCopyright \(c\) \d{4} Tastentier contributors\n/);
    const pkg = JSON.parse(read('package.json'));
    expect(pkg.license).toBe('MIT');
    expect(pkg.private).toBe(true);
    expect(pkg.repository.url).toMatch(/^git\+https:\/\/github\.com\/[\w.-]+\/tastentier\.git$/);
    expect(read('Dockerfile')).toMatch(/org\.opencontainers\.image\.source="https:\/\/github\.com\/[\w.-]+\/tastentier"/);
    expect(read('Dockerfile')).toContain('org.opencontainers.image.licenses="MIT"');
  });

  it('ignores local secrets in git and in the image build context', () => {
    for (const f of ['.gitignore', '.dockerignore']) {
      const lines = read(f).split('\n');
      for (const entry of ['.env', '.env.*', '!.env.example']) expect(lines, f).toContain(entry);
    }
  });
});

describe('self-hosting files', () => {
  const envExample = read('.env.example');
  const documented = new Set([...envExample.matchAll(/^#?([A-Z][A-Z0-9_]*)=/gm)].map((m) => m[1]));

  it('.env.example documents every environment variable the server reads', () => {
    const used = new Set<string>();
    for (const file of sources(path.join(root, 'src/server'))) {
      for (const m of readFileSync(file, 'utf8').matchAll(/\benv\.([A-Z][A-Z0-9_]*)/g)) used.add(m[1]!);
    }
    const missing = [...used].filter((v) => !INTERNAL.has(v) && !documented.has(v)).sort();
    expect(missing).toEqual([]);
  });

  it('.env.example covers the auth contract and defaults to local accounts', () => {
    expect(AUTH_CONTRACT.filter((v) => !documented.has(v))).toEqual([]);
    expect(envExample).toMatch(/^AUTH_MODE=local$/m);
    // secrets stay commented out
    expect(envExample).not.toMatch(/^(CLAUDE_CODE_OAUTH_TOKEN|ANTHROPIC_API_KEY|LOCAL_ADMIN_PASSWORD)=\S/m);
  });

  it('docker-compose.yml binds to localhost by default and keeps the database on a volume', () => {
    const compose = read('docker-compose.yml');
    // the published image by default, a local build stays possible
    expect(compose).toMatch(/image: \$\{TASTENTIER_IMAGE:-ghcr\.io\/[\w.-]+\/tastentier:latest\}\n/);
    expect(compose).toMatch(/^    build: \.$/m);
    expect(compose).toContain('pull_policy: ${TASTENTIER_PULL_POLICY:-missing}');
    expect(compose).toContain('${TASTENTIER_BIND:-127.0.0.1:8080}:8080');
    // PostgreSQL 18 keeps PGDATA below /var/lib/postgresql/<major>; mounting …/data would lose the data
    expect(compose).toMatch(/- db:\/var\/lib\/postgresql\n/);
    expect(compose).toContain('condition: service_healthy');
  });

  it('the forward-auth example never publishes the app port and trusts only the proxy address', () => {
    const fwd = read('deploy/compose/forward-auth-authentik.yml');
    expect(fwd).toContain('ports: !reset []');
    expect(fwd).toContain('FORWARD_AUTH_TRUSTED_PROXIES: ${EDGE_CADDY_IP:-172.30.87.2}');
    expect(fwd).toContain('ipv4_address: ${EDGE_CADDY_IP:-172.30.87.2}');
    expect(read('deploy/compose/Caddyfile.forward-auth')).toContain('request_header -X-Authentik-*');
  });

  it('the helm chart defaults to the published image and wires the auth modes', () => {
    const values = read('deploy/helm/tastentier/values.yaml');
    expect(values).toMatch(/^  repository: ghcr\.io\/[\w.-]+\/tastentier$/m);
    const deployment = read('deploy/helm/tastentier/templates/deployment.yaml');
    for (const v of ['AUTH_MODE', 'OIDC_ISSUER', 'OIDC_AUDIENCE', 'FORWARD_AUTH_TRUSTED_PROXIES', 'FORWARD_AUTH_USER_HEADER', 'FORWARD_AUTH_NAME_HEADER', 'FORWARD_AUTH_EMAIL_HEADER', 'FORWARD_AUTH_LOGOUT_URL', 'ALLOW_SIGNUP', 'COOKIE_SECURE']) {
      expect(deployment).toContain(`name: ${v}`);
    }
  });
});
