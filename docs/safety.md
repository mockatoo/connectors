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

Preview deployments are production builds, so `NODE_ENV` is `production` there. `MOCKATOO_FORCE=true` turns the mock on. Set it for previews and CI only, never in production or a committed `.env`. The examples do commit it, for their demos, so delete that line in your app. `MOCKATOO_FORCE` is a convention in the app's own code; the connectors don't read it. See [OAuth on previews and CI](https://mockatoo.globalunderdog.com/learn/oauth-localhost-preview-ci).

The switch matters because the OAuth client, `mockatoo` / `mockatoo-secret`, is shared and public on purpose. It protects nothing. Anyone can create a Mockatoo account, so a production app pointed at the mock would accept sign-ins you don't control.

## What reaches the hosted service

The connectors use the shared client in place of your production client ID and secret, so your real provider credentials aren't sent. Tokens from the mock only work at the mock. Real provider APIs reject them.

To run sign-in, the service handles:

- your test account's email and generated password
- the [test addresses](email-tags.md) that sign in
- your app's callback URL and requested scopes

Use test users only, never real users. See the [account flow](account-flow.md) for how accounts and sessions work.

## Sharing test credentials with a coding agent

Giving your coding agent the test password or the `mka_…` login code is an intended part of setup. The code contains the test email and password. Neither gives access to your production data or to a real Google, GitHub or other provider account.

The limit: anyone holding them can sign in as your test users, both at the mock and in any app pointed at it, and can view or regenerate the password. Protect non-production environments that hold sensitive data.

If they leak, sign in with a magic link sent to your inbox and regenerate the password. That also ends the other sessions started with the password. Keep the credentials in an ignored env file or CI secrets, out of source control. [Run in CI](ci.md) shows the secrets setup.

## Source code and outages

The [connectors, CLI and skill are open source](https://github.com/mockatoo/connectors). The service is hosted, and there's no self-hosted version. The CLI's `mockatoo local` command mocks only GitHub's happy path.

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

- [ ] The mock is selected only behind your non-production check.
- [ ] `MOCKATOO_FORCE` is unset in production and absent from committed `.env` files.
- [ ] `MOCKATOO_TEST_EMAIL` and `MOCKATOO_TEST_PASSWORD` are in an ignored env file or CI secrets.
- [ ] Previews and other non-production environments with sensitive data are access-protected.
- [ ] Test accounts and test data contain no real users.
- [ ] A staging sign-in passes with each real provider.
