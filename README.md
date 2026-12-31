<p align="center">
  <img src="mockatoo-logo.png" alt="Mockatoo" width="128" height="128">
</p>

<h1 align="center">Mockatoo</h1>

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="readme-headline-dark.svg">
    <img src="readme-headline-light.svg" alt="Test Google, Microsoft, GitHub, Apple, Discord, LinkedIn, X and Facebook sign-in in CI, without getting blocked. One free OAuth provider for agentic development, E2E tests, and CI. No app registration, no bot checks, no fragile workarounds." width="880">
  </picture>
</p>

<p align="center">
  English · <a href="https://github.com/mockatoo/connectors/blob/main/README.pt-BR.md">Português (Brasil)</a> · <a href="https://github.com/mockatoo/connectors/blob/main/README.es.md">Español</a> · <a href="https://github.com/mockatoo/connectors/blob/main/README.fr.md">Français</a> · <a href="https://github.com/mockatoo/connectors/blob/main/README.ja.md">日本語</a> · <a href="https://github.com/mockatoo/connectors/blob/main/README.zh-Hans.md">简体中文</a>
</p>

<p align="center">
  <a href="https://github.com/mockatoo/connectors/actions/workflows/ci.yml"><img src="https://github.com/mockatoo/connectors/actions/workflows/ci.yml/badge.svg" alt="CI"></a>
  <a href="https://github.com/mockatoo/connectors/actions/workflows/audit.yml"><img src="https://github.com/mockatoo/connectors/actions/workflows/audit.yml/badge.svg" alt="Dependency audit"></a>
</p>

<p align="center">
  <a href="https://mockatoo.globalunderdog.com">Website</a> ·
  <a href="https://mockatoo.globalunderdog.com/docs">Documentation</a> ·
  <a href="https://github.com/mockatoo/connectors">Connectors</a> ·
  <a href="https://app.mockatoo.globalunderdog.com">Create a free test account</a>
</p>

# Mockatoo connectors

Open source connectors and documentation for [Mockatoo](https://mockatoo.globalunderdog.com). The connectors and documentation are MIT licensed. The hosted OAuth server is accessed at [https://app.mockatoo.globalunderdog.com](https://app.mockatoo.globalunderdog.com).

## Add Mockatoo to your app

### With your agent

Give your agent this prompt:

```text
Run `npx -y @mockatoo/mockatoo@latest init --install-skill` in this app's
directory, then follow the Mockatoo skill it installs to set up OAuth for local
development and E2E tests. Verify sign-in and consent denial end to end.
```

### Manual setup

Run in your app's directory:

```sh
npx -y @mockatoo/mockatoo@latest init
```

Installs your connector and saves test credentials to `.env.local`.

The CLI picks the connector for Better Auth or Auth.js. To install one yourself, add the package for your framework:

```sh
npm install @mockatoo/connect-better-auth   # Better Auth
npm install @mockatoo/connect-authjs        # Auth.js
```

See the [documentation](https://mockatoo.globalunderdog.com/docs), [Mockatoo skill](skills/mockatoo/SKILL.md), and [examples](https://github.com/mockatoo/examples) for setup instructions.
