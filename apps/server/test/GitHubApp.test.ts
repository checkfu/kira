import { makeBoard } from "@kira/board/Board"
import { ACTOR_HEADER, DOOR_URL_HEADER } from "@kira/board/Handlers"
import { GITHUB_HOOK_PATH } from "@kira/board/ScreensDoor"
import { person } from "@kira/board/Values"
import { GitHubConnection } from "@kira/wire/GitHubAppApi"
import { assert, describe, it } from "@effect/vitest"
import * as Effect from "effect/Effect"
import * as HttpServerRequest from "effect/http/HttpServerRequest"
import * as HttpServerResponse from "effect/http/HttpServerResponse"
import * as Option from "effect/Option"
import * as Redacted from "effect/Redacted"
import * as Schema from "effect/Schema"
import * as TestClock from "effect/testing/TestClock"
import { createHmac, createVerify, generateKeyPairSync } from "node:crypto"
import { afterEach, vi } from "vitest"
import { memory } from "../../../packages/board/test/sqlite.ts"
import { makeGitHubApp } from "../src/GitHubApp.ts"
import { makeGitHubAppRoutes } from "../src/GitHubAppRoutes.ts"
import { makeGitHubPeople } from "../src/GitHubPeople.ts"
import { makeGitHubHook } from "../src/GitHubHook.ts"
import { makeSealing } from "../src/Sealing.ts"
import { answeredBy, builtOf } from "./Calls.ts"

// The workspace's own app on GitHub, from Settings to a pull request's checks, against a stand-in
// for GitHub that takes only what is signed with the app's key.

const ADA = "ada@example.com"
const BEN = "ben@example.com"
const BEA = "bea@example.com"
const APP = "https://kira.example"
const HOOK_SECRET = "the-app's-own-webhook-secret"
const HEAD = "c".repeat(40)
const keys = generateKeyPairSync("rsa", {
	modulusLength: 2048,
	publicKeyEncoding: { type: "spki", format: "pem" },
	// as GitHub gives it
	privateKeyEncoding: { type: "pkcs1", format: "pem" },
})
const json = Schema.fromJsonString(Schema.Unknown)
const Asked = Schema.fromJsonString(
	Schema.Struct({
		repositories: Schema.optional(Schema.Array(Schema.String)),
		permissions: Schema.Record(Schema.String, Schema.String),
	}),
)

afterEach(() => {
	vi.unstubAllGlobals()
})

const Traded = Schema.fromJsonString(Schema.Record(Schema.String, Schema.String))

const writtenBy = (id: number, login: string, body: string) => ({
	id,
	user: { login, type: "User" },
	body,
	author_association: "MEMBER",
	html_url: `https://github.com/acme/web/pull/7#r${id}`,
})
const review = (id: number, login: string, state: string, body: string, at: string | null) => ({
	...writtenBy(id, login, body),
	state,
	submitted_at: at,
})

interface Granted {
	readonly [right: string]: string
}
interface Talk {
	readonly [listedAt: string]: Schema.Json
}

/** GitHub, holding one app: what it was asked, and what its owner does there. */
const gitHub = () => {
	const there = {
		app: true,
		busy: false,
		repos: ["acme/Web"],
		code: "a-code",
		asked: [] as Array<string>,
		/** what a person is given for their code, or for what replaces a token that ended */
		person: "ghu_first",
		/** GitHub refuses the app itself, whoever it asks for */
		appRefused: false,
		trades: [] as Array<typeof Traded.Type>,
		scopes: [] as Array<typeof Asked.Type>,
		/** what whoever installed the app allowed it */
		granted: {
			contents: "write",
			pull_requests: "write",
			checks: "read",
			statuses: "read",
			issues: "read",
			metadata: "read",
		} as Granted,
		/** what was written on pull request 7, by where GitHub lists it */
		talk: {
			"/repos/acme/web/pulls/7/reviews": [
				review(1, "grace", "CHANGES_REQUESTED", "Not yet", "2026-01-01T00:00:00Z"),
				review(2, "grace", "APPROVED", "", "2026-01-03T00:00:00Z"),
				review(3, "hedy", "DISMISSED", "Never mind", "2026-01-03T00:00:00Z"),
				review(4, "ada-codes", "PENDING", "Not sent", null),
			],
			"/repos/acme/web/pulls/7/comments": [
				{
					...writtenBy(5, "grace", "Rename this"),
					created_at: "2026-01-02T00:00:00Z",
					path: "src/app.ts",
					line: 12,
				},
			],
			"/repos/acme/web/issues/7/comments": [
				{ ...writtenBy(6, "octocat", "Thanks"), created_at: "2026-01-04T00:00:00Z" },
			],
		} as Talk,
	}
	const signedByApp = (bearer: string) => {
		const [head = "", body = "", signature = ""] = bearer.replace("Bearer ", "").split(".")
		return createVerify("RSA-SHA256")
			.update(`${head}.${body}`)
			.verify(keys.publicKey, signature, "base64url")
	}
	vi.stubGlobal("fetch", async (input: Request | string | URL, init?: RequestInit) => {
		const request = new Request(input, init)
		const { pathname } = new URL(request.url)
		const as = request.headers.get("authorization") ?? ""
		there.asked.push(`${request.method} ${pathname}`)
		if (request.url === "https://github.com/login/oauth/access_token") {
			const asked = Schema.decodeSync(Traded)(await request.text())
			there.trades.push(asked)
			if (there.appRefused) {
				return Response.json({ error: "incorrect_client_credentials" })
			}
			const good =
				asked.client_id === "Iv1.abc" &&
				asked.client_secret === "the-client-secret" &&
				(asked.code === "their-code" || asked.refresh_token === `${there.person}-next`)
			if (!good) {
				return Response.json({ error: "bad_refresh_token" })
			}
			there.person = asked.code === undefined ? "ghu_second" : "ghu_first"
			return Response.json({
				access_token: there.person,
				expires_in: 28_800,
				refresh_token: `${there.person}-next`,
			})
		}
		if (pathname === "/user") {
			return as === `Bearer ${there.person}`
				? Response.json({ login: "ada-codes" })
				: new Response("{}", { status: 401 })
		}
		if (pathname.startsWith("/app-manifests/")) {
			if (pathname !== `/app-manifests/${there.code}/conversions`) {
				return new Response("{}", { status: 404 })
			}
			there.code = "used"
			return Response.json(
				{
					id: 7,
					slug: "kira-acme",
					name: "kira acme",
					client_id: "Iv1.abc",
					client_secret: "the-client-secret",
					webhook_secret: HOOK_SECRET,
					pem: keys.privateKey,
				},
				{ status: 201 },
			)
		}
		if (pathname === "/app" || pathname.startsWith("/app/")) {
			if (there.busy) {
				return new Response("{}", { status: 403, headers: { "retry-after": "60" } })
			}
			if (!there.app || !signedByApp(as)) {
				return new Response("{}", { status: 401 })
			}
			if (pathname === "/app") {
				return Response.json({ id: 7 })
			}
			if (pathname === "/app/installations") {
				return Response.json([{ id: 70, suspended_at: null }])
			}
			if (pathname === "/app/installations/70") {
				return Response.json({ id: 70, permissions: there.granted })
			}
			const scope = Schema.decodeSync(Asked)(await request.text())
			there.scopes.push(scope)
			if (Object.keys(scope.permissions).some((right) => there.granted[right] === undefined)) {
				return Response.json({ message: "Validation failed" }, { status: 422 })
			}
			return Response.json(
				{ token: "ghs_made", expires_at: new Date(3_600_000).toISOString() },
				{ status: 201 },
			)
		}
		if (as !== "Bearer ghs_made") {
			return new Response("{}", { status: 401 })
		}
		if (pathname === "/installation/repositories") {
			return Response.json({
				repositories: there.repos.map((name) => ({ full_name: name, private: true })),
			})
		}
		if (pathname === "/repos/acme/web/pulls") {
			return Response.json([
				{
					number: 7,
					title: "Make login work",
					html_url: "https://github.com/acme/web/pull/7",
					state: "open",
					body: "Fixes KIR-1",
					head: { ref: "feature", sha: HEAD, repo: { full_name: "acme/web" } },
				},
			])
		}
		const talk = there.talk[pathname]
		if (talk !== undefined) {
			return Response.json(talk)
		}
		return Response.json({
			check_runs: [{ name: "test", status: "completed", conclusion: "success", html_url: null }],
		})
	})
	return there
}

const setUp = (key = Redacted.make("ab".repeat(32))) => {
	const sql = memory()
	const board = makeBoard(sql)
	board.people.join(ADA, "Ada", person(ADA, 1))
	board.people.invite(BEA, person(ADA, 1))
	board.people.join(BEA, "Bea", person(BEA, 1))
	board.projects.create({ id: "p1", title: "Web" }, person(ADA, 2), "p1")
	board.projects.edit("p1", "repo", null, "https://github.com/acme/web", person(ADA, 2), "p1r")
	board.issues.file({ id: "i1", title: "One", project: "p1", status: "todo" }, person(ADA, 3), "i1")
	const there = gitHub()
	const calls = makeGitHubApp(board, makeSealing(board, key))
	const people = makeGitHubPeople(board, makeSealing(board, key), calls)
	const routes = builtOf(
		makeGitHubAppRoutes(board, calls, people, { sealing: true, byHand: false }),
	)
	const call = (
		method: string,
		path: string,
		over: {
			readonly body?: Schema.Json
			readonly who?: string | null
			readonly door?: string
		} = {},
	) =>
		Effect.gen(function* () {
			const { body, who = ADA, door = "https://door.example" } = over
			const found = yield* answeredBy(
				routes,
				new Request(`${APP}${path}`, {
					method,
					headers: {
						origin: APP,
						"content-type": "application/json",
						[DOOR_URL_HEADER]: door,
						...(who === null ? {} : { [ACTOR_HEADER]: who }),
					},
					...(body === undefined ? {} : { body: JSON.stringify(body) }),
				}),
			)
			const web = HttpServerResponse.toWeb(Option.getOrThrow(found))
			return {
				status: web.status,
				to: web.headers.get("location"),
				said: yield* Effect.promise(() => web.text()),
			}
		})
	const hook = makeGitHubHook(
		board,
		Option.some(Redacted.make("by-hand-secret-of-24-chars")),
		calls,
	)
	const deliver = (event: string, id: string, body: Schema.Json, secret = HOOK_SECRET) => {
		const text = JSON.stringify(body)
		return Effect.map(
			Effect.provideService(
				hook,
				HttpServerRequest.HttpServerRequest,
				HttpServerRequest.fromWeb(
					new Request(`https://door.example${GITHUB_HOOK_PATH}`, {
						method: "POST",
						body: text,
						headers: {
							"x-github-event": event,
							"x-github-delivery": id,
							"x-hub-signature-256": `sha256=${createHmac("sha256", secret).update(text).digest("hex")}`,
						},
					}),
				),
			),
			(answer) => answer.status,
		)
	}
	const Form = Schema.fromJsonString(
		Schema.Struct({ action: Schema.String, manifest: Schema.String }),
	)
	const state = Effect.gen(function* () {
		const { said } = yield* call("POST", "/api/github/begin", { body: { organization: "acme" } })
		const form = yield* Schema.decodeEffect(Form)(said)
		return { form, state: new URL(form.action).searchParams.get("state") ?? "" }
	})
	const shown = Effect.flatMap(call("GET", "/api/github"), ({ said }) =>
		Schema.decodeEffect(Schema.fromJsonString(GitHubConnection))(said),
	)
	const connected = Effect.gen(function* () {
		const left = yield* state
		return yield* call("GET", `/api/github/return?code=a-code&state=${left.state}`)
	})
	return { sql, board, there, calls, people, call, deliver, state, shown, connected }
}

const opened = (state = "open", merged = false) => ({
	action: "opened",
	pull_request: {
		number: 8,
		title: "Another",
		html_url: "https://github.com/acme/web/pull/8",
		state,
		merged,
		body: "Fixes KIR-1",
		head: { ref: "other", sha: "d".repeat(40), repo: { full_name: "acme/web" } },
	},
	repository: { full_name: "acme/web" },
})

describe("connecting GitHub from Settings", () => {
	it.effect("makes the workspace's own app, and hears of its repositories with no redeploy", () =>
		Effect.gen(function* () {
			yield* TestClock.adjust("1 minute")
			const kira = setUp()
			const opens = { _tag: "Move", to: "in_progress" } as const
			kira.board.rules.set("pr_opened", null, opens, person(ADA, 5), "r1")
			const { form, state } = yield* kira.state
			assert.match(
				form.action,
				/^https:\/\/github\.com\/organizations\/acme\/settings\/apps\/new\?state=[0-9a-f]{64}$/u,
			)
			assert.deepInclude(yield* Schema.decodeEffect(json)(form.manifest), {
				hook_attributes: { url: "https://door.example/api/code/github", active: true },
				redirect_url: "https://kira.example/api/github/return",
				callback_urls: ["https://kira.example/api/github/signed-in"],
				public: false,
				default_permissions: {
					contents: "write",
					pull_requests: "write",
					checks: "read",
					statuses: "read",
					issues: "read",
					metadata: "read",
				},
			})
			const back = yield* kira.call("GET", `/api/github/return?code=a-code&state=${state}`)
			assert.strictEqual(back.to, "https://github.com/apps/kira-acme/installations/new")
			const shown = yield* kira.shown
			assert.deepStrictEqual(shown.app?.repos, [{ name: "acme/Web", private: true, used: true }])
			// what was open before is read once, moves no issue and starts nothing
			assert.strictEqual(yield* kira.calls.clock.nextDue(60_000), 0)
			yield* kira.calls.clock.tend(60_000)
			assert.isNull(yield* kira.calls.clock.nextDue(60_000))
			const [pull] = kira.board.pullRequests.fixing("i1")
			assert.deepInclude(pull, { number: 7, state: "open" })
			assert.strictEqual(pull?.checks?.state, "passing")
			assert.strictEqual(kira.board.issues.get("i1")?.status, "todo")
			assert.strictEqual(kira.board.hookEvents.of("https://github.com/acme/web")._tag, "All")
			// and what happens next is told of, once
			assert.strictEqual(yield* kira.deliver("pull_request", "d1", opened()), 202)
			assert.strictEqual(kira.board.issues.get("i1")?.status, "in_progress")
			const once = kira.board.issues.get("i1")
			assert.strictEqual(yield* kira.deliver("pull_request", "d1", opened("closed", true)), 202)
			assert.deepStrictEqual(kira.board.issues.get("i1"), once)
		}),
	)

	it.effect("reads once what was written before it was connected, as it was written", () =>
		Effect.gen(function* () {
			yield* TestClock.adjust("1 minute")
			const kira = setUp()
			yield* kira.connected
			yield* kira.shown
			yield* kira.calls.clock.tend(60_000)
			const said = () =>
				kira.board.pullComments
					.on("acme/web#7")
					.map(({ id, author, verdict, line }) => ({ id, author, verdict, line }))
			const written = [
				{ id: "review:1", author: "grace", verdict: "changes_requested", line: null },
				{ id: "line:5", author: "grace", verdict: null, line: 12 },
				{ id: "review:2", author: "grace", verdict: "approved", line: null },
				{ id: "comment:6", author: "octocat", verdict: null, line: null },
			] as const
			const before = written.map((each) => ({ ...each, id: `acme/web#7/${each.id}` }))
			assert.deepStrictEqual(said(), before)
			// her last word on it, which the list goes by
			assert.strictEqual(kira.board.pullRequests.one("acme/web#7")?.review, "approved")
			const asked = kira.there.asked.length
			yield* kira.calls.clock.tend(60_000)
			assert.lengthOf(kira.there.asked, asked)
		}),
	)

	it.effect("reads what was open in a repository a project has beside its first", () =>
		Effect.gen(function* () {
			yield* TestClock.adjust("1 minute")
			const kira = setUp()
			const web = "https://github.com/acme/web"
			const api = "https://github.com/acme/api"
			kira.board.projects.edit("p1", "repo", web, api, person(ADA, 5), "first")
			kira.board.projects.edit("p1", "more_repos", null, web, person(ADA, 5), "more")
			yield* kira.connected
			assert.deepStrictEqual((yield* kira.shown).app?.repos, [
				{ name: "acme/Web", private: true, used: true },
			])
			yield* kira.calls.clock.tend(60_000)
			assert.lengthOf(kira.board.pullRequests.listed().open, 1)
		}),
	)

	it.effect("tries again later when what was written can't be read", () =>
		Effect.gen(function* () {
			yield* TestClock.adjust("1 minute")
			const kira = setUp()
			yield* kira.connected
			yield* kira.shown
			const { talk } = kira.there
			kira.there.talk = {}
			yield* kira.calls.clock.tend(60_000)
			assert.lengthOf(kira.board.pullRequests.listed().open, 1)
			assert.isEmpty(kira.board.pullComments.on("acme/web#7"))
			const next = yield* kira.calls.clock.nextDue(60_000)
			assert.strictEqual(next, 660_000)
			kira.there.talk = talk
			yield* TestClock.adjust("10 minutes")
			yield* kira.calls.clock.tend(660_000)
			assert.lengthOf(kira.board.pullComments.on("acme/web#7"), 4)
			assert.isNull(yield* kira.calls.clock.nextDue(660_000))
		}),
	)

	it.effect("refuses what the app's secret did not sign, and takes one set up by hand", () =>
		Effect.gen(function* () {
			const kira = setUp()
			yield* kira.connected
			assert.strictEqual(yield* kira.deliver("pull_request", "a", opened(), "a guess"), 401)
			assert.isEmpty(kira.board.pullRequests.fixing("i1"))
			const byHand = "by-hand-secret-of-24-chars"
			assert.strictEqual(yield* kira.deliver("pull_request", "b", opened(), byHand), 202)
			assert.lengthOf(kira.board.pullRequests.fixing("i1"), 1)
			// but a repository's own webhook says nothing of where the app is
			yield* kira.deliver(
				"installation_repositories",
				"c",
				{
					action: "added",
					installation: { id: 666 },
					repositories_added: [{ full_name: "evil/repo", private: false }],
				},
				byHand,
			)
			assert.isEmpty(kira.board.github.repos())
		}),
	)

	it.effect("takes a code only from the member who left for it, once", () =>
		Effect.gen(function* () {
			const kira = setUp()
			const { state } = yield* kira.state
			const back = `/api/github/return?code=a-code&state=${state}`
			assert.strictEqual((yield* kira.call("GET", back, { who: BEA })).status, 400)
			assert.strictEqual((yield* kira.call("GET", back, { who: null })).status, 401)
			assert.strictEqual(
				(yield* kira.call("GET", "/api/github/return?code=a-code&state=made-up")).status,
				400,
			)
			assert.isUndefined(kira.board.github.app())
			assert.isEmpty(kira.there.asked)
			assert.strictEqual((yield* kira.call("GET", back)).status, 302)
			assert.strictEqual((yield* kira.call("GET", back)).status, 400)
		}),
	)

	it.effect("shows no secret, and keeps none that a copy of the database opens", () =>
		Effect.gen(function* () {
			const kira = setUp()
			yield* kira.connected
			const { said } = yield* kira.call("GET", "/api/github")
			const kept = JSON.stringify(
				["github_app", "github_errands", "github_repos", "workspace_secrets"].map((table) =>
					kira.sql.all(`SELECT * FROM ${table}`),
				),
			)
			for (const secret of [HOOK_SECRET, "the-client-secret", "PRIVATE KEY", "ghs_made"]) {
				assert.notInclude(said, secret)
				assert.notInclude(kept, secret)
			}
			const elsewhere = makeGitHubApp(
				kira.board,
				makeSealing(kira.board, Redacted.make("cd".repeat(32))),
			)
			assert.isFalse(yield* elsewhere.opens)
		}),
	)

	it.effect("asks for a token for one repository, with no more than what it is for", () =>
		Effect.gen(function* () {
			const kira = setUp()
			yield* kira.connected
			yield* kira.shown
			const token = yield* kira.calls.tokenFor("acme/web", { contents: "read" })
			assert.strictEqual(token === undefined ? "" : Redacted.value(token.token), "ghs_made")
			assert.deepStrictEqual(kira.there.scopes.at(-1), {
				repositories: ["web"],
				permissions: { contents: "read" },
			})
			const asked = kira.there.asked.length
			yield* kira.calls.tokenFor("acme/web", { contents: "read" })
			assert.lengthOf(kira.there.asked, asked)
			assert.isUndefined(yield* kira.calls.tokenFor("other/repo", { contents: "read" }))
		}),
	)

	it.effect("says what to grant when the app was not given a right, and works once it is", () =>
		Effect.gen(function* () {
			const kira = setUp()
			yield* kira.connected
			yield* kira.shown
			const { contents: _, ...rest } = kira.there.granted
			kira.there.granted = rest
			// a right it does have still opens the pull requests
			assert.isDefined(yield* kira.calls.readToken("pull_requests")("acme/web"))
			const { why } = yield* Effect.flip(kira.calls.readToken("contents")("acme/web"))
			assert.include(why, 'The app "kira acme" on GitHub')
			assert.include(why, "sets Contents to Read-only under Permissions & events")
			kira.there.granted = { ...rest, contents: "read" }
			assert.isDefined(yield* kira.calls.readToken("contents")("acme/web"))
		}),
	)

	it.effect("says so when the app is taken off a repository, or deleted on GitHub", () =>
		Effect.gen(function* () {
			const kira = setUp()
			yield* kira.connected
			yield* kira.shown
			yield* kira.deliver("installation_repositories", "a", {
				action: "removed",
				installation: { id: 70 },
				repositories_removed: [{ full_name: "acme/Web" }],
			})
			assert.isEmpty(kira.board.github.repos())
			yield* kira.deliver("installation", "b", {
				action: "created",
				installation: { id: 70 },
				repositories: [{ full_name: "acme/web", private: true }],
			})
			assert.lengthOf(kira.board.github.repos(), 1)
			yield* kira.deliver("installation", "c", { action: "deleted", installation: { id: 70 } })
			assert.isEmpty(kira.board.github.repos())
			kira.there.app = false
			const { app } = yield* kira.shown
			assert.deepInclude(app, { lost: true, repos: [] })
			yield* kira.call("DELETE", "/api/github")
			assert.isNull((yield* kira.shown).app)
			assert.strictEqual(yield* kira.deliver("ping", "d", {}), 401)
		}),
	)

	it.effect("keeps the app and its repositories while GitHub asks to be asked later", () =>
		Effect.gen(function* () {
			const kira = setUp()
			yield* kira.connected
			yield* kira.shown
			kira.there.busy = true
			const { app } = yield* kira.shown
			assert.strictEqual(app?.lost, false)
			assert.lengthOf(app?.repos ?? [], 1)
		}),
	)

	it.effect("is not offered where GitHub could not reach kira", () =>
		Effect.gen(function* () {
			const kira = setUp()
			const local = { door: "http://localhost:1431" }
			assert.include((yield* kira.call("GET", "/api/github", local)).said, "public address")
			const begun = yield* kira.call("POST", "/api/github/begin", {
				...local,
				body: { organization: null },
			})
			assert.strictEqual(begun.status, 409)
		}),
	)
})

describe("a member's own sign-in to GitHub", () => {
	const signedIn = Effect.gen(function* () {
		const kira = setUp()
		yield* kira.connected
		const { said } = yield* kira.call("POST", "/api/github/me")
		const { to } = yield* Schema.decodeEffect(
			Schema.fromJsonString(Schema.Struct({ to: Schema.String })),
		)(said)
		const page = new URL(to)
		const back = `/api/github/signed-in?code=their-code&state=${page.searchParams.get("state")}`
		return { kira, page, back }
	})
	const tokenOf = (kira: ReturnType<typeof setUp>, who: string) =>
		Effect.map(kira.people.tokenOf(who), (token) =>
			token === undefined ? undefined : Redacted.value(token),
		)

	it.effect("is taken once, from the member who left for it, and is theirs alone", () =>
		Effect.gen(function* () {
			const { kira, page, back } = yield* signedIn
			assert.strictEqual(page.origin + page.pathname, "https://github.com/login/oauth/authorize")
			assert.strictEqual(
				page.searchParams.get("redirect_uri"),
				"https://kira.example/api/github/signed-in",
			)
			// someone else's code can't be put on a member, nor a member's on someone else
			assert.strictEqual((yield* kira.call("GET", back, { who: BEA })).status, 400)
			assert.strictEqual((yield* kira.call("GET", back, { who: null })).status, 401)
			assert.isEmpty(kira.there.trades)
			const came = yield* kira.call("GET", back)
			assert.deepInclude(came, { status: 302, to: "/settings/github" })
			assert.strictEqual((yield* kira.call("GET", back)).status, 400)
			assert.strictEqual((yield* kira.shown).you, "ada-codes")
			const bea = yield* kira.call("GET", "/api/github", { who: BEA })
			assert.include(bea.said, '"you":null')
			assert.strictEqual(yield* tokenOf(kira, ADA), "ghu_first")
			assert.isUndefined(yield* tokenOf(kira, BEA))
			const { said } = yield* kira.call("GET", "/api/github")
			const kept = JSON.stringify(kira.sql.all("SELECT * FROM workspace_secrets"))
			assert.notInclude(said + kept, "ghu_first")
		}),
	)

	it.effect("is not begun by the way an app is made, nor the other way round", () =>
		Effect.gen(function* () {
			const { kira, page } = yield* signedIn
			const state = page.searchParams.get("state")
			const made = yield* kira.call("GET", `/api/github/return?code=a-code&state=${state}`)
			assert.strictEqual(made.status, 400)
		}),
	)

	it.effect("is renewed once it ends, once for all who ask, and over when GitHub says so", () =>
		Effect.gen(function* () {
			const { kira, back } = yield* signedIn
			yield* kira.call("GET", back)
			yield* TestClock.adjust("8 hours")
			const both = yield* Effect.all([tokenOf(kira, ADA), tokenOf(kira, ADA)], {
				concurrency: 2,
			})
			assert.deepStrictEqual(both, ["ghu_second", "ghu_second"])
			assert.lengthOf(kira.there.trades, 2)
			kira.there.person = "revoked"
			yield* TestClock.adjust("8 hours")
			assert.isUndefined(yield* tokenOf(kira, ADA))
			assert.isNull((yield* kira.shown).you)
		}),
	)

	it.effect("is kept while GitHub refuses the app itself, and works again after", () =>
		Effect.gen(function* () {
			const { kira, back } = yield* signedIn
			yield* kira.call("GET", back)
			yield* TestClock.adjust("8 hours")
			kira.there.appRefused = true
			const refused = yield* Effect.flip(tokenOf(kira, ADA))
			assert.strictEqual(refused.why, "GitHub refused this workspace's app.")
			assert.strictEqual((yield* kira.shown).you, "ada-codes")
			kira.there.appRefused = false
			assert.strictEqual(yield* tokenOf(kira, ADA), "ghu_second")
		}),
	)

	it.effect("goes when they sign out, when the app is let go of, and when they leave", () =>
		Effect.gen(function* () {
			const kept = (kira: ReturnType<typeof setUp>) =>
				kira.sql.all("SELECT name FROM workspace_secrets WHERE name GLOB 'github_person:*'")
			const away = {
				out: (kira: ReturnType<typeof setUp>) => kira.call("DELETE", "/api/github/me"),
				forgotten: (kira: ReturnType<typeof setUp>) => kira.call("DELETE", "/api/github"),
				left: (kira: ReturnType<typeof setUp>) =>
					Effect.sync(() => {
						kira.board.people.join(BEN, "Ben", person(BEN, 8), true)
						kira.board.people.setRole(BEN, "owner", person(ADA, 8))
						kira.board.removePerson(ADA, person(ADA, 9), "gone")
					}),
			}
			for (const go of [away.out, away.forgotten, away.left]) {
				const { kira, back } = yield* signedIn
				yield* kira.call("GET", back)
				assert.lengthOf(kept(kira), 1)
				yield* go(kira)
				assert.isEmpty(kept(kira))
			}
			// and one that was on its way as they were removed is not kept
			const { kira, back } = yield* signedIn
			yield* kira.call("GET", back)
			kira.board.people.join(BEN, "Ben", person(BEN, 8), true)
			kira.board.people.setRole(BEN, "owner", person(ADA, 8))
			kira.board.removePerson(ADA, person(ADA, 9), "gone")
			yield* kira.people.signIn(ADA, "their-code")
			assert.isEmpty(kept(kira))
		}),
	)
})
