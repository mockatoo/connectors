import { afterEach, describe, expect, it } from "vitest";
import { type LocalMock, startLocalMock } from "./local";

let mock: LocalMock | undefined;
afterEach(async () => {
	await mock?.close();
	mock = undefined;
});
const form = (values: Record<string, string>) => new URLSearchParams(values);

describe("startLocalMock", () => {
	it("runs the GitHub login, consent, token and user happy path", async () => {
		mock = await startLocalMock({ port: 0, email: "Test+ci@example.com" });
		const query =
			"client_id=x&redirect_uri=http%3A%2F%2Flocalhost%3A3000%2Fcb&state=st%20123&scope=read%3Auser";
		let response = await fetch(
			`${mock.url}/github/login/oauth/authorize?${query}`,
		);
		expect(response.status).toBe(200);
		expect(await response.text()).toContain('id="email"');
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
		const locationHeader = response.headers.get("location");
		expect(locationHeader).toBeTruthy();
		const location = new URL(locationHeader ?? "");
		response = await fetch(`${mock.url}/github/login/oauth/access_token`, {
			method: "POST",
			headers: { Accept: "application/json" },
			body: form({
				code: location.searchParams.get("code") ?? "",
				redirect_uri: location.origin + location.pathname,
			}),
		});
		const token = (await response.json()).access_token;
		response = await fetch(`${mock.url}/github/api/v3/user`, {
			headers: { Authorization: `Bearer ${token}` },
		});
		expect((await response.json()).email).toBe(mock.email);
	});

	it("upsells unsupported paths and rejects bad tokens and codes", async () => {
		mock = await startLocalMock({ port: 0 });
		let response = await fetch(`${mock.url}/google/authorize`, {
			headers: { Accept: "text/html" },
		});
		expect(response.status).toBe(404);
		expect(await response.text()).toContain("GET /google/authorize");
		response = await fetch(`${mock.url}/github/api/v3/user`);
		expect(response.status).toBe(401);
		response = await fetch(`${mock.url}/github/login/oauth/access_token`, {
			method: "POST",
			headers: { Accept: "application/json" },
			body: form({ code: "bad", redirect_uri: "http://x" }),
		});
		expect((await response.json()).error).toBe("bad_verification_code");
	});
});
