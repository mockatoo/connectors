---
description: "Test Supabase signInWithOAuth in E2E tests and CI: add Mockatoo's Google mock as a custom OIDC provider, on a hosted project or the local Supabase CLI stack."
title: "Test Supabase OAuth login with a custom provider · Mockatoo"
datePublished: 2026-12-10
lastModified: 2026-12-10
---

# Supabase

Sign in through `supabase.auth.signInWithOAuth` in E2E tests and CI, without
a real Google account, by adding Mockatoo as a Supabase custom OIDC provider.

Supabase Auth can't point its built-in Google provider at another server, but
it accepts [custom OAuth/OIDC providers](https://supabase.com/docs/guides/auth/custom-oauth-providers)
(docs checked 2026-12-10). Register Mockatoo's Google mock as one, and your
app signs in through it with a different `provider` string. No connector
package is needed: Supabase reads the mock's endpoints from its discovery
document.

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

- **A Supabase project you don't use in production**: a hosted development
  or staging project, or the local stack from the [Supabase CLI](https://supabase.com/docs/guides/local-development).
  See [Keep it out of production](#keep-it-out-of-production) for why.
- **A Mockatoo test account.** Sign up at
  [app.mockatoo.globalunderdog.com](https://app.mockatoo.globalunderdog.com),
  then copy the email and password from the dashboard into `.env.local`
  (git-ignored) as `MOCKATOO_TEST_EMAIL` and `MOCKATOO_TEST_PASSWORD`.

## Provider settings

Both setups below use the same values:

| Field | Value |
| --- | --- |
| Type | OIDC (auto-discovery) |
| Identifier | `custom:mockatoo-google` |
| Client ID | `mockatoo` |
| Client Secret | `mockatoo-secret` |
| Issuer URL | `https://app.mockatoo.globalunderdog.com/google` |
| Scopes | `openid email profile` |

- `mockatoo` / `mockatoo-secret` is Mockatoo's shared public client. It
  accepts any `http(s)` callback, so you don't register Supabase's callback
  URL anywhere.
- Supabase fetches discovery from
  [`/google/.well-known/openid-configuration`](https://app.mockatoo.globalunderdog.com/google/.well-known/openid-configuration),
  whose `issuer` matches the URL above exactly, as ID-token checks require.
- Any identifier that starts with `custom:` works. Use the same one in your
  app code.

## Add the provider to a hosted project

In the Supabase Dashboard:

1. Open [Auth Providers](https://supabase.com/dashboard/project/_/auth/providers)
   and click **New Provider**.
2. Select **Auto-discovery (OIDC)**.
3. Enter the identifier, Client ID, Client Secret and Issuer URL from the
   table above.
4. Click **Create and enable provider**.

Supabase's docs say Free plan projects can add up to 3 custom providers.

You can also create it from a trusted server script with the admin client
(`supabase.auth.admin.customProviders.createProvider`), using the fields
from [Add the provider to the local stack](#add-the-provider-to-the-local-stack).
Never ship the secret key to a browser.

## Add the provider to the local stack

The Supabase CLI has no `config.toml` (or `config.jsonc`) setting for custom
providers. Its [provider schema](https://github.com/supabase/cli/blob/24b49f242c9fbf3a268f0b47cc15de8278f225b5/packages/config/src/core/lib/cli-config/auth/providers.ts)
lists only the built-in ones. The local Auth service still has custom
providers [on by default](https://github.com/supabase/auth/blob/825170ff1a020491467a94d1d7d22f62080b3f6d/internal/conf/configuration.go#L95),
so create the provider through the Auth admin API after `supabase start`:

```sh
supabase start
eval "$(supabase status -o env)"

curl -X POST "$API_URL/auth/v1/admin/custom-providers" \
  -H "apikey: $SECRET_KEY" \
  -H "Content-Type: application/json" \
  -d '{
    "provider_type": "oidc",
    "identifier": "custom:mockatoo-google",
    "name": "Mockatoo (Google)",
    "client_id": "mockatoo",
    "client_secret": "mockatoo-secret",
    "issuer": "https://app.mockatoo.globalunderdog.com/google",
    "scopes": ["openid", "email", "profile"]
  }'
```

- The provider lives in the local database, so `supabase db reset` deletes
  it. Run the `curl` again after each reset, for example in the script that
  starts your tests.
- Creating it twice returns `400` with `"error_code":"conflict"`. That's safe
  to ignore in a setup script.
- The Auth container fetches discovery when you create the provider, so the
  machine needs outbound HTTPS to `app.mockatoo.globalunderdog.com`.
- The [self-hosted guide](https://supabase.com/docs/guides/self-hosting/self-hosted-custom-oauth-providers)
  documents the same endpoint, plus `list`, update (`PUT`) and `DELETE`.

## Sign in from your app

Pick the provider string with your non-production check:

```ts
const provider =
  process.env.NODE_ENV === "production" ? "google" : "custom:mockatoo-google";

const { error } = await supabase.auth.signInWithOAuth({
  provider,
  options: { redirectTo: `${window.location.origin}/auth/callback` },
});
```

- `redirectTo` must be in the project's allowed
  [redirect URLs](https://supabase.com/docs/guides/auth/redirect-urls). On
  the local stack, that's `auth.site_url` and
  `auth.additional_redirect_urls` in the CLI config.
- With the PKCE flow, your `/auth/callback` route calls
  `exchangeCodeForSession(code)` as it already does for Google.
- The user's `app_metadata.provider` is `custom:mockatoo-google`, and the
  identity's `provider` is the same. Code that checks for `"google"` needs
  to accept both.
- To sign in as another user, add a tag to the email, e.g.
  `you+alice@example.com`. Each tag is a separate, stable Supabase user
  (see [Email tags](email-tags.md)).

## Test with Playwright

The mock's login and consent pages have the same labels for every provider.
After your app's sign-in button sends the browser to the mock:

```ts
await page.getByLabel("Email", { exact: true }).fill(email);
await page.getByLabel("Password", { exact: true }).fill(password);
await page.getByRole("button", { name: "Log in with password" }).click();
await page.getByRole("button", { name: "Authorize" }).click();
```

`email` and `password` come from `MOCKATOO_TEST_EMAIL` and
`MOCKATOO_TEST_PASSWORD`. The [Playwright guide](playwright.md) covers a
fresh user per test, edge-case tags and denial; [Cypress](cypress.md) and
[Selenium](selenium.md) work the same way.

## Run in CI

In CI, start the local stack, create the provider with the `curl` above, then
run your tests with `MOCKATOO_TEST_EMAIL` and `MOCKATOO_TEST_PASSWORD` as
secrets. [Run in CI](ci.md) shows the secrets and parallel workers.

## Keep it out of production

`mockatoo-secret` is public, and anyone can create a Mockatoo account. A
project with this provider enabled lets anyone sign in to it with a Mockatoo
account they control. Add it only to development, staging and local
projects, and keep `"google"` (or your real provider) in production code.

## Troubleshooting

| Symptom | Fix |
| --- | --- |
| `OIDC discovery from "…" failed: oidc: issuer mismatch` when creating the provider | Use the issuer exactly as `https://app.mockatoo.globalunderdog.com/google`, with no trailing slash |
| `over_custom_provider_quota` when creating the provider | The project has reached its custom provider limit. Delete an unused one |
| `Unsupported provider: custom provider custom:… not found` on sign-in | The provider string in your app doesn't match the identifier, or `supabase db reset` removed the provider. Create it again |
| Supabase redirects to the Site URL instead of `redirectTo` | Add the `redirectTo` URL to the project's redirect URLs |
| Login fails after a password change | Copy the new password from the dashboard into `.env.local` and your secrets |

## Next steps

- [Google](providers/google.md) · [Playwright](playwright.md) · [Email tags](email-tags.md) · [Account flow](account-flow.md) · [Run in CI](ci.md)
- [OAuth failure testing](https://mockatoo.globalunderdog.com/learn/oauth-failure-testing) covers the steps where sign-in fails and how to test each one.

Use Mockatoo only outside production, and never commit its credentials.
