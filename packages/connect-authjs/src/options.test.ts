import { Auth, skipCSRFCheck } from "@auth/core";
import { afterEach, expect, it, vi } from "vitest";
import {
	MockApple,
	MockDiscord,
	MockFacebook,
	MockGitHub,
	MockGoogle,
	MockLinkedIn,
	MockMicrosoftEntraID,
	MockTwitter,
} from "./index";
import { MOCKATOO_URL } from "./shared";

vi.hoisted(() => {
	process.env.MOCKATOO_URL = "http://mock.test";
});

afterEach(() => vi.unstubAllEnvs());

type Options = {
	issuer?: string;
	enterprise?: { baseUrl?: string };
	authorization?: unknown;
	token?: unknown;
	userinfo?: unknown;
	clientId?: unknown;
	clientSecret?: unknown;
	profile?: unknown;
};
const options = (provider: object) =>
	(provider as { options?: unknown }).options as Options;

it("points every provider at the configured environment URL", () => {
	expect(options(MockGoogle()).issuer).toBe(`${MOCKATOO_URL}/google`);
	expect(options(MockApple()).issuer).toBe(`${MOCKATOO_URL}/apple`);
	expect(options(MockGitHub()).enterprise?.baseUrl).toBe(
		`${MOCKATOO_URL}/github`,
	);
	expect(options(MockMicrosoftEntraID()).issuer).toBe(
		`${MOCKATOO_URL}/login.microsoftonline.com/common/v2.0`,
	);
});

it("points Auth.js's Discord provider's three URLs at the mock, keeping its scope", () => {
	const provider = MockDiscord({
		authorization: { params: { prompt: "consent" } },
	});
	expect(options(provider)).toMatchObject({
		authorization: {
			url: "http://mock.test/discord/api/oauth2/authorize",
			params: { prompt: "consent" },
		},
		token: "http://mock.test/discord/api/oauth2/token",
		userinfo: "http://mock.test/discord/api/users/@me",
	});
	expect(options(provider)).not.toHaveProperty("issuer");
	// The app's workaround for Discord's iss names the real issuer; the mock's replaces it.
	expect(options(MockDiscord({ issuer: "https://discord.com" })).issuer).toBe(
		"http://mock.test/discord",
	);
	expect(options(MockDiscord()).token).toBe(
		`${MOCKATOO_URL}/discord/api/oauth2/token`,
	);
	expect(options(MockDiscord({ authorization: "x" })).authorization).toEqual({
		url: `${MOCKATOO_URL}/discord/api/oauth2/authorize`,
	});
});

it("points Auth.js's LinkedIn provider at the mock's LinkedIn issuer", () => {
	const provider = MockLinkedIn({});
	expect(options(provider)).toMatchObject({
		issuer: "http://mock.test/linkedin/oauth",
		clientId: "mockatoo",
		clientSecret: "mockatoo-secret",
	});
	expect(provider.type).toBe("oidc");
	expect(options(MockLinkedIn()).issuer).toBe(`${MOCKATOO_URL}/linkedin/oauth`);
});

it("points Auth.js's Twitter provider at the mock's X endpoints, keeping its query strings", () => {
	expect(options(MockTwitter({}))).toMatchObject({
		clientId: "mockatoo",
		clientSecret: "mockatoo-secret",
		authorization: {
			url: "http://mock.test/x/i/oauth2/authorize",
			params: { scope: "users.read tweet.read offline.access" },
		},
		token: "http://mock.test/x/2/oauth2/token",
		userinfo: {
			url: "http://mock.test/x/2/users/me?user.fields=profile_image_url",
		},
	});
	// An app's own scope and user.fields carry over, by URL or by params.
	const custom = options(
		MockTwitter({
			authorization:
				"https://x.com/i/oauth2/authorize?scope=users.read%20tweet.read%20users.email",
			userinfo:
				"https://api.x.com/2/users/me?user.fields=profile_image_url,confirmed_email",
		}),
	);
	expect(custom?.authorization).toEqual({
		url: `${MOCKATOO_URL}/x/i/oauth2/authorize`,
		params: { scope: "users.read tweet.read users.email" },
	});
	expect(custom?.userinfo).toEqual({
		url: `${MOCKATOO_URL}/x/2/users/me?user.fields=profile_image_url,confirmed_email`,
	});
	expect(
		options(MockTwitter({ authorization: { params: { scope: "users.read" } } }))
			.authorization,
	).toEqual({
		url: `${MOCKATOO_URL}/x/i/oauth2/authorize`,
		params: { scope: "users.read" },
	});
});

it("moves Auth.js's Facebook URLs to the mock, keeping their paths and versions", () => {
	const provider = MockFacebook({
		authorization: { params: { scope: "email,user_birthday" } },
	});
	expect(provider).toMatchObject({
		id: "facebook",
		authorization: { url: "http://mock.test/facebook/v19.0/dialog/oauth" },
		token: "http://mock.test/facebook/graph/oauth/access_token",
		userinfo: {
			url: "http://mock.test/facebook/graph/me?fields=id,name,email,picture",
			request: expect.any(Function),
		},
	});
	expect(options(provider)).toMatchObject({
		clientId: "mockatoo",
		clientSecret: "mockatoo-secret",
		authorization: { params: { scope: "email,user_birthday" } },
	});
	expect(MockFacebook().token).toBe(
		`${MOCKATOO_URL}/facebook/graph/oauth/access_token`,
	);
});

it.each([false, true])(
	"keeps custom Facebook URLs at the mock after Auth.js merges options (objects: %s)",
	async (objects) => {
		const authorization =
			"https://www.facebook.com/v24.0/dialog/oauth?scope=email,user_birthday";
		const token = "https://graph.facebook.com/v24.0/oauth/access_token";
		const userinfo =
			"https://graph.facebook.com/v24.0/me?fields=id,name,email,picture.type(large)";
		const profile = vi.fn();
		const provider = MockFacebook({
			clientId: "real-app",
			clientSecret: "real-secret",
			profile,
			authorization: objects
				? { url: authorization, params: { auth_type: "rerequest" } }
				: authorization,
			token: objects ? { url: token, params: { custom: "value" } } : token,
			userinfo: objects ? { url: userinfo } : userinfo,
		});
		expect(options(provider)).toMatchObject({
			clientId: "mockatoo",
			clientSecret: "mockatoo-secret",
			profile,
			authorization: {
				url: "http://mock.test/facebook/v24.0/dialog/oauth?scope=email,user_birthday",
				params: {
					scope: "email,user_birthday",
					...(objects ? { auth_type: "rerequest" } : {}),
				},
			},
			userinfo: {
				url: "http://mock.test/facebook/graph/v24.0/me?fields=id,name,email,picture.type(large)",
				request: expect.any(Function),
			},
		});
		expect(options(provider).token).toEqual(
			objects
				? {
						url: "http://mock.test/facebook/graph/v24.0/oauth/access_token",
						params: { custom: "value" },
					}
				: "http://mock.test/facebook/graph/v24.0/oauth/access_token",
		);
		const response = await Auth(
			new Request("http://app.test/api/auth/signin/facebook", {
				method: "POST",
			}),
			{
				providers: [provider],
				secret: "facebook-test-secret-at-least-thirty-two-characters",
				basePath: "/api/auth",
				trustHost: true,
				skipCSRFCheck,
			},
		);
		const target = new URL(response.headers.get("location") ?? "");
		expect(target.origin).toBe("http://mock.test");
		expect(target.pathname).toBe("/facebook/v24.0/dialog/oauth");
		expect(target.searchParams.get("scope")).toBe("email,user_birthday");
		if (objects) expect(target.searchParams.get("auth_type")).toBe("rerequest");
	},
);

it("takes Microsoft's tenant from the Auth.js issuer environment variable", () => {
	vi.stubEnv(
		"AUTH_MICROSOFT_ENTRA_ID_ISSUER",
		"https://login.microsoftonline.com/organizations/v2.0",
	);
	expect(options(MockMicrosoftEntraID()).issuer).toBe(
		`${MOCKATOO_URL}/login.microsoftonline.com/organizations/v2.0`,
	);
});

it("keeps a custom Microsoft profile mapping", () => {
	const profile = vi.fn();
	const provider = MockMicrosoftEntraID({ profile });
	expect(options(provider).profile).toBe(profile);
});
