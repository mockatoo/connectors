---
description: "Test Supabase signInWithOAuth with Google, Microsoft and Apple in E2E tests and CI: one command adds Mockatoo as custom OIDC providers on the local stack."
title: "Test Supabase OAuth login with a custom provider · Mockatoo"
datePublished: 2026-12-10
lastModified: 2026-12-11
tested:
  supabase-next: ["@supabase/supabase-js@2.120.0", "@supabase/ssr@0.12.7", next@16.5.1, supabase@3.6.0, "@mockatoo/mockatoo@0.3.0", "@playwright/test@1.66.0"]
---

# Supabase

Sign in through `supabase.auth.signInWithOAuth` in E2E tests and CI, with
Google, Microsoft or Apple, without a real provider account, by adding
Mockatoo as Supabase custom OIDC providers.

Supabase Auth can't point its built-in providers at another server, but it
accepts [custom OAuth/OIDC providers](https://supabase.com/docs/guides/auth/custom-oauth-providers)
(docs checked 2026-12-10). `mockatoo supabase init` registers each Mockatoo
mock as one, and your app signs in through it with a different `provider`
string. No connector package is needed in your app: Supabase reads the mock's endpoints
from its discovery document.

**Example on GitHub:** [`mockatoo/examples/supabase-next`](https://github.com/mockatoo/examples/tree/main/supabase-next):
Next.js App Router, `@supabase/ssr`, the local Supabase stack, and a
Playwright test that signs in, signs out and denies consent with each
provider. Its [workflow](https://github.com/mockatoo/examples/blob/main/.github/workflows/supabase-next.yml)
runs it on GitHub Actions.

## How it works

1. Your app calls `signInWithOAuth({ provider: "custom:mockatoo-google" })`.
   Supabase Auth redirects the browser to the mock's authorization endpoint,
   `https://app.mockatoo.globalunderdog.com/google/o/oauth2/v2/auth`, with
   PKCE.
2. You (or a test) fill in the login page and click **Authorize**.
3. The mock redirects to Supabase's `/auth/v1/callback`. Supabase exchanges
   the code, verifies the ID token against the mock's JWKS, creates or
   updates the user, and redirects to your app's `redirectTo` URL, as it
   would with Google.

Your session handling, RLS policies and redirect URLs don't change. Only the
`provider` string does, and only outside production.

## Prerequisites

- **Docker and the [Supabase CLI](https://supabase.com/docs/guides/local-development)**
  for the local stack. The example installs the CLI as the `supabase` dev
  dependency; without one on your `PATH`, `mockatoo supabase init` runs
  `npx supabase`. A hosted project you don't use in production also works; see
  [Add the providers to a hosted project](#add-the-providers-to-a-hosted-project).
- **A Mockatoo test account.** Sign up at
  [app.mockatoo.globalunderdog.com](https://app.mockatoo.globalunderdog.com),
  then copy the email and password from the dashboard into `.env.local`
  (git-ignored) as `MOCKATOO_TEST_EMAIL` and `MOCKATOO_TEST_PASSWORD`.

## Add the providers to the local stack

With the stack running, from the folder that holds `supabase/`:

```sh
npx -y @mockatoo/mockatoo@latest supabase init
```

It registers `custom:mockatoo-google`, `custom:mockatoo-microsoft` and
`custom:mockatoo-apple`, then prints the stack's URL and publishable key for
your app's env file. `--providers google,microsoft` registers a subset. The
[`@mockatoo/mockatoo` README](https://github.com/mockatoo/connectors/tree/main/packages/cli#supabase)
lists its options.

The example installs `@mockatoo/mockatoo` as a dev dependency and runs the
command right after the stack starts, locally and in its
[workflow](https://github.com/mockatoo/examples/blob/main/.github/workflows/supabase-next.yml)
([`package.json`](https://github.com/mockatoo/examples/blob/main/supabase-next/package.json)):

```json
"supabase:providers": "mockatoo supabase init",
"supabase:start": "supabase start && pnpm supabase:providers",
```

- Running it again is safe: a provider that already exists prints
  `custom:mockatoo-google already exists`.
- The providers live in the local database, so `supabase db reset` deletes
  them. Run `pnpm supabase:providers` again after each reset.
- The Auth container fetches the mock's discovery document when you create a
  provider, so the machine needs outbound HTTPS to
  `app.mockatoo.globalunderdog.com`.

The stack must also allow your app's callback URL.
[`supabase/config.toml`](https://github.com/mockatoo/examples/blob/main/supabase-next/supabase/config.toml)
allows any localhost port, since the tests pick one at random:

```toml
[auth]
site_url = "http://localhost:3000"
# Tests run the app on a random PORT.
additional_redirect_urls = ["http://localhost:*/auth/callback"]
```

## Pick the provider in your app

Outside production, pass the `custom:` identifier instead of the built-in
provider.
[`lib/providers.ts`](https://github.com/mockatoo/examples/blob/main/supabase-next/lib/providers.ts):

```ts
const useMock =
	process.env.NODE_ENV !== "production" ||
	process.env.MOCKATOO_FORCE === "true";
// `mockatoo supabase init` (run by `pnpm supabase:providers`) creates the
// custom providers.

export const providers = [
	{
		name: "Google",
		id: useMock ? "custom:mockatoo-google" : "google",
		logo: "google",
	},
	// …Microsoft ("azure") and Apple ("apple") follow the same pattern
] as const;
```

The example's tests run a production build, so its committed `.env` sets
`MOCKATOO_FORCE=true`. Delete that line in your app.

## Sign in and exchange the code

The sign-in button posts to a server action.
[`app/actions.ts`](https://github.com/mockatoo/examples/blob/main/supabase-next/app/actions.ts)
calls `signInWithOAuth` on the server, where the `@supabase/ssr` client
stores the PKCE verifier in a cookie, and redirects to the URL Supabase
returns:

```ts
export async function signIn(formData: FormData) {
	const provider = providers.find((p) => p.name === formData.get("provider"));
	if (!provider) redirect("/?error=unknown_provider");
	const headerList = await headers();
	const host = headerList.get("host");
	if (!host) redirect("/?error=oauth_error");
	const proto = headerList.get("x-forwarded-proto") ?? "http";
	const supabase = await createClient();
	const { data, error } = await supabase.auth.signInWithOAuth({
		provider: provider.id,
		options: { redirectTo: `${proto}://${host}/auth/callback` },
	});
	if (error)
		redirect(`/?error=${encodeURIComponent(error.code ?? "oauth_error")}`);
	redirect(data.url);
}
```

Supabase sends the browser back to `/auth/callback` with a `code`, or with
`error=access_denied` when the user clicks **Deny**.
[`app/auth/callback/route.ts`](https://github.com/mockatoo/examples/blob/main/supabase-next/app/auth/callback/route.ts)
handles both:

```ts
export async function GET(request: NextRequest) {
	const { searchParams, origin } = new URL(request.url);
	const error = searchParams.get("error");
	if (error)
		return NextResponse.redirect(
			new URL(`/?error=${encodeURIComponent(error)}`, origin),
		);
	const code = searchParams.get("code");
	if (!code)
		return NextResponse.redirect(new URL("/?error=missing_code", origin));
	const supabase = await createClient();
	const { error: exchangeError } =
		await supabase.auth.exchangeCodeForSession(code);
	if (exchangeError)
		return NextResponse.redirect(
			new URL(
				`/?error=${encodeURIComponent(exchangeError.code ?? "exchange_failed")}`,
				origin,
			),
		);
	return NextResponse.redirect(new URL("/", origin));
}
```

- This is the same callback you'd write for Google. Nothing in it knows about
  the mock.
- The home page reads the user with `supabase.auth.getClaims()` and shows
  their email.
- To sign in as another user, add a tag to the email, e.g.
  `you+alice@example.com`. Each tag is a separate, stable Supabase user
  (see [Email tags](email-tags.md)).

## Run it

With Docker running, from the example's folder, as its
[README](https://github.com/mockatoo/examples/tree/main/supabase-next#run-locally)
says:

```sh
pnpm install
pnpm supabase:start
```

`pnpm supabase:start` starts the stack, registers the providers and prints
the Supabase URL and publishable key. Copy them into `.env.local` as
`NEXT_PUBLIC_SUPABASE_URL` and `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`, then
run `pnpm dev` and open http://localhost:3000. `pnpm supabase:stop` stops the
stack.

## Test with Playwright

[`playwright.config.ts`](https://github.com/mockatoo/examples/blob/main/supabase-next/playwright.config.ts)
reads the running stack's URL and publishable key and passes them to the
app's production build:

```ts
let status: Record<string, string>;
try {
	status = JSON.parse(
		execFileSync("pnpm", ["exec", "supabase", "status", "-o", "json"], {
			encoding: "utf8",
		}),
	) as Record<string, string>;
} catch {
	throw new Error("Start the local Supabase stack first: pnpm supabase:start");
}

export default defineConfig({
	testDir: "./tests",
	use: { baseURL: localURL },
	webServer: {
		command: "pnpm build && pnpm start",
		url: localURL,
		reuseExistingServer: !process.env.CI,
		timeout: 120_000,
		env: {
			NEXT_PUBLIC_SUPABASE_URL: status.API_URL,
			NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY:
				status.PUBLISHABLE_KEY ?? status.ANON_KEY,
		},
	},
});
```

[`tests/sign-in.spec.ts`](https://github.com/mockatoo/examples/blob/main/supabase-next/tests/sign-in.spec.ts)
runs two tests per provider. **Authorize** signs in, reloads to check the
session cookie survived, and signs out. **Deny** expects the app's error:

```ts
for (const provider of ["Google", "Microsoft", "Apple"]) {
	for (const decision of ["Authorize", "Deny"] as const) {
		test(`${provider}: ${decision}`, async ({ page }) => {
			// …reads MOCKATOO_TEST_EMAIL and MOCKATOO_TEST_PASSWORD
			await page.goto("/");
			const signIn = page.getByRole("button", {
				name: `Sign in with ${provider}`,
				exact: true,
			});
			await signIn.click();
			await page.getByLabel("Email", { exact: true }).fill(email);
			await page.getByLabel("Password", { exact: true }).fill(password);
			await page.getByRole("button", { name: "Log in with password" }).click();
			await page.getByRole("button", { name: decision, exact: true }).click();

			if (decision === "Deny") {
				await expect(
					page.getByRole("alert").filter({ hasText: /^Sign-in failed/ }),
				).toBeVisible();
				await expect(signIn).toBeVisible();
				return;
			}

			await expect(page.getByText(email)).toBeVisible();
			await page.reload();
			await expect(page.getByText(email)).toBeVisible();
			await page.getByRole("button", { name: "Sign out", exact: true }).click();
			await expect(signIn).toBeVisible();
			await expect(page.getByText(email)).toHaveCount(0);
		});
	}
}
```

- The mock's login and consent pages use the same labels for every provider,
  so one loop covers all three.
- Filter `getByRole("alert")` by text: Next.js renders an empty route
  announcer that also has `role="alert"`.
- The [Playwright guide](playwright.md) covers a fresh user per test and
  edge-case tags; [Cypress](cypress.md) and [Selenium](selenium.md) work the
  same way.

## Run in CI

The example's `ci` script runs lint and typecheck, starts the stack, creates
the providers, runs the tests, and stops the stack, pass or fail
([`package.json`](https://github.com/mockatoo/examples/blob/main/supabase-next/package.json)):

```json
"ci": "pnpm lint && pnpm typecheck && pnpm supabase:start && (pnpm test; code=$?; supabase stop --no-backup; exit $code)"
```

GitHub's `ubuntu-latest` runners have Docker, so the
[workflow](https://github.com/mockatoo/examples/blob/main/.github/workflows/supabase-next.yml)
needs no Supabase setup step:

```yaml
- run: pnpm --dir supabase-next install --frozen-lockfile
- run: pnpm --dir supabase-next exec playwright install --with-deps chromium
# Lint, typecheck, then the local Supabase stack (Docker) and the browser tests, the same steps local-ci runs.
- run: pnpm --dir supabase-next run ci
  env:
    MOCKATOO_TEST_EMAIL: ${{ secrets.MOCKATOO_TEST_EMAIL }}
    MOCKATOO_TEST_PASSWORD: ${{ secrets.MOCKATOO_TEST_PASSWORD }}
```

[Run in CI](ci.md) covers the secrets and parallel workers.

## Add the providers to a hosted project

Never run this against a **production project**. It isn't tested in CI;
the example runs only on the local stack. Pass the project's API URL and a
[secret key](https://supabase.com/docs/guides/api/api-keys):

```sh
SUPABASE_SECRET_KEY=sb_secret_… npx -y @mockatoo/mockatoo@latest supabase init --url https://<project-ref>.supabase.co
```

- The command ignores `SUPABASE_URL` in your environment. It only leaves the
  local stack when you pass `--url`.
- Supabase's [docs](https://supabase.com/docs/guides/auth/custom-oauth-providers)
  (checked 2026-12-10) say Free plan projects can add up to 3 custom
  providers, which fits these three.
- Add your app's callback URL to the project's
  [redirect URLs](https://supabase.com/docs/guides/auth/redirect-urls).
- Microsoft, and so its mock, sends no `email_verified` claim. Supabase Auth
  [confirms such a user](https://github.com/supabase/auth/blob/825170ff1a020491467a94d1d7d22f62080b3f6d/internal/api/external.go#L442-L475)
  only when the project doesn't require email confirmation. If it does,
  Microsoft sign-in stops with `Unverified email with …` instead. The local
  stack doesn't require it.

## Keep it out of production

`mockatoo-secret` is public, and anyone can create a Mockatoo account. A
project with these providers enabled lets anyone sign in to it with a
Mockatoo account they control. Add them only to development, staging and
local projects, and keep `google`, `azure` and `apple` (or your real
providers) in production code.

## Create the providers by hand

You only need this to create the providers without the command. The
Supabase CLI has no `config.toml` setting for custom providers: its [provider schema](https://github.com/supabase/cli/blob/24b49f242c9fbf3a268f0b47cc15de8278f225b5/packages/config/src/core/lib/cli-config/auth/providers.ts)
lists only the built-in ones. So the command posts each provider to the Auth
admin API, `POST /auth/v1/admin/custom-providers`, which the
[self-hosted guide](https://supabase.com/docs/guides/self-hosting/self-hosted-custom-oauth-providers)
documents. The local Auth service has custom providers
[on by default](https://github.com/supabase/auth/blob/825170ff1a020491467a94d1d7d22f62080b3f6d/internal/conf/configuration.go#L95).

Every provider is type OIDC (auto-discovery) with Mockatoo's shared client,
`mockatoo` / `mockatoo-secret`:

| Provider | Identifier | Issuer URL | Scopes |
| --- | --- | --- | --- |
| Google | `custom:mockatoo-google` | `https://app.mockatoo.globalunderdog.com/google` | `openid email profile` |
| Microsoft | `custom:mockatoo-microsoft` | `https://app.mockatoo.globalunderdog.com/login.microsoftonline.com/00000000-0000-4000-8000-000000000001/v2.0` | `openid email profile` |
| Apple | `custom:mockatoo-apple` | `https://app.mockatoo.globalunderdog.com/apple` | `openid email` |

- **Microsoft** uses a fixed tenant ID. Supabase requires the discovery
  document's `issuer` to match the URL exactly, and the multi-tenant `common`
  document names a `{tenantid}` placeholder.
- **Apple** also sets the authorization parameter `response_mode=form_post`
  (`"authorization_params": {"response_mode": "form_post"}`), as the real
  Apple requires when the email scope is requested.
- The shared client accepts any `http(s)` callback, so you don't register
  Supabase's callback URL anywhere.

The command's [source](https://github.com/mockatoo/connectors/blob/main/packages/cli/src/supabase.ts)
has the exact request bodies.

## Troubleshooting

| Symptom | Fix |
| --- | --- |
| ``No running local Supabase stack found. Start it with `supabase start`, or pass --url and --secret-key for a hosted project.`` | Start the stack, and run the command from the folder that holds `supabase/` |
| ``Could not run the Supabase CLI (`supabase`, or `npx supabase` as a fallback). Install it, or run this through your package manager, e.g. `pnpm exec mockatoo supabase init`.`` | Neither `supabase` nor `npx` is on your `PATH`. Install Node.js or the Supabase CLI, or run the command from a `package.json` script, as the example does |
| `custom:mockatoo-google failed: HTTP 400: OIDC discovery from "…" failed: …` | The Auth container couldn't fetch the mock's discovery document. Check outbound HTTPS to `app.mockatoo.globalunderdog.com` |
| `OIDC discovery from "…" failed: oidc: issuer mismatch, expected "…" got "…"` when creating a provider by hand | Use the issuer exactly as in [the table](#create-the-providers-by-hand), with no trailing slash, and a tenant ID for Microsoft |
| `custom:mockatoo-apple failed: HTTP 400: Maximum number of custom OAuth/OIDC providers reached` | The project has reached its [custom provider limit](https://github.com/supabase/auth/blob/825170ff1a020491467a94d1d7d22f62080b3f6d/internal/api/custom_oauth_admin.go#L195-L206). Delete an unused one, or register fewer with `--providers` |
| `Unsupported provider: custom provider custom:… not found` on sign-in | The provider string in your app doesn't match the identifier, or `supabase db reset` removed the provider. Run `pnpm supabase:providers` |
| `Unsupported provider: provider is not enabled` on sign-in | Your app asked for a built-in provider such as `google`. Check the mock switch; the example needs `MOCKATOO_FORCE=true` in `.env` for production builds |
| `invalid_request: response_mode must be form_post when name or email scope is requested.` on the Apple page | The Apple provider was created without `form_post`. Delete it with `DELETE /auth/v1/admin/custom-providers/custom:mockatoo-apple` and rerun the command |
| Supabase redirects to the Site URL instead of `redirectTo` | Add the `redirectTo` URL to the project's redirect URLs |
| Login fails after a password change | Copy the new password from the dashboard into `.env.local` and your secrets |

## Next steps

- [Examples](https://github.com/mockatoo/examples) · [Next.js](nextjs.md) · [Google](providers/google.md) · [Microsoft](providers/microsoft.md) · [Apple](providers/apple.md) · [Playwright](playwright.md) · [Email tags](email-tags.md) · [Run in CI](ci.md)
- [OAuth failure testing](https://mockatoo.globalunderdog.com/learn/oauth-failure-testing) covers the steps where sign-in fails and how to test each one.

Use Mockatoo only outside production, and never commit its credentials.
