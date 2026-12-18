---
description: "Test Google, GitHub, Apple and other OAuth sign-in in NestJS with Mockatoo: Passport's OIDC and OAuth2 strategies on the mock, Playwright tests and CI."
title: "Test NestJS OAuth login with Passport · Mockatoo"
datePublished: 2026-12-18
lastModified: 2026-12-18
tested:
  nestjs-passport: ["@nestjs/core@12.7.3", "@nestjs/passport@12.0.2", passport@0.7.0, passport-openidconnect@0.1.2, passport-oauth2@1.8.0, "@playwright/test@1.66.1"]
---

# NestJS

Sign in through OAuth in a NestJS app with Passport, locally and in CI, with any
of the eight providers Mockatoo mocks.

There is no connector package for NestJS. You don't need one: the example
reads each OIDC issuer's discovery document and hands the endpoints to
Passport's `passport-openidconnect` strategy, and `passport-oauth2` takes the
endpoint URLs directly. A switch that picks the mock's issuer and URLs does
the connector's job.

**Example on GitHub:** [`mockatoo/examples/nestjs-passport`](https://github.com/mockatoo/examples/tree/main/nestjs-passport).

## How it works

1. Your sign-in button goes to `GET /auth/:provider`, which runs
   `passport.authenticate`. Passport redirects the browser to the provider's
   authorization endpoint: the mock's, from its discovery document, or the
   mock's URL for GitHub, Facebook and X.
2. You (or a test) fill in the login page and click **Authorize**.
3. The mock redirects back to `/auth/:provider/callback`. Passport exchanges
   the code for tokens, and your verify callback reads the user's email.

Your routes, scopes and callbacks don't change. Only the client credentials and
the provider URLs do, and only when the mock is on.

## Prerequisites

- **Node.js 24 and pnpm 10**, with `@nestjs/core`, `@nestjs/passport`,
  `passport`, `passport-openidconnect` and `passport-oauth2`
  ([`package.json`](https://github.com/mockatoo/examples/blob/main/nestjs-passport/package.json)).
- **A Mockatoo test account.** Sign up at
  [app.mockatoo.globalunderdog.com](https://app.mockatoo.globalunderdog.com),
  then copy the email and password from the dashboard.

The example is a long-running Express server for local development and CI. Its
[README](https://github.com/mockatoo/examples/tree/main/nestjs-passport#readme)
explains how to adapt it for a deployed app.

## Point Passport at the mock

[`src/auth.ts`](https://github.com/mockatoo/examples/blob/main/nestjs-passport/src/auth.ts)
registers one Passport strategy per provider. One switch picks the real or the
mock credentials and URLs:

```ts
const stateSecret = required(process.env.SESSION_SECRET, "SESSION_SECRET");
const useMock =
	process.env.NODE_ENV !== "production" ||
	process.env.MOCKATOO_FORCE === "true";
// Optional origin override for Mockatoo's own tests; unset uses the hosted service.
const origin =
	process.env.MOCKATOO_URL || "https://app.mockatoo.globalunderdog.com";
const next: Provider[] = [];
for (const definition of definitions) {
	const prefix = definition.clientEnv;
	const clientID = useMock ? "mockatoo" : process.env[`${prefix}_CLIENT_ID`];
	const clientSecret = useMock
		? "mockatoo-secret"
		: process.env[`${prefix}_CLIENT_SECRET`];
	if (!clientID || !clientSecret) continue;
	const provider = { ...definition, clientID, clientSecret };
	if (definition.kind === "oidc") {
		const issuer = useMock
			? new URL(
					required(definition.mockPath, "Mockatoo provider path"),
					origin,
				).href
			: process.env[`${prefix}_ISSUER`] ||
				required(definition.issuer, `${prefix}_ISSUER`);
		await registerOidc(provider, issuer, stateSecret);
	} else {
		// …the same switch for the OAuth-only providers' three URLs
	}
}
```

- `mockatoo` / `mockatoo-secret` is the shared client. It accepts any `http(s)`
  callback, so localhost and preview URLs need no provider setup.
- The mock is on whenever `NODE_ENV` isn't `production`. In production it's off
  unless `MOCKATOO_FORCE=true`, so keep that variable out of production.
- For Google, Apple, Discord, LinkedIn and Microsoft, `registerOidc` fetches
  `/.well-known/openid-configuration` from the issuer. For GitHub, Facebook and
  X, the file lists the mock's paths. Copy the URLs for all eight from
  `auth.ts`.
- Microsoft's mock issuer path contains a concrete tenant ID, as `mockPath`
  shows in `auth.ts`, so the issuer matches the ID token.

## Sign in and read the user

[`src/main.ts`](https://github.com/mockatoo/examples/blob/main/nestjs-passport/src/main.ts)
uses the same two routes for every provider, real or mock:

```ts
@Get("auth/:provider")
start(
	@Param("provider") name: string,
	@Req() request: Request,
	@Res() response: Response,
	@Next() next: NextFunction,
) {
	if (!providers().some((provider) => provider.id === name))
		return response.redirect("/?error=sign-in");
	return passport.authenticate(name)(request, response, next);
}

@All("auth/:provider/callback")
callback(
	@Param("provider") name: string,
	@Req() request: Request,
	@Res() response: Response,
	@Next() next: NextFunction,
) {
	// …
	return passport.authenticate(
		name,
		(error: unknown, user?: Express.User | false) => {
			if (error || !user) return response.redirect("/?error=sign-in");
			request.session = request.session || {};
			request.session.user = user;
			return response.redirect("/");
		},
	)(request, response, next);
}
```

- The callback accepts any HTTP method (`@All`) because Apple posts its
  response.
- The module sets `PassportModule.register({ session: false })`. The app keeps
  the user in a signed `cookie-session` cookie, so it needs no database.
- Each strategy sets `callbackURL` to the relative path
  `/auth/${provider.id}/callback`, so no host name is hard-coded.

## Handle provider differences

These settings match the real providers, so they belong in your app whether or
not you use the mock. The example handles them in `auth.ts` and `main.ts`:

| Provider | What Passport needs |
| --- | --- |
| Apple | `responseMode: "form_post"`, a signed stateless state store, no profile request, and a callback route that accepts `POST` |
| LinkedIn | `nonce` turned off |
| X | PKCE, a `Basic` authorization header on the token request, and the email read from `data.confirmed_email` |
| GitHub | A fallback to `user/emails` for the primary email |

The Apple options, from `registerOidc`:

```ts
nonce: provider.id === "linkedin" ? undefined : "enabled",
responseMode: provider.id === "apple" ? "form_post" : undefined,
sessionKey: `openidconnect:${provider.id}`,
// SameSite=Lax cookies are not sent on Apple's cross-site form_post.
store:
	provider.id === "apple"
		? new StatelessStateStore(stateSecret)
		: undefined,
skipUserProfile: provider.id === "apple",
```

`StatelessStateStore` signs the state with an HMAC of `SESSION_SECRET` instead
of storing it in the session, because the session cookie doesn't come back on
Apple's cross-site `POST`.

See each provider's page, e.g. [Apple](providers/apple.md) or
[LinkedIn](providers/linkedin.md), for its flow and known differences.

## Run it

Create `.env.local` with a random session secret of at least 32 characters,
then run:

```sh
printf 'SESSION_SECRET=%s\n' "$(openssl rand -base64 32)" > .env.local
pnpm install
pnpm dev
```

Open http://localhost:3000, pick a provider, and sign in with your dashboard
email and password. To sign in as another user, add a tag to the email, e.g.
`you+alice@example.com` (see [Email tags](email-tags.md)). Set `PORT` to use
another port.

## Test with Playwright

To cover failures after setting up sign-in, see [OAuth failure testing](https://mockatoo.globalunderdog.com/learn/oauth-failure-testing).

The example tests the NestJS app with Playwright, which only needs a running
server. [`playwright.config.ts`](https://github.com/mockatoo/examples/blob/main/nestjs-passport/playwright.config.ts)
builds the app and starts it:

```ts
const localURL = `http://localhost:${process.env.PORT || "3000"}`;

export default defineConfig({
	testDir: "./tests",
	use: { baseURL: localURL },
	webServer: {
		command: "pnpm build && pnpm start",
		url: localURL,
		timeout: 120000,
		reuseExistingServer: false,
	},
});
```

`pnpm build` runs `tsc` and `pnpm start` runs `node dist/main.js`.
[`tests/sign-in.spec.ts`](https://github.com/mockatoo/examples/blob/main/nestjs-passport/tests/sign-in.spec.ts)
signs in, checks the session and signs out with every provider, and declines
consent with Google:

```ts
await page.goto("/");
await page
	.getByRole("button", { name: `Sign in with ${provider}`, exact: true })
	.click();
await page.getByLabel("Email", { exact: true }).fill(email as string);
await page.getByLabel("Password", { exact: true }).fill(password as string);
await page.getByRole("button", { name: "Log in with password" }).click();
await page.getByRole("button", { name: "Authorize", exact: true }).click();
```

Add `MOCKATOO_TEST_EMAIL` and `MOCKATOO_TEST_PASSWORD` to `.env.local` or the
environment, then run:

```sh
pnpm exec playwright install chromium
pnpm test
```

The [Playwright guide](playwright.md) covers fresh users per test and edge-case
tags, which work the same against a NestJS app. Its token refresh test calls
Better Auth's refresh endpoint, which this example doesn't have.

## Run in CI

The example's
[workflow](https://github.com/mockatoo/examples/blob/main/.github/workflows/nestjs-passport.yml)
sets up pnpm and Node.js 24, generates a session secret, then runs the checks
with the credentials as secrets:

```yaml
- name: Generate runtime secret
  run: echo "SESSION_SECRET=$(openssl rand -base64 32)" >> "$GITHUB_ENV"
- run: pnpm --dir nestjs-passport exec playwright install --with-deps chromium
- run: pnpm --dir nestjs-passport run ci
  env:
    MOCKATOO_TEST_EMAIL: ${{ secrets.MOCKATOO_TEST_EMAIL }}
    MOCKATOO_TEST_PASSWORD: ${{ secrets.MOCKATOO_TEST_PASSWORD }}
```

More in [Run in CI](ci.md).

## Troubleshooting

| Symptom | Fix |
| --- | --- |
| The real provider's login page opens | The mock is off: `NODE_ENV` is `production`. Unset it, or set `MOCKATOO_FORCE=true` to force the mock even in a production build |
| `Configure a provider or set MOCKATOO_FORCE=true.` on startup | Same cause: with the mock off, the app expects the real credentials |
| `Set SESSION_SECRET to a random secret of at least 32 characters.` | Add a random secret of at least 32 characters to `.env.local` |
| `Set MOCKATOO_TEST_EMAIL and MOCKATOO_TEST_PASSWORD in .env.local or the environment.` | Copy the test account's email and password from the dashboard |
| Sign-in ends on `/?error=sign-in` | Authorization was declined or the callback failed. For Apple, keep the stateless state store and the `POST` callback ([above](#handle-provider-differences)) |
| Login fails after a password change | Copy the new password from the dashboard into `.env.local` and your secrets |

## Next steps

- [All examples](https://github.com/mockatoo/examples): NestJS, Spring Boot, Flask, Laravel, Django, Auth.js, Better Auth, SvelteKit, Nuxt and Hono
- [Playwright](playwright.md) · [Email tags](email-tags.md) · [Account flow](account-flow.md) · [Run in CI](ci.md)
- [Let your coding agent sign in](https://mockatoo.globalunderdog.com/learn/coding-agent-sign-in): have Claude Code, Codex or Cursor set up sign-in and verify it with a passing test
- [OAuth on localhost, previews and CI](https://mockatoo.globalunderdog.com/learn/oauth-localhost-preview-ci): why each new URL needs a registered redirect URI, and how to sign in without one
- Use Mockatoo only outside production, and never commit its credentials.
