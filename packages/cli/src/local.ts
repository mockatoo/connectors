import { randomBytes } from "node:crypto";
import {
	createServer,
	type IncomingMessage,
	type ServerResponse,
} from "node:http";

export type LocalMockOptions = { port?: number; email?: string };
export type LocalMock = { url: string; email: string; close(): Promise<void> };

type Code = {
	redirectUri: string;
	state?: string;
	scope: string;
	email: string;
};
const hosted = "https://mockatoo.globalunderdog.com/";
const footer = `Free local mock: GitHub sign-in, happy path only. Hosted Mockatoo adds 8 providers, error cases, token refresh and test users, free: <a href="${hosted}?utm_source=mockatoo-local&utm_medium=footer">${hosted}?utm_source=mockatoo-local&utm_medium=footer</a>`;
const escapeHtml = (value: string) =>
	value.replace(
		/[&<>"']/g,
		(char) =>
			(
				({
					"&": "&amp;",
					"<": "&lt;",
					">": "&gt;",
					'"': "&quot;",
					"'": "&#39;",
				}) as Record<string, string>
			)[char] ?? char,
	);
const message = (feature: string, kind: string) =>
	`${feature} isn't in the free local mock. Hosted Mockatoo supports it, free: ${hosted}?utm_source=mockatoo-local&utm_medium=${kind}`;
const loggedKinds = new Set<string>();
function logUpsell(kind: string, text: string): void {
	if (loggedKinds.has(kind)) return;
	loggedKinds.add(kind);
	console.error(`[mockatoo local] ${text}`);
}

export function startLocalMock(
	options: LocalMockOptions = {},
): Promise<LocalMock> {
	const port = options.port ?? 4010;
	const email =
		options.email ?? process.env.MOCKATOO_TEST_EMAIL ?? "test@example.com";
	const codes = new Map<string, Code>();
	const tokens = new Set<string>();
	let closePromise: Promise<void> | undefined;
	const activeResponses = new Set<ServerResponse>();
	const server = createServer(async (request, response) => {
		activeResponses.add(response);
		try {
			await handle(request, response);
		} catch (error) {
			if (!response.destroyed) {
				response.statusCode = 400;
				html(
					response,
					`Bad request: ${escapeHtml(error instanceof Error ? error.message : String(error))}`,
				);
			}
		} finally {
			activeResponses.delete(response);
		}
	});
	const close = (): Promise<void> => {
		if (closePromise) return closePromise;
		closePromise = new Promise((resolve) => {
			server.close(() => resolve());
		});
		return closePromise;
	};
	const listen = new Promise<LocalMock>((resolve, reject) => {
		const onError = (error: NodeJS.ErrnoException) => {
			if (error.code === "EADDRINUSE")
				reject(
					new Error(
						`Port ${port} is in use. Pass --port ${port} with a free port.`,
					),
				);
			else reject(error);
		};
		server.once("error", onError);
		server.listen(port, "127.0.0.1", () => {
			server.off("error", onError);
			const actual = (server.address() as import("node:net").AddressInfo).port;
			const url = `http://127.0.0.1:${actual}`;
			resolve({ url, email, close });
		});
	});
	async function handle(
		request: IncomingMessage,
		response: ServerResponse,
	): Promise<void> {
		const method = request.method ?? "GET";
		const parsed = new URL(request.url ?? "/", "http://local");
		const body = await readBody(request);
		const form = new URLSearchParams(body);
		const accept = request.headers.accept ?? "";
		if (method === "GET" && parsed.pathname === "/github/login/oauth/authorize")
			return login(response, rawQuery(request.url ?? ""));
		if (
			method === "POST" &&
			parsed.pathname === "/github/login/oauth/authorize"
		) {
			const query = required(form, "query");
			const postedEmail = form.get("email") ?? "";
			if (postedEmail.toLowerCase() === email.toLowerCase())
				return consent(response, query, email);
			if (postedEmail.includes("+")) {
				const text = message("Email tags (+…)", "tags");
				logUpsell("tags", text);
				return login(response, query, text);
			}
			const text = message("More than one test user", "users");
			logUpsell("users", text);
			return login(
				response,
				query,
				`This free local mock has one user: ${email}. ${text}`,
			);
		}
		if (
			method === "POST" &&
			parsed.pathname === "/github/login/oauth/consent"
		) {
			const query = required(form, "query");
			const decision = form.get("decision");
			if (decision === "deny") {
				const text = message("Testing denied consent", "deny");
				logUpsell("deny", text);
				html(response, `<p>${escapeHtml(text)}</p>`);
				return;
			}
			if (decision !== "approve") throw new Error("decision is required");
			const original = new URLSearchParams(query);
			const code = randomBytes(18).toString("hex");
			const redirectUri = required(original, "redirect_uri");
			let parsedRedirect: URL;
			try {
				parsedRedirect = new URL(redirectUri);
			} catch {
				throw new Error(
					"redirect_uri must be an absolute http(s) URL without a fragment or code parameter",
				);
			}
			if (
				!/^https?:$/.test(parsedRedirect.protocol) ||
				redirectUri.includes("#") ||
				parsedRedirect.hash ||
				parsedRedirect.searchParams.has("code")
			)
				throw new Error(
					"redirect_uri must be an absolute http(s) URL without a fragment or code parameter",
				);
			codes.set(code, {
				redirectUri,
				state: original.get("state") || undefined,
				scope: original.get("scope") ?? "",
				email,
			});
			const state = original.get("state");
			const separator = redirectUri.includes("?") ? "&" : "?";
			const params = `code=${encodeURIComponent(code)}${state ? `&state=${encodeURIComponent(state)}` : ""}`;
			response.statusCode = 302;
			response.setHeader("Location", `${redirectUri}${separator}${params}`);
			response.end();
			return;
		}
		if (
			method === "POST" &&
			parsed.pathname === "/github/login/oauth/access_token"
		) {
			if (form.get("grant_type") === "refresh_token") {
				const text = message("Token refresh", "refresh");
				logUpsell("refresh", text);
				return tokenError(response, "unsupported_grant_type", text, accept);
			}
			const code = codes.get(form.get("code") ?? "");
			if (!code || code.redirectUri !== form.get("redirect_uri"))
				return tokenError(
					response,
					"bad_verification_code",
					"The code passed is incorrect or expired.",
					accept,
				);
			codes.delete(form.get("code") ?? "");
			const token = `gho_local_${randomBytes(16).toString("hex")}`;
			tokens.add(token);
			return tokenResponse(
				response,
				{ access_token: token, token_type: "bearer", scope: code.scope },
				accept,
			);
		}
		if (method === "GET" && parsed.pathname === "/github/api/v3/user")
			return user(response, request, false);
		if (method === "GET" && parsed.pathname === "/github/api/v3/user/emails")
			return user(response, request, true);
		if (method === "GET" && parsed.pathname === "/github/avatar.svg") {
			response.statusCode = 200;
			response.setHeader("Content-Type", "image/svg+xml");
			response.end(
				'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1 1"><rect width="1" height="1" fill="#24292f"/></svg>',
			);
			return;
		}
		return unsupported(
			response,
			method,
			parsed.pathname,
			`${method} ${parsed.pathname}`,
			"unsupported",
			accept,
			404,
		);
	}
	function login(
		response: ServerResponse,
		query: string,
		upsell?: string,
	): void {
		const extra = upsell ? `<p>${escapeHtml(upsell)}</p>` : "";
		html(
			response,
			`<form method="post" action="/github/login/oauth/authorize"><input id="email" name="email"><input id="password" name="password" type="password"><input type="hidden" name="query" value="${escapeHtml(query)}"><button>Log in with password</button></form>${extra}`,
		);
	}
	function consent(
		response: ServerResponse,
		query: string,
		userEmail: string,
	): void {
		html(
			response,
			`<form method="post" action="/github/login/oauth/consent"><input type="hidden" name="query" value="${escapeHtml(query)}"><input type="hidden" name="email" value="${escapeHtml(userEmail)}"><button name="decision" value="approve">Authorize</button><button name="decision" value="deny">Deny</button></form>`,
		);
	}
	function user(
		response: ServerResponse,
		request: IncomingMessage,
		emails: boolean,
	): void {
		const token = (request.headers.authorization ?? "").match(
			/^Bearer\s+(.+)$/,
		)?.[1];
		if (!token || !tokens.has(token)) {
			response.statusCode = 401;
			json(response, { message: "Bad credentials" });
			return;
		}
		const local = email.split("@", 1)[0];
		if (emails) {
			json(response, [
				{ email, primary: true, verified: true, visibility: "public" },
			]);
			return;
		}
		json(response, {
			login: local.toLowerCase().replace(/[^a-z0-9]+/g, "-"),
			id: 1,
			name: local,
			email,
			avatar_url: `${urlFor(server)}/github/avatar.svg`,
			html_url: `${urlFor(server)}/github/${local.toLowerCase().replace(/[^a-z0-9]+/g, "-")}`,
			type: "User",
		});
	}
	function unsupported(
		response: ServerResponse,
		_method: string,
		_path: string,
		feature: string,
		kind: string,
		accept: string,
		status: number,
	): void {
		const text = message(feature, kind);
		logUpsell(kind, text);
		response.statusCode = status;
		if (accept.includes("text/html"))
			html(response, `<p>${escapeHtml(text)}</p>`);
		else json(response, { error: "not_supported", error_description: text });
	}
	return listen;
}

function rawQuery(target: string): string {
	const index = target.indexOf("?");
	return index < 0 ? "" : target.slice(index + 1);
}
function urlFor(server: ReturnType<typeof createServer>): string {
	const address = server.address() as import("node:net").AddressInfo;
	return `http://127.0.0.1:${address.port}`;
}
function required(form: URLSearchParams, key: string): string {
	const value = form.get(key);
	if (!value) throw new Error(`${key} is required`);
	return value;
}
function readBody(request: IncomingMessage): Promise<string> {
	return new Promise((resolve) => {
		let value = "";
		let settled = false;
		const finish = () => {
			if (settled) return;
			settled = true;
			request.off("data", onData);
			request.off("end", finish);
			request.off("aborted", finish);
			request.off("close", finish);
			resolve(value);
		};
		const onData = (chunk: string) => {
			value += chunk;
		};
		request.setEncoding("utf8");
		request.on("data", onData);
		request.on("end", finish);
		request.on("aborted", finish);
		request.on("close", finish);
	});
}
function html(response: ServerResponse, content: string): void {
	response.statusCode ||= 200;
	response.setHeader("Content-Type", "text/html; charset=utf-8");
	response.end(
		`<!doctype html><html><body>${content}<footer>${footer}</footer></body></html>`,
	);
}
function json(response: ServerResponse, value: unknown): void {
	response.setHeader("Content-Type", "application/json");
	response.end(JSON.stringify(value));
}
function tokenError(
	response: ServerResponse,
	error: string,
	description: string,
	accept: string,
): void {
	tokenResponse(response, { error, error_description: description }, accept);
}
function tokenResponse(
	response: ServerResponse,
	value: Record<string, string>,
	accept: string,
): void {
	if (accept.includes("application/json")) json(response, value);
	else {
		response.setHeader("Content-Type", "application/x-www-form-urlencoded");
		response.end(new URLSearchParams(value).toString());
	}
}
