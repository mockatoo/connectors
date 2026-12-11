import { request as httpRequest } from "node:http";
import { afterEach, describe, expect, it, vi } from "vitest";
import { type LocalMock, startLocalMock } from "./local";

let mocks: LocalMock[] = [];
afterEach(async () => {
	await Promise.all(mocks.map((mock) => mock.close()));
	mocks = [];
});
const form = (values: Record<string, string>) => new URLSearchParams(values);
const start = async (email = "test@example.com") => {
	const mock = await startLocalMock({ port: 0, email });
	mocks.push(mock);
	return mock;
};
const footer = "Free local mock: GitHub sign-in, happy path only.";

describe("startLocalMock", () => {
	it("preserves raw query and redirect encoding through the GitHub happy path", async () => {
		const mock = await start("Test+ci@example.com");
		const redirectUri = "http://localhost:3000/cb?existing=a%3Dz%20y";
		const query =
			"client_id=x&redirect_uri=http%3A%2F%2Flocalhost%3A3000%2Fcb%3Fexisting%3Da%253Dz%2520y&state=st%20123&scope=read%3Auser&name=O%27Reilly";
		let response = await fetch(
			`${mock.url}/github/login/oauth/authorize?${query}`,
		);
		expect(response.status).toBe(200);
		const loginHtml = await response.text();
		expect(loginHtml).toContain('id="email"');
		expect(loginHtml).toContain(
			`name="query" value="${query.replaceAll("&", "&amp;")}"`,
		);
		expect(loginHtml).toContain(footer);
		response = await fetch(`${mock.url}/github/login/oauth/authorize`, {
			method: "POST",
			body: form({ email: mock.email, query }),
		});
		expect(await response.text()).toContain("Authorize");
		response = await fetch(`${mock.url}/github/login/oauth/consent`, {
			method: "POST",
			redirect: "manual",
			body: form({ query, decision: "approve" }),
		});
		expect(response.status).toBe(302);
		const location = response.headers.get("location") ?? "";
		expect(location).toMatch(
			/^http:\/\/localhost:3000\/cb\?existing=a%3Dz%20y&code=[0-9a-f]+&state=st%20123$/,
		);
		const code = new URL(location).searchParams.get("code") ?? "";
		response = await fetch(`${mock.url}/github/login/oauth/access_token`, {
			method: "POST",
			headers: { Accept: "application/json" },
			body: form({ code, redirect_uri: redirectUri }),
		});
		const token = (await response.json()).access_token;
		response = await fetch(`${mock.url}/github/login/oauth/access_token`, {
			method: "POST",
			headers: { Accept: "application/json" },
			body: form({ code, redirect_uri: redirectUri }),
		});
		expect(response.status).toBe(200);
		expect((await response.json()).error).toBe("bad_verification_code");
		response = await fetch(`${mock.url}/github/api/v3/user`, {
			headers: { Authorization: `Bearer ${token}` },
		});
		expect((await response.json()).email).toBe(mock.email);
		response = await fetch(`${mock.url}/github/api/v3/user`, {
			headers: { Authorization: token },
		});
		expect(response.status).toBe(401);
	});

	it("closes promptly after a cancelled request", async () => {
		const mock = await start();
		const request = httpRequest(`${mock.url}/github/login/oauth/authorize`, {
			method: "POST",
			headers: {
				Expect: "100-continue",
				"Content-Length": "100",
			},
		});
		request.on("error", () => {});
		try {
			await new Promise<void>((resolve) => request.once("continue", resolve));
			request.destroy();
			await Promise.race([
				mock.close(),
				new Promise((_, reject) =>
					setTimeout(() => reject(new Error("close timed out")), 500),
				),
			]);
			await expect(fetch(`${mock.url}/`)).rejects.toThrow();
		} finally {
			request.destroy();
		}
	});

	it("rejects invalid consent redirect URIs", async () => {
		const mock = await start();
		for (const redirectUri of [
			"not-a-url",
			"https://example.com/callback#fragment",
			"https://example.com/callback#",
			"https://example.com/callback?code=old",
		]) {
			const response = await fetch(`${mock.url}/github/login/oauth/consent`, {
				method: "POST",
				redirect: "manual",
				body: form({
					query: `redirect_uri=${encodeURIComponent(redirectUri)}`,
					decision: "approve",
				}),
			});
			expect(response.status).toBe(400);
			expect(await response.text()).toContain("redirect_uri must be");
		}
	});

	it("shows tagged and other-email upsells with the footer", async () => {
		const mock = await start("test@example.com");
		const query = "redirect_uri=http%3A%2F%2Flocalhost%2Fcb";
		let response = await fetch(`${mock.url}/github/login/oauth/authorize`, {
			method: "POST",
			body: form({ query, email: "test+tag@example.com" }),
		});
		let html = await response.text();
		expect(html).toContain("Email tags (+…)");
		expect(html).toContain("utm_medium=tags");
		expect(html).toContain(footer);
		response = await fetch(`${mock.url}/github/login/oauth/authorize`, {
			method: "POST",
			body: form({ query, email: "other@example.com" }),
		});
		html = await response.text();
		expect(html).toContain(
			"This free local mock has one user: test@example.com.",
		);
		expect(html).toContain("More than one test user");
	});

	it("renders deny as HTML and refresh errors in both formats", async () => {
		const mock = await start();
		const query = "redirect_uri=http%3A%2F%2Flocalhost%2Fcb&state=x";
		let response = await fetch(`${mock.url}/github/login/oauth/consent`, {
			method: "POST",
			body: form({ query, decision: "deny" }),
		});
		expect(response.status).toBe(200);
		expect(response.headers.get("content-type")).toContain("text/html");
		expect(await response.text()).toContain("Testing denied consent");
		response = await fetch(`${mock.url}/github/login/oauth/access_token`, {
			method: "POST",
			headers: { Accept: "application/json" },
			body: form({ grant_type: "refresh_token" }),
		});
		expect((await response.json()).error_description).toContain(
			"Token refresh",
		);
		response = await fetch(`${mock.url}/github/login/oauth/access_token`, {
			method: "POST",
			body: form({ grant_type: "refresh_token" }),
		});
		expect(response.headers.get("content-type")).toContain(
			"application/x-www-form-urlencoded",
		);
		expect(await response.text()).toContain("unsupported_grant_type");
	});

	it("upsells unsupported paths and rejects bad tokens and codes", async () => {
		const first = await start();
		const second = await start();
		const error = vi.spyOn(console, "error");
		try {
			let response = await fetch(`${first.url}/google/authorize-two`, {
				headers: { Accept: "text/html" },
			});
			expect(response.status).toBe(404);
			expect(await response.text()).toContain("GET /google/authorize-two");
			response = await fetch(`${second.url}/google/authorize-two`, {
				headers: { Accept: "text/html" },
			});
			expect(response.status).toBe(404);
			expect(
				error.mock.calls.filter(([value]) =>
					String(value).includes("/google/authorize-two"),
				),
			).toHaveLength(1);
			response = await fetch(`${first.url}/github/api/v3/user`);
			expect(response.status).toBe(401);
			response = await fetch(`${first.url}/github/login/oauth/access_token`, {
				method: "POST",
				headers: { Accept: "application/json" },
				body: form({ code: "bad", redirect_uri: "http://x" }),
			});
			expect((await response.json()).error).toBe("bad_verification_code");
		} finally {
			error.mockRestore();
		}
	});
});
