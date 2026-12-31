<p align="center">
  <img src="../../mockatoo-logo.png" alt="Mockatoo" width="128" height="128">
</p>

<h1 align="center">Mockatoo</h1>

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="../../readme-headline-dark.svg">
    <img src="../../readme-headline-light.svg" alt="Test Google, Microsoft, GitHub, Apple, Discord, LinkedIn, X and Facebook sign-in in CI, without getting blocked. One free OAuth provider for agentic development, E2E tests, and CI. No app registration, no bot checks, no fragile workarounds." width="880">
  </picture>
</p>

<p align="center">
  English · <a href="https://github.com/mockatoo/connectors/blob/main/packages/cli/README.pt-BR.md">Português (Brasil)</a> · <a href="https://github.com/mockatoo/connectors/blob/main/packages/cli/README.es.md">Español</a> · <a href="https://github.com/mockatoo/connectors/blob/main/packages/cli/README.fr.md">Français</a> · <a href="https://github.com/mockatoo/connectors/blob/main/packages/cli/README.ja.md">日本語</a> · <a href="https://github.com/mockatoo/connectors/blob/main/packages/cli/README.zh-Hans.md">简体中文</a>
</p>

<p align="center">
  <a href="https://github.com/mockatoo/connectors/actions/workflows/ci.yml"><img src="https://github.com/mockatoo/connectors/actions/workflows/ci.yml/badge.svg" alt="CI"></a>
</p>

<p align="center">
  <a href="https://mockatoo.globalunderdog.com">Website</a> ·
  <a href="https://mockatoo.globalunderdog.com/docs">Documentation</a> ·
  <a href="https://github.com/mockatoo/connectors">Connectors</a> ·
  <a href="https://app.mockatoo.globalunderdog.com">Create a free test account</a>
</p>

# @mockatoo/mockatoo

Set up Mockatoo test sign-in in an app. `init` installs the matching connector
(`@mockatoo/connect-better-auth` or `@mockatoo/connect-authjs`), then `login`
writes a test account's `MOCKATOO_TEST_EMAIL` and `MOCKATOO_TEST_PASSWORD` to `.env.local`.

```sh
npx -y @mockatoo/mockatoo@latest init
```

`init` also offers the [Mockatoo skill](https://github.com/mockatoo/connectors/blob/main/skills/mockatoo/SKILL.md),
which teaches a coding agent the rest of the setup. At a terminal it asks first.
A coding agent or CI is never asked: pass `--install-skill` to install the skill
there, or `--no-install-skill` to skip it.

```sh
npx -y @mockatoo/mockatoo@latest init --install-skill
```

Under a coding agent or CI, the command prints a sign-in link and exits.
After signing in, the page shows a login code (`mka_…`). Paste it into the terminal, or run:

```sh
npx -y @mockatoo/mockatoo@latest login mka_…
```

Options: `-e, --env-file <path>` picks the env file (default `.env.local`).
`--framework better-auth|authjs` is needed when the app uses both or neither.

The CLI uses the hosted service automatically. For Mockatoo's own development, set `MOCKATOO_URL` before running the CLI and starting your app; both connector packages read the same environment override.

Production code must not use Mockatoo. Keep the connector behind a non-production check.

## Free local mock for CI

Start the offline GitHub mock and export its variables before Playwright starts
its web server. A wrapper keeps the app process and tests on the same URL:

```sh
npx --yes --package @mockatoo/mockatoo mockatoo local --port 4010 &
MOCK_PID=$!
trap 'kill "$MOCK_PID"' EXIT
export MOCKATOO_URL=http://127.0.0.1:4010
export MOCKATOO_TEST_EMAIL=test@example.com
export MOCKATOO_TEST_PASSWORD=local
npx playwright test
```

For an in-process setup, `startLocalMock()` can run in Playwright `globalSetup`,
but start it from a separate launcher before invoking Playwright when the
configured `webServer` needs the environment; `globalSetup` runs after that
server starts. The library API is available for such a launcher:

```ts
const mock = await startLocalMock({ port: 0 });
process.env.MOCKATOO_URL = mock.url;
process.env.MOCKATOO_TEST_EMAIL = mock.email;
process.env.MOCKATOO_TEST_PASSWORD = "local";
```

The mock supports GitHub's happy path only; unsupported providers and error cases
link to hosted Mockatoo.

## Supabase

`supabase init` registers Mockatoo's Google, Microsoft and Apple sign-in as custom
OIDC providers on a Supabase project, reading the local stack's URL and secret key
from `supabase status`, or `npx supabase status` when no `supabase` is on your `PATH`:

```sh
npx -y @mockatoo/mockatoo@latest supabase init
```

`--providers google,microsoft` registers a subset (default: all three). For a hosted
project, pass `--url https://<project-ref>.supabase.co` and a secret key via
`--secret-key` or `SUPABASE_SECRET_KEY`. Never run it against a production project:
the Mockatoo client secret is public. `supabase db reset` deletes custom providers,
so rerun the command afterwards.

## Troubleshooting

Find documented fixes for a pasted error, or pipe it on stdin:

```sh
npx -y @mockatoo/mockatoo@latest troubleshoot "<error>"
```

Use `--json` for machine-readable output and report the result with
`mockatoo troubleshoot --fixed <page>#<number>` or `--fixed none`. Set
`MOCKATOO_TROUBLESHOOT_URL` to override the API endpoint during development.

## Telemetry

Anonymous CLI usage telemetry (`cli_command_run` with `command`, `framework`, `success`, `error_kind`, `cli_version`, `node_version`, `os`, `agent`, and a random install ID in `~/.config/mockatoo/telemetry.json`) is sent only after you confirm on `/cli` or opt in. It never includes emails, passwords, login codes, file paths, or `.env` contents.

Manage with `mockatoo telemetry status|enable|disable`. Always off when `DO_NOT_TRACK=1`, `MOCKATOO_TELEMETRY_DISABLED=1`, or `CI` is set; opt in via env with `MOCKATOO_TELEMETRY=1`.
