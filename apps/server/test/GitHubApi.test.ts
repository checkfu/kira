import { assert, describe, it } from "@effect/vitest"
import { githubKey, readKey } from "@kira/board/GitHubKey"
import { TrackerIssue } from "@kira/board/TrackerImport"
import * as Schema from "effect/Schema"
import * as Effect from "effect/Effect"
import * as Redacted from "effect/Redacted"
import * as Fiber from "effect/Fiber"
import { TestClock } from "effect/testing"
import { afterEach, vi } from "vitest"
import { githubApi, keyOf } from "../src/GitHubApi.ts"

// GitHub's issues as an import reads them: only from api.github.com, a token only when given.

const TOKEN = "fake-github-token-3K9"

afterEach(() => {
	vi.unstubAllGlobals()
})

/** A GitHub that answers each path from `pages`, and notes what was asked of it. */
const github = (pages: ReadonlyMap<string, object>) => {
	const sent: Array<{
		url: string
		redirect: string | undefined
		auth: string | null
		agent: string | null
	}> = []
	vi.stubGlobal("fetch", (input: Request | string | URL, init?: RequestInit) => {
		// as the Workers runtime does: it takes "follow" and "manual", and throws on any other
		// before a request is made. A test that lets "error" through pins what cannot run.
		if (init?.redirect !== undefined && init.redirect !== "follow" && init.redirect !== "manual") {
			return Promise.reject(new TypeError(`Invalid redirect value: ${init.redirect}`))
		}
		const request = new Request(input, init)
		const url = new URL(request.url)
		sent.push({
			url: request.url,
			redirect: init?.redirect,
			auth: request.headers.get("authorization"),
			agent: request.headers.get("user-agent"),
		})
		const body = pages.get(`${url.pathname}${url.search}`)
		return Promise.resolve(
			body === undefined
				? new Response("{}", { status: 404 })
				: "redirectsTo" in body && typeof body.redirectsTo === "string"
					? new Response(null, { status: 302, headers: { location: body.redirectsTo } })
					: Response.json(body),
		)
	})
	return sent
}

/** An issue as GitHub answers it. */
interface GitHubIssue {
	readonly state: string
	readonly state_reason: string | null
	readonly assignee: { readonly login: string } | null
	readonly assignees?: ReadonlyArray<{ readonly login: string }>
	readonly pull_request?: { readonly url: string }
}

const issue = (number: number, more: Partial<GitHubIssue> = {}) => ({
	number,
	title: `Issue ${number}`,
	body: "Words",
	state: "open",
	state_reason: null,
	created_at: "2026-01-02T03:04:05Z",
	user: { login: "octo" },
	assignee: null,
	...more,
})

describe("the import's key for GitHub", () => {
	it("names repositories, and a token after a newline only when given", () => {
		assert.deepStrictEqual(readKey(githubKey(["acme/app", "acme/site"], "")), {
			repos: ["acme/app", "acme/site"],
			token: null,
		})
		assert.deepStrictEqual(readKey(githubKey(["https://github.com/acme/app.git"], ` ${TOKEN} `)), {
			repos: ["acme/app"],
			token: TOKEN,
		})
		for (const bad of ["", "\n" + TOKEN, "acme", "acme/app/extra", "../etc/passwd", "a b/c"]) {
			assert.strictEqual(readKey(bad), undefined, bad)
		}
		assert.strictEqual(githubApi("not a repo"), undefined)
	})

	it("keeps an issue's key in letters a key here can hold", () => {
		assert.strictEqual(keyOf("acme/my-app.js", 12), "MYAPPJS-12")
		assert.strictEqual(keyOf("acme/2048", 3), "GH-3")
	})
})

describe("GitHub's API", () => {
	it.effect(
		"reads a public repository with no token, from api.github.com alone, following no redirect",
		() =>
			Effect.gen(function* () {
				const sent = github(
					new Map(
						Object.entries({
							"/repos/acme/app": { full_name: "acme/app", private: false },
							"/repos/acme/app/assignees?per_page=100": [{ login: "octo" }, { login: "mona" }],
						}),
					),
				)
				const source = githubApi(githubKey(["acme/app"], ""))
				assert.isDefined(source)
				const teams = yield* source?.teams ?? Effect.succeed([])
				const people = yield* source?.people ?? Effect.succeed([])
				assert.deepStrictEqual(teams, [
					{ id: "acme/app", name: "acme/app", private: false, members: null },
				])
				assert.deepStrictEqual(
					people.map((each) => each.id),
					["octo", "mona"],
				)
				for (const each of sent) {
					assert.strictEqual(new URL(each.url).host, "api.github.com")
					assert.strictEqual(each.redirect, "manual")
					assert.strictEqual(each.auth, null)
					assert.strictEqual(each.agent, "kira-import")
				}
			}),
	)

	it.effect(
		"a redirect is said as a failure, and the token is not sent on to where it points",
		() =>
			Effect.gen(function* () {
				const sent = github(
					new Map<string, object>([
						["/repos/acme/app", { redirectsTo: "https://elsewhere.test/" }],
					]),
				)
				const source = githubApi(githubKey(["acme/app"], "ghp_secret"))
				const failed = yield* Effect.flip(source?.teams ?? Effect.succeed([]))
				assert.strictEqual(failed.why, "GitHub answered 302.")
				assert.deepStrictEqual(
					sent.map((each) => new URL(each.url).host),
					["api.github.com"],
				)
			}),
	)

	it.effect(
		"is read as the workspace's app where no token was given, each repository by its own",
		() =>
			Effect.gen(function* () {
				const repo = (name: string) => ({ full_name: name, private: true })
				const sent = github(
					new Map<string, object>([
						["/repos/acme/app", repo("acme/app")],
						["/repos/acme/site", repo("acme/site")],
					]),
				)
				const appToken = (name: string) =>
					name === "acme/app" ? Effect.succeed(Redacted.make("ghs_app")) : Effect.undefined
				const both = ["acme/app", "acme/site"]
				yield* githubApi(githubKey(both, ""), appToken)?.teams ?? Effect.succeed([])
				assert.sameMembers(
					sent.map(({ auth }) => auth),
					["Bearer ghs_app", null],
				)
				sent.length = 0
				yield* githubApi(githubKey(both, "ghp_own"), appToken)?.teams ?? Effect.succeed([])
				assert.deepStrictEqual(
					sent.map(({ auth }) => auth),
					["Bearer ghp_own", "Bearer ghp_own"],
				)
			}),
	)

	it.effect(
		"sends a given token as a bearer, and reads issues a page at a time, leaving pull requests out",
		() =>
			Effect.gen(function* () {
				const full = Array.from({ length: 100 }, (_, index) => issue(index + 1))
				const sent = github(
					new Map(
						Object.entries({
							"/repos/acme/app/issues?state=all&sort=created&direction=asc&per_page=100&page=1": [
								...full.slice(0, 98),
								issue(99, { pull_request: { url: "x" } }),
								issue(100, {
									state: "closed",
									state_reason: "not_planned",
									assignee: { login: "mona" },
									assignees: [{ login: "mona" }, { login: "hubot" }],
								}),
							],
							"/repos/acme/app/issues?state=all&sort=created&direction=asc&per_page=100&page=2": [
								issue(101, { state: "closed", state_reason: "completed" }),
							],
							"/repos/acme/site/issues?state=all&sort=created&direction=asc&per_page=100&page=1":
								[],
						}),
					),
				)
				const source = githubApi(githubKey(["acme/app", "acme/site"], TOKEN))
				const first = yield* source?.page("issues", null) ?? Effect.die("no source")
				assert.strictEqual(first.items.length, 99)
				assert.strictEqual(first.next, "0:2")
				assert.deepStrictEqual(first.items.at(-1), {
					id: "acme.app-100",
					key: "APP-100",
					title: "Issue 100",
					description: "Words",
					createdAt: Date.parse("2026-01-02T03:04:05Z"),
					creatorId: "octo",
					group: "canceled",
					priority: 0,
					assigneeId: "mona",
					projectId: null,
					parentId: null,
					teamId: "acme/app",
					labels: [],
					milestone: null,
					alsoAssigned: ["hubot"],
				})
				const second = yield* source?.page("issues", first.next) ?? Effect.die("no source")
				assert.deepStrictEqual(
					second.items.map((each) => Schema.decodeUnknownSync(TrackerIssue)(each).group),
					["completed"],
				)
				// the first repository ends: the next one's first page
				assert.strictEqual(second.next, "1:1")
				const third = yield* source?.page("issues", second.next) ?? Effect.die("no source")
				assert.deepStrictEqual([third.items, third.next], [[], null])
				assert.isTrue(sent.every((each) => each.auth === `Bearer ${TOKEN}`))
				// nothing else comes from GitHub
				const projects = yield* source?.page("projects", null) ?? Effect.die("no source")
				assert.deepStrictEqual([projects.items, projects.next], [[], null])
			}),
	)

	it.effect("reads comments onto the issue their address names, with the writer's login", () =>
		Effect.gen(function* () {
			github(
				new Map(
					Object.entries({
						"/repos/acme/app/issues/comments?sort=created&direction=asc&per_page=100&page=1": [
							{
								id: 77,
								body: "Seen it too",
								created_at: "2026-01-03T00:00:00Z",
								user: { login: "passer" },
								issue_url: "https://api.github.com/repos/acme/app/issues/5",
							},
						],
					}),
				),
			)
			const source = githubApi(githubKey(["acme/app"], ""))
			const page = yield* source?.page("comments", null) ?? Effect.die("no source")
			assert.deepStrictEqual(page.items, [
				{
					id: "acme.app-comment-77",
					issueId: "acme.app-5",
					teamId: "acme/app",
					body: "Seen it too",
					authorId: "passer",
					authorName: "passer",
					createdAt: Date.parse("2026-01-03T00:00:00Z"),
					parentId: null,
				},
			])
		}),
	)

	it.effect("fails a read GitHub never answers once its time is up, as one to try again", () =>
		Effect.gen(function* () {
			vi.stubGlobal("fetch", () => new Promise<Response>(() => {}))
			const source = githubApi(githubKey(["acme/web"], ""))
			const reading = yield* Effect.forkChild(Effect.flip(source?.teams ?? Effect.die("no source")))
			yield* TestClock.adjust("44 seconds")
			assert.isUndefined(reading.pollUnsafe())
			yield* TestClock.adjust("2 seconds")
			const failed = yield* Fiber.join(reading)
			// not a refusal of the key: the import waits and tries again
			assert.deepStrictEqual(
				[failed.why, failed.refused === true],
				["GitHub didn't answer in time.", false],
			)
		}),
	)

	it.effect("says a missing or private repository needs a token, and refuses to go on", () =>
		Effect.gen(function* () {
			github(new Map(Object.entries({})))
			const source = githubApi(githubKey(["acme/hidden"], ""))
			const failed = yield* Effect.flip(source?.teams ?? Effect.die("no source"))
			assert.deepStrictEqual([failed.refused, failed.why.includes("token")], [true, true])
		}),
	)
})
