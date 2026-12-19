---
description: "Test Google, GitHub, Apple and Facebook OAuth sign-in in Phoenix with Mockatoo: Ueberauth strategy wrappers that point at the mock, Playwright tests and CI."
title: "Test Phoenix OAuth login with Ueberauth · Mockatoo"
datePublished: 2026-12-19
lastModified: 2026-12-19
tested:
  ueberauth-phoenix: ["@playwright/test@1.66.1"]
---

# Phoenix

Sign in through OAuth in a Phoenix app with Ueberauth, locally and in CI, with
four of the eight providers Mockatoo mocks: Google, GitHub, Apple and Facebook.

There is no connector package for Phoenix. You don't need one: each Ueberauth
strategy reads its `site`, `authorize_url` and `token_url` from config, so
pointing it at the mock is a config change. The example adds a small wrapper
module per strategy for the two places the mock differs from the real
provider (Apple's client authentication and Google's profile).

**Example on GitHub:** [`mockatoo/examples/ueberauth-phoenix`](https://github.com/mockatoo/examples/tree/main/ueberauth-phoenix).

## How it works

1. Your sign-in link goes to `/auth/:provider`. The `Ueberauth` plug redirects
   the browser to the provider's authorization endpoint: the mock's.
2. You (or a test) fill in the login page and click **Authorize**.
3. The mock redirects back to `/auth/:provider/callback`. The strategy
   exchanges the code for tokens, and your controller reads the user's email
   from `auth.info.email`.

Your routes, scopes and callbacks don't change. Only the client credentials and
the provider URLs do, and only when the mock is on.

## Prerequisites

- **Elixir 1.14 with OTP 24, Node.js 24 and pnpm 10.** Node.js and pnpm run
  the Playwright tests and the `pnpm dev` script
  ([`package.json`](https://github.com/mockatoo/examples/blob/main/ueberauth-phoenix/package.json)).
- **Phoenix 1.7.18 and Ueberauth 0.10.8**, with `ueberauth_google` 0.12.1,
  `ueberauth_github` 0.8.3, `ueberauth_apple` 0.6.1 and `ueberauth_facebook`
  0.10.0 ([`mix.exs`](https://github.com/mockatoo/examples/blob/main/ueberauth-phoenix/mix.exs)).
- **A Mockatoo test account.** Sign up at
  [app.mockatoo.globalunderdog.com](https://app.mockatoo.globalunderdog.com),
  then copy the email and password from the dashboard.

The example is a long-running Phoenix server for local development and CI. Its
[README](https://github.com/mockatoo/examples/tree/main/ueberauth-phoenix#readme)
explains how to switch to real providers.

## Point the strategies at the mock

[`config/runtime.exs`](https://github.com/mockatoo/examples/blob/main/ueberauth-phoenix/config/runtime.exs)
picks the real or the mock credentials and URLs with one switch:

```elixir
use_mock =
  System.get_env("NODE_ENV") != "production" or
    System.get_env("MOCKATOO_FORCE") == "true"

origin =
  case System.get_env("MOCKATOO_URL") do
    value when is_binary(value) and value != "" -> value
    _ -> "https://app.mockatoo.globalunderdog.com"
  end

# …client credentials: the shared mockatoo / mockatoo-secret client when use_mock is true

if use_mock do
  config :ueberauth, Ueberauth.Strategy.Google.OAuth,
    site: origin <> "/google",
    authorize_url: "/o/oauth2/v2/auth",
    token_url: origin <> "/google/token"

  config :ueberauth, Ueberauth.Strategy.Github.OAuth,
    site: origin <> "/github/api/v3",
    authorize_url: origin <> "/github/login/oauth/authorize",
    token_url: origin <> "/github/login/oauth/access_token"

  config :ueberauth, Ueberauth.Strategy.Apple.OAuth,
    site: origin <> "/apple",
    authorize_url: "/auth/authorize",
    token_url: origin <> "/apple/auth/token"

  config :ueberauth, Ueberauth.Strategy.Facebook.OAuth,
    site: origin <> "/facebook/graph",
    authorize_url: origin <> "/facebook/dialog/oauth",
    token_url: "/oauth/access_token",
    token_method: :get
end
```

- `mockatoo` / `mockatoo-secret` is the shared client. It accepts any `http(s)`
  callback, so localhost and preview URLs need no provider setup.
- The mock is on whenever `NODE_ENV` isn't `production`, or when
  `MOCKATOO_FORCE` is `true`. The example's committed `.env` sets
  `MOCKATOO_FORCE=true`, so delete that line before you use real providers.
- Without `use_mock`, the strategies keep their real URLs and the app raises at
  startup if a provider's client ID or secret is missing.

## Wrap the strategies

Ueberauth reads its provider list at compile time, so
[`config/config.exs`](https://github.com/mockatoo/examples/blob/main/ueberauth-phoenix/config/config.exs)
always registers the wrapper modules:

```elixir
config :ueberauth, Ueberauth,
  base_path: "/auth",
  providers: [
    google: {UeberauthPhoenix.MockGoogle, [default_scope: "openid profile email"]},
    github: {UeberauthPhoenix.MockGithub, [default_scope: "user:email"]},
    apple:
      {UeberauthPhoenix.MockApple,
       [
         default_scope: "name email",
         response_mode: "form_post",
         callback_methods: ["GET", "POST"]
       ]},
    facebook:
      {UeberauthPhoenix.MockFacebook,
       [default_scope: "email,public_profile", profile_fields: "id,name,email"]}
  ]
```

[`lib/ueberauth_phoenix/mock_strategies.ex`](https://github.com/mockatoo/examples/blob/main/ueberauth-phoenix/lib/ueberauth_phoenix/mock_strategies.ex)
defines each wrapper. It checks the mock mode at request time and delegates to
the real strategy otherwise, so a real sign-in never runs mock-only code. The
Google wrapper reads the profile from the mock's signed `id_token` instead of
calling the userinfo endpoint:

```elixir
def handle_callback!(conn) do
  if mock_mode?() do
    # Mock-only: skip the userinfo call and read the claims from the
    # mock-signed id_token instead. Real mode delegates below, where the
    # strategy fetches Google's userinfo endpoint itself.
    result = Ueberauth.Strategy.Google.handle_callback!(conn)

    case result.private[:google_token] do
      %{other_params: %{"id_token" => id_token}} = token ->
        user = JOSE.JWT.peek_payload(id_token).fields

        %{result | assigns: Map.delete(result.assigns, :ueberauth_failure)}
        |> Plug.Conn.put_private(:google_token, token)
        |> Plug.Conn.put_private(:google_user, user)

      _ ->
        result
    end
  else
    Ueberauth.Strategy.Google.handle_callback!(conn)
  end
end
```

The GitHub and Facebook wrappers delegate every call to the real strategy. The
other functions in each wrapper (`uid`, `info`, `credentials`, `extra`) delegate
too.

## Bind the callbacks and read the user

[`router.ex`](https://github.com/mockatoo/examples/blob/main/ueberauth-phoenix/lib/ueberauth_phoenix_web/router.ex)
runs the `Ueberauth` plug on the same three routes for every provider, real or
mock:

```elixir
pipeline :auth do
  plug(Ueberauth)
end

scope "/", UeberauthPhoenixWeb do
  pipe_through([:browser, :auth])

  get("/auth/:provider", AuthController, :request)
  get("/auth/:provider/callback", AuthController, :callback)
  post("/auth/:provider/callback", AuthController, :callback)
end
```

[`auth_controller.ex`](https://github.com/mockatoo/examples/blob/main/ueberauth-phoenix/lib/ueberauth_phoenix_web/auth_controller.ex)
stores the email in the session and sends failures back to the home page:

```elixir
def callback(%{assigns: %{ueberauth_auth: auth}} = conn, _params) do
  conn
  |> Plug.Conn.fetch_session()
  |> put_session(:email, auth.info.email)
  |> redirect(to: "/")
end

def callback(%{assigns: %{ueberauth_failure: failure}} = conn, _params) do
  require Logger
  Logger.error("Ueberauth failure: #{inspect(failure)}")
  # …
  redirect(conn, to: "/?error=sign-in")
end
```

- The callback route accepts `POST` because Apple's `form_post` response mode
  posts to it.
- [`endpoint.ex`](https://github.com/mockatoo/examples/blob/main/ueberauth-phoenix/lib/ueberauth_phoenix_web/endpoint.ex)
  keeps the session in a signed cookie, so the app needs no database:

  ```elixir
  @session_options [
    store: :cookie,
    key: "_ueberauth_phoenix_session",
    signing_salt: "ueberauth-session",
    same_site: "Lax"
  ]
  ```

- Phoenix's cookie store needs a `secret_key_base` of at least 64 characters.
  `runtime.exs` takes it from `SESSION_SECRET` and raises if it's shorter.

## Handle provider differences

Ueberauth's real strategies already handle most provider quirks. These are the
settings the example adds, in `config.exs`, `runtime.exs` and the wrappers:

| Provider | What Ueberauth needs |
| --- | --- |
| Google | Relative `authorize_url`, and in the mock a wrapper that reads the claims from the `id_token` |
| GitHub | Absolute authorize and token URLs, a `user-agent` header, and the `user:email` scope |
| Apple | `response_mode: "form_post"`, `callback_methods: ["GET", "POST"]`, a `POST` callback route, and in the mock a hand-rolled token exchange |
| Facebook | `token_method: :get`, and `profile_fields: "id,name,email"` |

Apple is the hardest. The real strategy signs its client secret as a JWT from a
private key that a test environment doesn't have, so the mock-mode wrapper posts
the shared secret to the token endpoint itself and reads the email from the
mock-signed `id_token` without verifying it. In real mode it delegates to the
real strategy, which verifies the token:

```elixir
def handle_callback!(%Plug.Conn{params: %{"code" => code, "id_token" => id_token}} = conn) do
  if mock_mode?() do
    claims = JOSE.JWT.peek_payload(id_token).fields
    config = Application.get_env(:ueberauth, Ueberauth.Strategy.Apple.OAuth, [])

    body =
      URI.encode_query(
        client_id: config[:client_id],
        client_secret: config[:client_secret],
        code: code,
        grant_type: "authorization_code",
        redirect_uri: Ueberauth.Strategy.Helpers.callback_url(conn)
      )
    # …post the body to the mock's token URL and store the token and claims
  else
    Ueberauth.Strategy.Apple.handle_callback!(conn)
  end
end
```

See each provider's page, e.g. [Apple](providers/apple.md), for its flow and
known differences.

Discord, LinkedIn, Microsoft and X aren't in the example. Ueberauth's Discord
and Microsoft strategies hard-code their profile endpoints, the LinkedIn
strategy pins an incompatible `oauth2` dependency, and Ueberauth's Twitter
strategy uses OAuth 1.0 while Mockatoo's X provider uses OAuth 2.0.

## Run it

Create `.env.local` with a generated session secret, add your test credentials
to it, then run:

```sh
printf 'SESSION_SECRET=%s\n' "$(openssl rand -base64 48)" > .env.local
# Add MOCKATOO_TEST_EMAIL and MOCKATOO_TEST_PASSWORD to .env.local.
pnpm install
pnpm exec playwright install chromium
pnpm dev
```

Open http://localhost:3000, pick a provider, and sign in with your dashboard
email and password. To sign in as another user, add a tag to the email, e.g.
`you+alice@example.com` (see [Email tags](email-tags.md)). Set `PORT` to use
another port.

## Test with Playwright

To cover failures after setting up sign-in, see [OAuth failure testing](https://mockatoo.globalunderdog.com/learn/oauth-failure-testing).

The example tests the Phoenix app with Playwright, which only needs a running
server. [`playwright.config.ts`](https://github.com/mockatoo/examples/blob/main/ueberauth-phoenix/playwright.config.ts)
compiles the app and starts it:

```ts
const deployedURL = process.env.PLAYWRIGHT_BASE_URL;
const port = process.env.PORT || "3000";
const localURL = `http://localhost:${port}`;

export default defineConfig({
	testDir: "./tests",
	retries: process.env.CI ? 2 : 0,
	use: { baseURL: deployedURL || localURL },
	webServer: deployedURL
		? undefined
		: {
				command: "pnpm build && pnpm start",
				url: localURL,
				timeout: 120000,
			},
});
```

`pnpm build` runs `mix deps.get && mix compile`, and `pnpm start` runs
`mix phx.server` with the `.env` and `.env.local` files loaded.
[`tests/sign-in.spec.ts`](https://github.com/mockatoo/examples/blob/main/ueberauth-phoenix/tests/sign-in.spec.ts)
loops over the four providers. Each one signs in, reloads to check the cookie
session, and signs out; a second test clicks **Deny** and expects the failure
message:

```ts
await page.goto("/");
const signIn = page.getByRole("button", {
	name: `Sign in with ${provider}`,
	exact: true,
});
await signIn.click();
await page.getByLabel("Email", { exact: true }).fill(email);
await page.getByLabel("Password", { exact: true }).fill(password);
await page.getByRole("button", { name: "Log in with password" }).click();
await page.getByRole("button", { name: "Authorize", exact: true }).click();

await expect(page.getByText(email)).toBeVisible();
await page.reload();
await expect(page.getByText(email)).toBeVisible();
```

```ts
await page.getByRole("button", { name: "Deny", exact: true }).click();

await expect(page.getByRole("alert")).toHaveText(/^Sign-in failed/);
```

Add `MOCKATOO_TEST_EMAIL` and `MOCKATOO_TEST_PASSWORD` to `.env.local` or the
environment, then run `pnpm test`.

The [Playwright guide](playwright.md) covers fresh users per test and edge-case
tags, which work the same against a Phoenix app. Its token refresh test calls
Better Auth's refresh endpoint, which this example doesn't have.

## Run in CI

The example's
[workflow](https://github.com/mockatoo/examples/blob/main/.github/workflows/ueberauth-phoenix.yml)
sets up pnpm, Node.js 24, Elixir and OTP, generates a session secret, then
runs the checks with the credentials as secrets:

```yaml
- uses: erlef/setup-beam@v1
  with:
    elixir-version: "1.14.0"
    otp-version: "24.3"
- run: pnpm --dir ueberauth-phoenix install --frozen-lockfile
- name: Generate runtime secret
  run: echo "SESSION_SECRET=$(openssl rand -base64 48)" >> "$GITHUB_ENV"
- run: pnpm --dir ueberauth-phoenix exec playwright install --with-deps chromium
- run: pnpm --dir ueberauth-phoenix run ci
  env:
    MOCKATOO_TEST_EMAIL: ${{ secrets.MOCKATOO_TEST_EMAIL }}
    MOCKATOO_TEST_PASSWORD: ${{ secrets.MOCKATOO_TEST_PASSWORD }}
```

`pnpm run ci` runs the lint, the type check (`mix compile --warnings-as-errors`)
and the Playwright tests. More in [Run in CI](ci.md).

## Troubleshooting

Symptoms that every stack shares — the real provider's login page opening,
test credentials missing from the environment, a sign-in failing after a
password change — live in the [Playwright guide](playwright.md). The ones
specific to this setup:

| Symptom | Fix |
| --- | --- |
| `Set SESSION_SECRET to at least 64 characters in .env.local` on startup | Phoenix's cookie store needs a long `secret_key_base`. Generate one with `openssl rand -base64 48` |
| `Set GOOGLE_CLIENT_ID before starting the app` (or another provider's `_CLIENT_ID` or `_CLIENT_SECRET`) | The mock is off, so the app wants real credentials for all four providers. Keep `MOCKATOO_FORCE=true` in `.env` for the mock, or supply every provider's variables |
| The page shows `Sign-in failed. Try again.` | Authorization was denied or the callback failed. The server log has a `Ueberauth failure:` line with the reason. For Apple, keep the `POST` callback route and `callback_methods: ["GET", "POST"]` ([above](#handle-provider-differences)) |

## Next steps

- [All examples](https://github.com/mockatoo/examples): Phoenix, NestJS, Spring Boot, Flask, Laravel, Django, Auth.js, Better Auth, SvelteKit, Nuxt and Hono
- [Playwright](playwright.md) · [Email tags](email-tags.md) · [Account flow](account-flow.md) · [Run in CI](ci.md)
- [Let your coding agent sign in](https://mockatoo.globalunderdog.com/learn/coding-agent-sign-in): have Claude Code, Codex or Cursor set up sign-in and verify it with a passing test
- [OAuth on localhost, previews and CI](https://mockatoo.globalunderdog.com/learn/oauth-localhost-preview-ci): why each new URL needs a registered redirect URI, and how to sign in without one
- Use Mockatoo only outside production, and never commit its credentials.
