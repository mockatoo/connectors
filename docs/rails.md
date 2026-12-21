---
description: "Test Google, GitHub and Facebook OAuth sign-in in Rails with Mockatoo: OmniAuth strategies pointed at the mock, Playwright tests and CI."
title: "Rails OmniAuth mock OAuth login · Mockatoo"
datePublished: 2026-12-21
lastModified: 2026-12-21
tested:
  omniauth-rails: ["@playwright/test@1.66.1"]
---

# Rails

Sign in through OAuth in a Rails app with OmniAuth, locally and in CI, with
three of the eight providers Mockatoo mocks: Google, GitHub and Facebook.

There is no connector package for Rails. You don't need one: each OmniAuth
strategy accepts `client_options` with `site`, `authorize_url` and `token_url`,
so pointing it at the mock is initializer config. The example adds a small
`MockGoogleOauth2` subclass because `omniauth-google-oauth2` hardcodes Google's
userinfo and tokeninfo endpoints and checks the ID token issuer against
`accounts.google.com`.

**Example on GitHub:** [`mockatoo/examples/omniauth-rails`](https://github.com/mockatoo/examples/tree/main/omniauth-rails).

## How it works

1. Your sign-in button sends a `POST` request to `/auth/:provider` with a CSRF
   token (`omniauth-rails_csrf_protection`). OmniAuth redirects the browser to
   the provider's authorization endpoint: the mock's.
2. You (or a test) fill in the login page and click **Authorize**.
3. The mock redirects back to `GET /auth/:provider/callback`. OmniAuth exchanges
   the authorization code for tokens, and `SessionsController#create` reads the
   user's email from `request.env["omniauth.auth"]`.

Your routes, scopes and controller logic don't change. Only the client
credentials, the provider URLs and the mock Google subclass turn on, and only
when `use_mock` is true.

## Prerequisites

- **Ruby 3.2, Bundler, Node.js 24 and pnpm 10.** Node.js and pnpm run the
  Playwright tests and the `pnpm dev` script
  ([`package.json`](https://github.com/mockatoo/examples/blob/main/omniauth-rails/package.json)).
- **Rails 7.2.4, Puma 6.6.1 and OmniAuth 2.4.3**, with
  `omniauth-rails_csrf_protection` 1.0.2, `omniauth-google-oauth2` 1.2.3,
  `omniauth-github` 2.0.1 and `omniauth-facebook` 10.0.0
  ([`Gemfile`](https://github.com/mockatoo/examples/blob/main/omniauth-rails/Gemfile),
  [`Gemfile.lock`](https://github.com/mockatoo/examples/blob/main/omniauth-rails/Gemfile.lock)).
- **A Mockatoo test account.** Sign up at
  [app.mockatoo.globalunderdog.com](https://app.mockatoo.globalunderdog.com),
  then copy the email and password from the dashboard.

The example runs a long-lived Puma server for local development and CI. Its
[README](https://github.com/mockatoo/examples/tree/main/omniauth-rails#readme)
explains how to switch to real providers.

## Point OmniAuth at the mock

[`config/initializers/omniauth.rb`](https://github.com/mockatoo/examples/blob/main/omniauth-rails/config/initializers/omniauth.rb)
chooses mock or real credentials and URLs with one switch:

```ruby
use_mock =
  (ENV["NODE_ENV"] != "production" && ENV["RAILS_ENV"] != "production") ||
  ENV["MOCKATOO_FORCE"] == "true"

# Optional origin override for Mockatoo's own tests; unset uses the hosted service.
origin = ENV["MOCKATOO_URL"].to_s.empty? ? "https://app.mockatoo.globalunderdog.com" : ENV["MOCKATOO_URL"]

credential = lambda do |name|
  value = ENV[name].to_s
  return value unless value.empty?
  return name.end_with?("_CLIENT_SECRET") ? "mockatoo-secret" : "mockatoo" if use_mock

  raise "Set #{name} before starting the app"
end

OmniAuth.config.allowed_request_methods = [:post]
OmniAuth.config.on_failure = proc do |env|
  OmniAuth::FailureEndpoint.new(env).redirect_to_failure
end
```

- `mockatoo` / `mockatoo-secret` is the shared client. It accepts any `http(s)`
  callback, so localhost and preview URLs need no provider registration.
- The mock is active when neither `NODE_ENV` nor `RAILS_ENV` is `production`,
  or when `MOCKATOO_FORCE` is `true`. The example's committed `.env` sets
  `MOCKATOO_FORCE=true`; remove that line and set `RAILS_ENV=production` to use
  real providers.
- Outside mock mode, the initializer raises at startup if any provider's
  client ID or secret is missing.
- Setting `allowed_request_methods = [:post]` pairs with
  `omniauth-rails_csrf_protection`, which rejects `GET` sign-in starts and
  verifies Rails' CSRF token on every `POST /auth/:provider`.
- `on_failure` redirects denied or failed flows to `/auth/failure`.

## Subclass Google's strategy for the mock

In mock mode, the initializer defines `MockGoogleOauth2` and passes
`skip_jwt: true`:

```ruby
if use_mock
  # omniauth-google-oauth2 hardcodes Google's userinfo and tokeninfo URLs and
  # validates the ID token issuer against accounts.google.com.
  class MockGoogleOauth2 < OmniAuth::Strategies::GoogleOauth2
    option :name, "google_oauth2"

    def raw_info
      @raw_info ||= access_token.get("#{options.client_options[:site]}/v1/userinfo").parsed
    end

    def token_info(_access_token)
      {}
    end
  end
end
```

```ruby
  if use_mock
    google_options[:skip_jwt] = true
    google_options[:client_options] = {
      site: "#{origin}/google",
      authorize_url: "#{origin}/google/o/oauth2/v2/auth",
      token_url: "#{origin}/google/token"
    }

    github_options[:client_options] = {
      site: "#{origin}/github/api/v3",
      authorize_url: "#{origin}/github/login/oauth/authorize",
      token_url: "#{origin}/github/login/oauth/access_token"
    }

    facebook_options[:client_options] = {
      site: "#{origin}/facebook/graph",
      authorize_url: "#{origin}/facebook/dialog/oauth",
      token_url: "#{origin}/facebook/graph/oauth/access_token"
    }

    provider MockGoogleOauth2, credential.call("GOOGLE_CLIENT_ID"), credential.call("GOOGLE_CLIENT_SECRET"), google_options
  else
    provider :google_oauth2, credential.call("GOOGLE_CLIENT_ID"), credential.call("GOOGLE_CLIENT_SECRET"), google_options
  end

  provider :github, credential.call("GITHUB_CLIENT_ID"), credential.call("GITHUB_CLIENT_SECRET"), github_options
  provider :facebook, credential.call("FACEBOOK_CLIENT_ID"), credential.call("FACEBOOK_CLIENT_SECRET"), facebook_options
```

- `option :name, "google_oauth2"` keeps the request and callback paths at
  `/auth/google_oauth2` and `/auth/google_oauth2/callback`, matching the real
  strategy.
- `skip_jwt: true` skips `omniauth-google-oauth2`'s issuer check against
  `accounts.google.com`. In real mode, the initializer registers the stock
  `:google_oauth2` strategy, so production still verifies Google's ID token and
  calls Google's endpoints.
- Every `authorize_url` and `token_url` is a full URL, including Google's
  `authorize_url` and Facebook's `token_url`. Ruby's `oauth2` gem resolves
  paths with `URI.join`, which strips path prefixes like `/google` or
  `/facebook/graph` when the URL starts with `/`.

## Bind routes and cookie sessions

[`config/routes.rb`](https://github.com/mockatoo/examples/blob/main/omniauth-rails/config/routes.rb)
binds the callback, failure and sign-out routes:

```ruby
Rails.application.routes.draw do
  root "pages#index"
  get "/auth/:provider/callback", to: "sessions#create"
  get "/auth/failure", to: "sessions#failure"
  delete "/logout", to: "sessions#destroy"
end
```

[`app/controllers/sessions_controller.rb`](https://github.com/mockatoo/examples/blob/main/omniauth-rails/app/controllers/sessions_controller.rb)
stores the email in the session and sends failures back to `/?error=sign-in`:

```ruby
class SessionsController < ApplicationController
  def create
    auth = request.env["omniauth.auth"]
    email = auth&.dig("info", "email")

    if email.to_s.empty?
      redirect_to "/?error=sign-in"
      return
    end

    reset_session
    session[:email] = email
    redirect_to "/"
  end

  def failure
    redirect_to "/?error=sign-in"
  end

  def destroy
    reset_session
    redirect_to "/"
  end
end
```

The sign-in and sign-out buttons in
[`app/views/pages/index.html.erb`](https://github.com/mockatoo/examples/blob/main/omniauth-rails/app/views/pages/index.html.erb)
use `button_to`, which generates a form with Rails' CSRF token:

```erb
<%= button_to "Sign out", "/logout", method: :delete, class: "primary" %>
```

```erb
<%= button_to "/auth/google_oauth2", method: :post, class: "provider" do %>
  Google
<% end %>
```

[`config/application.rb`](https://github.com/mockatoo/examples/blob/main/omniauth-rails/config/application.rb)
uses a signed cookie store with no database and fails fast at boot if
`SESSION_SECRET` is missing or shorter than 32 characters:

```ruby
config.session_store :cookie_store, key: "_omniauth_rails_session"
config.middleware.use ActionDispatch::Cookies
config.middleware.use ActionDispatch::Session::CookieStore, key: "_omniauth_rails_session"

session_secret = ENV["SESSION_SECRET"].to_s
if session_secret.length < 32
  raise "Set SESSION_SECRET to at least 32 characters in .env.local"
end

config.secret_key_base = session_secret
```

## Handle provider differences

The three strategies share the same callback route and session logic. These are
the differences the example sets in `config/initializers/omniauth.rb`:

| Provider | What OmniAuth needs |
| --- | --- |
| Google | `MockGoogleOauth2` subclass with `raw_info` and `token_info`, `skip_jwt: true`, and full `authorize_url` and `token_url` |
| GitHub | `scope: "user:email"` so `omniauth-github` fetches `/user/emails`, plus full `authorize_url` and `token_url` |
| Facebook | `scope: "email,public_profile"`, `info_fields: "email,name"`, and a full `token_url` so `/facebook/graph` is not stripped |

Apple, Discord, LinkedIn, Microsoft and X aren't in the example. See each
provider's page, e.g. [Google](providers/google.md), [GitHub](providers/github.md)
or [Facebook](providers/facebook.md), for its flow and known differences.

## Run it

Create `.env.local` with a generated session secret, add your test credentials
to it, then run:

```sh
printf 'SESSION_SECRET=%s\n' "$(openssl rand -base64 32)" > .env.local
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

To cover failures after setting up sign-in, see
[OAuth failure testing](https://mockatoo.globalunderdog.com/learn/oauth-failure-testing).

[`playwright.config.ts`](https://github.com/mockatoo/examples/blob/main/omniauth-rails/playwright.config.ts)
installs gems and starts Puma before running the tests:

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

`pnpm build` runs `bundle config set --local path vendor/bundle && bundle install`,
and `pnpm start` runs `pnpm build` first before starting
`bundle exec puma -C config/puma.rb` with `.env` and `.env.local` loaded.
[`tests/sign-in.spec.ts`](https://github.com/mockatoo/examples/blob/main/omniauth-rails/tests/sign-in.spec.ts)
loops over Google, GitHub and Facebook. Each provider gets an authorize test
(sign in, reload to verify the cookie session, sign out) and a deny test:

```ts
for (const provider of ["Google", "GitHub", "Facebook"]) {
	test(`${provider}: authorize`, async ({ page }) => {
		// …read MOCKATOO_TEST_EMAIL and MOCKATOO_TEST_PASSWORD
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
		await page.getByRole("button", { name: "Sign out", exact: true }).click();
		await expect(signIn).toBeVisible();
		await expect(page.getByText(email)).toHaveCount(0);
	});

	test(`${provider}: deny`, async ({ page }) => {
		// …sign in, then click Deny
		await page.getByRole("button", { name: "Deny", exact: true }).click();

		await expect(page.getByRole("alert")).toHaveText(/^Sign-in failed/);
	});
}
```

Add `MOCKATOO_TEST_EMAIL` and `MOCKATOO_TEST_PASSWORD` to `.env.local` or the
environment, then run `pnpm test`.

The [Playwright guide](playwright.md) covers fresh users per test and edge-case
tags, which work the same against a Rails app.

## Run in CI

The example's
[workflow](https://github.com/mockatoo/examples/blob/main/.github/workflows/omniauth-rails.yml)
sets up pnpm, Node.js 24 and Ruby 3.2, generates `SESSION_SECRET`, installs
Chromium, and runs `pnpm run ci`:

```yaml
- uses: ruby/setup-ruby@v1
  with:
    ruby-version: "3.2"
- run: pnpm --dir omniauth-rails install --frozen-lockfile
- name: Generate runtime secret
  run: echo "SESSION_SECRET=$(openssl rand -base64 32)" >> "$GITHUB_ENV"
- run: pnpm --dir omniauth-rails exec playwright install --with-deps chromium
- run: pnpm --dir omniauth-rails run ci
  env:
    MOCKATOO_TEST_EMAIL: ${{ secrets.MOCKATOO_TEST_EMAIL }}
    MOCKATOO_TEST_PASSWORD: ${{ secrets.MOCKATOO_TEST_PASSWORD }}
```

`pnpm run ci` runs Biome lint, `tsc --noEmit`, `ruby -c` syntax checks on the
Rails config and controllers, and the Playwright tests. More in
[Run in CI](ci.md).

## Troubleshooting

Shared symptoms (the real provider's login page opening, missing test
credentials, sign-in failing after a password change) are in the
[Playwright guide](playwright.md).

If boot fails with `Set SESSION_SECRET to at least 32 characters in .env.local`,
generate a secret with `openssl rand -base64 32` and put it in `.env.local` or
the CI environment. If it fails with `Set GOOGLE_CLIENT_ID before starting the
app` (or the GitHub or Facebook equivalent), `RAILS_ENV` or `NODE_ENV` is
`production` without `MOCKATOO_FORCE=true`, so supply the real provider's
credentials.

`Sign-in failed. Try again.` means authorization was denied, OmniAuth routed to
`/auth/failure`, or `omniauth.auth` had no email. If a request hits
`/o/oauth2/v2/auth` or `/oauth/access_token` without its provider prefix, use
full URLs in `client_options` so Ruby's `oauth2` gem does not strip `/google`
or `/facebook/graph` via `URI.join`.

## Next steps

- [All examples](https://github.com/mockatoo/examples): Rails, Phoenix, NestJS, Remix, Spring Boot, Flask, Laravel, Django, Auth.js, Better Auth, SvelteKit, Nuxt and Hono
- [Playwright](playwright.md) · [Email tags](email-tags.md) · [Account flow](account-flow.md) · [Run in CI](ci.md)
- [Let your coding agent sign in](https://mockatoo.globalunderdog.com/learn/coding-agent-sign-in): have Claude Code, Codex or Cursor set up sign-in and verify it with a passing test
- [OAuth on localhost, previews and CI](https://mockatoo.globalunderdog.com/learn/oauth-localhost-preview-ci): why each new URL needs a registered redirect URI, and how to sign in without one
- Use Mockatoo only outside production, and never commit its credentials.
