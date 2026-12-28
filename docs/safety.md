---
description: "Can a third-party mock sit in your auth flow? Yes for development, previews and tests, never production. What Mockatoo sees and how to keep it out."
title: "Is a hosted OAuth mock safe to use? · Mockatoo"
datePublished: 2026-12-28
lastModified: 2026-12-28
tested:
  authjs-next: [next-auth@5.0.0-beta.32, next@16.4.6, "@playwright/test@1.64.1"]
---

# Safety

Yes, you can put Mockatoo in your auth flow for development, previews and tests. No, never in production.

## Keep it out of production with your switch

The connectors don't check the environment. Your app decides when to use them, as in the Auth.js example's [`lib/auth.ts`](https://github.com/mockatoo/examples/blob/main/authjs-next/lib/auth.ts):

```ts
const useMock =
	process.env.NODE_ENV !== "production" ||
	process.env.MOCKATOO_FORCE === "true";
```

Preview deployments are production builds, so `NODE_ENV` is `production` there. `MOCKATOO_FORCE=true` turns the mock on. Set it for previews and CI only, never in production or a committed `.env`. The examples do commit it, for their demos, so delete that line in your app. `MOCKATOO_FORCE` is a convention in the app's own code; the connectors don't read it. If your production server doesn't set `NODE_ENV`, this check turns the mock on, so confirm it's set. See [OAuth on previews and CI](https://mockatoo.globalunderdog.com/learn/oauth-localhost-preview-ci).

The switch matters because the OAuth client, `mockatoo` / `mockatoo-secret`, is shared and public on purpose. It protects nothing. Anyone can create a Mockatoo account, so a production app pointed at the mock would accept sign-ins you don't control.

The same is true of a preview: anyone who can reach it while the mock is on can sign in with their own Mockatoo account. Put previews behind access protection, and don't connect them to production data.

With Supabase, the providers are registered on the project, so a switch in your code doesn't turn them off. [Never add them to a production project](supabase.md#keep-it-out-of-production).

## What reaches the hosted service

The connectors use the shared client in place of your production client ID and secret, so your real provider credentials aren't sent. Tokens from the mock only work at the mock. Real provider APIs reject them.

To run sign-in, the service handles:

- your test account's email and generated password
- the [test addresses](email-tags.md) that sign in
- your app's callback URL and requested scopes

The service runs on Vercel. Resend delivers the magic-link emails, so it receives your address and the sign-in link. PostHog receives account and sign-in events, request logs (method, path and status, without the query string), your page views and clicks on the dashboard and login-code page, and your email address when you open the dashboard. The CLI's [usage telemetry](https://github.com/mockatoo/connectors/blob/main/packages/cli/README.md#telemetry) is optional and separate.

Don't create Mockatoo accounts with customers' addresses. See the [account flow](account-flow.md) for how accounts and sessions work.

## Sharing test credentials with a coding agent

Giving your coding agent the test password or the `mka_…` login code is an intended part of setup. The code contains the test email and password. Neither gives access to a real Google, GitHub or other provider account. They don't reach production data either, as long as no app with the mock on connects to it.

The limit: anyone holding them can sign in as your address or any `+tag` of it, both at the mock and in any app pointed at it. If such an app uses a copy of production data, that sign-in may open your real account there. They can also view or regenerate the password.

If they leak, [sign in](https://app.mockatoo.globalunderdog.com/login) with a magic link sent to your inbox and regenerate the password, then update your env file and CI secrets. Regenerating ends the other Mockatoo sessions started with the password. It doesn't revoke OAuth tokens the mock already issued, which keep working at the mock, or end sessions in your own apps. End those sessions in each app.

Keep the credentials in an ignored env file or CI secrets, out of source control. [Run in CI](ci.md) shows the secrets setup.

## Source code and outages

The [connectors, CLI and skill are open source](https://github.com/mockatoo/connectors). The service is hosted, and there's no self-hosted version. The CLI's [`mockatoo local`](https://github.com/mockatoo/connectors/blob/main/packages/cli/README.md#free-local-mock-for-ci) command mocks only GitHub's happy path.

If Mockatoo is down, sign-in in development and tests stops. Production with the switch off doesn't call it. Check the [service status](https://mockatoo.globalunderdog.com/status).

## What passing tests don't prove

A mock can't show that your production credentials are right or your callback URL is registered. Keep a staging smoke test with each real provider you use. Each provider page lists its known differences:

- [Google](providers/google.md#known-differences)
- [GitHub](providers/github.md#known-differences)
- [Apple](providers/apple.md#known-differences)
- [Microsoft](providers/microsoft.md#known-differences)
- [Discord](providers/discord.md#known-differences)
- [LinkedIn](providers/linkedin.md#known-differences)
- [X](providers/x.md#known-differences)
- [Facebook](providers/facebook.md#known-differences)

## Check before you deploy

- The mock is selected only behind your non-production check.
- `MOCKATOO_FORCE` is unset in production and absent from committed `.env` files.
- `MOCKATOO_TEST_EMAIL` and `MOCKATOO_TEST_PASSWORD` are in an ignored env file or CI secrets.
- Previews and other reachable environments with the mock on are access-protected and don't use production data.
- No production Supabase project has the Mockatoo providers.
- A staging sign-in passes with each real provider.
