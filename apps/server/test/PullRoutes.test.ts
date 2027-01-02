import { assert, describe, it } from "@effect/vitest"
import { makeBoard } from "@kira/board/Board"
import { ACTOR_HEADER, AGENT_HEADER } from "@kira/board/Handlers"
import { person } from "@kira/board/Values"
import * as Effect from "effect/Effect"
import { Base64 } from "effect/encoding"
import * as HttpServerResponse from "effect/http/HttpServerResponse"
import * as Option from "effect/Option"
import * as Redacted from "effect/Redacted"
import * as Schema from "effect/Schema"
import { afterEach, vi } from "vitest"
import { memory } from "../../../packages/board/test/sqlite.ts"
import { SourceError } from "../src/ImportJob.ts"
import { makePullRoutes } from "../src/PullRoutes.ts"
import { answeredBy, builtOf } from "./Calls.ts"

// A pull request's own page over a code host that is not here: what it would answer is given, and
// every request to it is kept, with whose token it came with.

const ADA = "ada@example.com"
const HEAD = "b".repeat(40)
const MOVED = "c".repeat(40)
const AT = "/api/pulls/acme/web/7"

afterEach(() => {
	vi.unstubAllGlobals()
})

interface Sent {
	readonly as: string | null
	readonly method: string
	readonly path: string
	readonly body: Schema.Json
}

const readJson = Schema.decodeUnknownSync(Schema.fromJsonString(Schema.Json))

const FILES = [
	{
		filename: "src/app.ts",
		status: "modified",
		additions: 1,
		deletions: 1,
		sha: "m1",
		patch: "@@ -1,2 +1,2 @@\n one\n-two\n+three",
	},
	{
		filename: "src/new.ts",
		previous_filename: "src/old.ts",
		status: "renamed",
		additions: 0,
		deletions: 0,
		sha: "m2",
	},
	{
		filename: "src/gone.ts",
		status: "removed",
		additions: 0,
		deletions: 1,
		sha: "m3",
		patch: "@@ -1 +0,0 @@\n-bye",
	},
	{ filename: "logo.png", status: "added", additions: 0, deletions: 0, sha: "m4" },
	{
		filename: ".env",
		status: "added",
		additions: 1,
		deletions: 0,
		sha: "m5",
		patch: "+KEY=made-up",
	},
]
const CONTENTS = new Map([
	["src/app.ts", { sha: "m1", bytes: new TextEncoder().encode("one\nthree\n") }],
	["src/new.ts", { sha: "m2", bytes: new TextEncoder().encode("same\n") }],
	["logo.png", { sha: "m4", bytes: new Uint8Array([137, 80, 78, 71, 0, 0, 1, 255]) }],
])

/** Pull request 7 on a project's repository, and Ada, signed in to the code host or not. */
const setUp = (
	over: {
		readonly signedIn?: boolean
		readonly head?: string
		/** null while it runs */
		readonly checks?: "success" | "failure" | null
		/** what the host answers whatever is written to it, in place of taking it */
		readonly refuses?: Response
		/** why the app may not read the repository's files, where it may not */
		readonly unread?: string
	} = {},
) => {
	const board = makeBoard(memory())
	board.people.join(ADA, "Ada", person(ADA, 1))
	board.projects.create({ id: "p1", title: "Web", code: true }, person(ADA, 1), "p1")
	board.projects.edit("p1", "repo", null, "https://github.com/acme/web", person(ADA, 1), "p1r")
	board.pullRequests.seen(
		{
			repo: "acme/web",
			number: 7,
			title: "Make login work",
			url: "https://github.com/acme/web/pull/7",
			state: "open",
			body: "",
			branch: "feature",
			head: HEAD,
			author: "sam-dev",
		},
		2,
	)
	board.pullComments.heard(
		{
			repo: "acme/web",
			number: 7,
			id: "line:12",
			author: "grace",
			writer: "member",
			verdict: null,
			body: "Why three?",
			path: "src/app.ts",
			line: 2,
			url: null,
			did: "written",
		},
		3,
	)
	const sent: Array<Sent> = []
	vi.stubGlobal("fetch", async (input: Request | string | URL, init?: RequestInit) => {
		const request = new Request(input, init)
		const path = new URL(request.url).pathname
		const text = await request.text()
		sent.push({
			as: request.headers.get("authorization"),
			method: request.method,
			path,
			body: text === "" ? null : readJson(text),
		})
		if (path === "/graphql" && text.includes("autoMergeAllowed")) {
			return Response.json({
				data: {
					repository: {
						autoMergeAllowed: true,
						pullRequest: {
							mergeStateStatus: "BLOCKED",
							isMergeQueueEnabled: false,
							baseRef: null,
							statusCheckRollup: {
								contexts: { nodes: [{ name: "test", status: "IN_PROGRESS", isRequired: true }] },
							},
						},
					},
				},
			})
		}
		if (request.method !== "GET") {
			return (
				over.refuses ??
				Response.json({
					id: 99,
					user: { login: "ada-gh", type: "User" },
					body: "Looks right",
					author_association: "MEMBER",
					html_url: "https://github.com/acme/web/pull/7#r99",
				})
			)
		}
		const contents = CONTENTS.get(path.slice("/repos/acme/web/contents/".length))
		if (contents !== undefined) {
			return Response.json({
				sha: contents.sha,
				encoding: "base64",
				content: Base64.encode(contents.bytes),
			})
		}
		const head = over.head ?? HEAD
		switch (path) {
			case "/repos/acme/web/pulls/7": {
				return Response.json({
					number: 7,
					node_id: "PR_7",
					state: "open",
					draft: false,
					merged: false,
					base: { ref: "main" },
					head: { sha: head },
					body: "It logs people in.",
					changed_files: FILES.length,
				})
			}
			case `/repos/acme/web/commits/${head}/check-runs`: {
				return Response.json({
					total_count: 1,
					check_runs: [
						over.checks === null
							? { status: "in_progress", conclusion: null }
							: { status: "completed", conclusion: over.checks ?? "success" },
					],
				})
			}
			case `/repos/acme/web/commits/${head}/status`: {
				return Response.json({ total_count: 0, state: "pending" })
			}
			case "/repos/acme/web/pulls/7/files": {
				return Response.json(FILES)
			}
			// the comment answered is itself an answer: 11 heads its thread
			case "/repos/acme/web/pulls/comments/12": {
				return Response.json({ id: 12, in_reply_to_id: 11 })
			}
			default: {
				return new Response("{}", { status: 404 })
			}
		}
	})
	const calls = builtOf(
		makePullRoutes(
			board,
			{
				tokenOf: () =>
					Effect.succeed(over.signedIn === false ? undefined : Redacted.make("ghu_ada")),
			},
			() => Effect.succeed(Redacted.make("ghs_app")),
			() =>
				over.unread === undefined
					? Effect.succeed(Redacted.make("ghs_files"))
					: Effect.fail(new SourceError({ why: over.unread })),
		),
	)
	const ask = (
		path: string,
		body?: Schema.Json,
		headers: Readonly<Record<string, string>> = { [ACTOR_HEADER]: ADA },
		method = body === undefined ? "GET" : "POST",
	) =>
		Effect.gen(function* () {
			const answered = yield* answeredBy(
				calls,
				new Request(`http://kira${path}`, {
					method,
					headers: { "content-type": "application/json", ...headers },
					...(body === undefined ? {} : { body: JSON.stringify(body) }),
				}),
			)
			const response = HttpServerResponse.toWeb(Option.getOrThrow(answered))
			const text = yield* Effect.promise(() => response.text())
			return { status: response.status, said: text === "" ? null : readJson(text) }
		}).pipe(Effect.scoped)
	/** What was written to the code host, which is what a person pressed for. */
	const written = () => sent.filter(({ method, as }) => method !== "GET" && as !== "Bearer ghs_app")
	return { ask, board, sent, written }
}

const APPROVE = { verdict: "approved", body: "Looks right", head: HEAD }
const fileAt = (path: string, mark: string) =>
	`${AT}/file?path=${encodeURIComponent(path)}&head=${HEAD}&mark=${mark}`

describe("a pull request's own page", () => {
	it.effect("reads it as the workspace's app: its description, its files and how it stands", () =>
		Effect.gen(function* () {
			const { ask, sent } = setUp()
			const { status, said } = yield* ask(AT)
			assert.strictEqual(status, 200)
			assert.deepStrictEqual(said, {
				now: {
					repo: "acme/web",
					number: 7,
					stands: "open",
					into: "main",
					head: HEAD,
					checks: "passing",
					later: "unknown",
				},
				body: "It logs people in.",
				work: {
					files: [
						{ path: "src/app.ts", kind: "changed", lines: { added: 1, removed: 1 }, mark: "m1" },
						{ path: "src/new.ts", kind: "renamed", from: "src/old.ts", lines: null, mark: "m2" },
						{ path: "src/gone.ts", kind: "removed", lines: { added: 0, removed: 1 }, mark: "m3" },
						{ path: "logo.png", kind: "added", lines: null, mark: "m4" },
						{ path: ".env", kind: "added", lines: null, mark: "m5" },
					],
					more: 0,
				},
			})
			assert.deepStrictEqual([...new Set(sent.map(({ as }) => as))], ["Bearer ghs_app"])
		}),
	)

	it.effect("asks the code host nothing of one kira was not told of, nor for a stranger", () =>
		Effect.gen(function* () {
			const { ask, sent } = setUp()
			assert.strictEqual((yield* ask("/api/pulls/acme/web/8")).status, 404)
			assert.strictEqual((yield* ask("/api/pulls/other/web/7")).status, 404)
			assert.strictEqual((yield* ask(AT, undefined, {})).status, 401)
			assert.deepStrictEqual(sent, [])
		}),
	)

	it.effect("reads one file before and after, whatever was done to it", () =>
		Effect.gen(function* () {
			const { ask } = setUp()
			assert.deepStrictEqual((yield* ask(fileAt("src/app.ts", "m1"))).said, {
				_tag: "Shown",
				before: "one\ntwo\n",
				after: "one\nthree\n",
			})
			assert.deepStrictEqual((yield* ask(fileAt("src/new.ts", "m2"))).said, {
				_tag: "Shown",
				before: "same\n",
				after: "same\n",
			})
			assert.deepInclude((yield* ask(fileAt("src/gone.ts", "m3"))).said, {
				_tag: "Shown",
				after: "",
			})
			assert.deepStrictEqual((yield* ask(fileAt("logo.png", "m4"))).said, { _tag: "Binary" })
		}),
	)

	it.effect(
		"shows the page of an app that may not read files, and says why one does not open",
		() =>
			Effect.gen(function* () {
				const { ask } = setUp({ unread: "Set Contents to Read-only." })
				assert.strictEqual((yield* ask(AT)).status, 200)
				const unread = yield* ask(fileAt("src/app.ts", "m1"))
				assert.strictEqual(unread.status, 502)
				assert.deepInclude(unread.said, { error: "Set Contents to Read-only." })
				// what a removed file held is in its change
				assert.deepInclude((yield* ask(fileAt("src/gone.ts", "m3"))).said, { _tag: "Shown" })
			}),
	)

	it.effect("reads no file that holds a secret, is not in it, or moved since", () =>
		Effect.gen(function* () {
			const { ask, sent } = setUp()
			assert.deepInclude((yield* ask(fileAt(".env", "m5"))).said, { _tag: "Hidden" })
			assert.deepInclude((yield* ask(fileAt("src/other.ts", "m1"))).said, { _tag: "Failed" })
			assert.deepInclude((yield* ask(fileAt("src/app.ts", "older"))).said, { _tag: "Failed" })
			assert.isFalse(sent.some(({ path }) => path.includes("/contents/")))
		}),
	)

	it.effect("sends a review as the person, on the commit they read, and shows it at once", () =>
		Effect.gen(function* () {
			const { ask, board, written } = setUp()
			assert.strictEqual((yield* ask(`${AT}/review`, APPROVE)).status, 200)
			assert.deepStrictEqual(written(), [
				{
					as: "Bearer ghu_ada",
					method: "POST",
					path: "/repos/acme/web/pulls/7/reviews",
					body: { commit_id: HEAD, event: "APPROVE", body: "Looks right" },
				},
			])
			const shown = () =>
				board.pullComments
					.on("acme/web#7")
					.flatMap(({ author, verdict }) => (verdict === null ? [] : [{ author, verdict }]))
			assert.deepStrictEqual(shown(), [{ author: "ada-gh", verdict: "approved" }])
			assert.strictEqual(board.pullRequests.one("acme/web#7")?.review, "approved")
			// the delivery that tells of it comes after, under the same id
			board.pullComments.heard(
				{
					repo: "acme/web",
					number: 7,
					id: "review:99",
					author: "ada-gh",
					writer: "member",
					verdict: "approved",
					body: "Looks right",
					path: null,
					line: null,
					url: null,
					did: "written",
				},
				9,
			)
			assert.lengthOf(shown(), 1)
		}),
	)

	it.effect("sends no review without words, or on a commit that is not its head any more", () =>
		Effect.gen(function* () {
			const { ask, written } = setUp({ head: MOVED })
			const wordless = { ...APPROVE, verdict: "changes_requested", body: "  " }
			assert.strictEqual((yield* ask(`${AT}/review`, wordless)).status, 400)
			assert.strictEqual((yield* ask(`${AT}/review`, APPROVE)).status, 409)
			assert.deepStrictEqual(written(), [])
		}),
	)

	it.effect("answers a comment on a line under the one that heads its thread", () =>
		Effect.gen(function* () {
			const { ask, written } = setUp()
			const reply = { to: "acme/web#7/line:12", body: "It is the third" }
			assert.strictEqual((yield* ask(`${AT}/reply`, reply)).status, 200)
			assert.deepStrictEqual(written(), [
				{
					as: "Bearer ghu_ada",
					method: "POST",
					path: "/repos/acme/web/pulls/7/comments/11/replies",
					body: { body: "It is the third" },
				},
			])
			const other = { to: "acme/web#7/line:13", body: "Hello" }
			assert.strictEqual((yield* ask(`${AT}/reply`, other)).status, 404)
			assert.lengthOf(written(), 1)
		}),
	)

	it.effect("refuses a different destination or merge method even at the same commit", () =>
		Effect.gen(function* () {
			const { ask, written } = setUp()
			const press = (into: string, method: string) =>
				ask(`${AT}/merge`, { head: HEAD, anyway: null, into, method })
			assert.strictEqual((yield* press("release", "squash")).status, 409)
			assert.strictEqual((yield* press("main", "rebase")).status, 409)
			assert.deepStrictEqual(written(), [])
			assert.strictEqual((yield* press("main", "squash")).status, 200)
		}),
	)

	it.effect("merges as the person, at the commit they were shown, the way its project says", () =>
		Effect.gen(function* () {
			const { ask, written } = setUp()
			assert.strictEqual((yield* ask(`${AT}/merge`, { head: HEAD, anyway: null })).status, 200)
			assert.deepStrictEqual(written(), [
				{
					as: "Bearer ghu_ada",
					method: "PUT",
					path: "/repos/acme/web/pulls/7/merge",
					body: { sha: HEAD, merge_method: "squash" },
				},
			])
		}),
	)

	it.effect("leaves it to GitHub as the person while its checks run, at that commit alone", () =>
		Effect.gen(function* () {
			const later = { head: HEAD, anyway: null, later: true }
			const running = setUp({ checks: null })
			assert.strictEqual((yield* running.ask(`${AT}/merge`, later)).status, 200)
			const [sent, ...more] = running.written()
			assert.deepStrictEqual(more, [])
			assert.deepInclude(sent, { as: "Bearer ghu_ada", method: "POST", path: "/graphql" })
			assert.include(JSON.stringify(sent?.body), "enablePullRequestAutoMerge")
			assert.deepNestedInclude(sent?.body, {
				"variables.input": { pullRequestId: "PR_7", expectedHeadOid: HEAD, mergeMethod: "SQUASH" },
			})
			// they pass now, or it moved: neither is what the person said yes to
			for (const now of [setUp(), setUp({ checks: null, head: MOVED })]) {
				assert.strictEqual((yield* now.ask(`${AT}/merge`, later)).status, 409)
				assert.deepStrictEqual(now.written(), [])
			}
		}),
	)

	it.effect("says what GitHub says no with, though it answers 200", () =>
		Effect.gen(function* () {
			const said = (message: string) => {
				const refuses = Response.json({ data: null, errors: [{ message }] })
				return Effect.map(
					setUp({ checks: null, refuses }).ask(`${AT}/merge`, {
						head: HEAD,
						anyway: null,
						later: true,
					}),
					(answer) => `${answer.status} ${JSON.stringify(answer.said)}`,
				)
			}
			assert.match(
				yield* said("Pull request Pull request is in clean status"),
				/^409 .*It was not merged\. Press Merge/u,
			)
			assert.match(yield* said("Not yours"), /^409 .*GitHub refused it: Not yours/u)
		}),
	)

	it.effect("turns auto-merge off as the person, and for no app", () =>
		Effect.gen(function* () {
			const { ask, written } = setUp()
			const off = (headers: Readonly<Record<string, string>>) =>
				ask(`${AT}/merge`, undefined, headers, "DELETE")
			assert.strictEqual(
				(yield* off({ [ACTOR_HEADER]: ADA, [AGENT_HEADER]: "Helper" })).status,
				403,
			)
			assert.deepStrictEqual(written(), [])
			assert.strictEqual((yield* off({ [ACTOR_HEADER]: ADA })).status, 200)
			const [sent] = written()
			assert.strictEqual(sent?.as, "Bearer ghu_ada")
			assert.include(JSON.stringify(sent?.body), "disablePullRequestAutoMerge")
			assert.deepNestedInclude(sent?.body, { "variables.input": { pullRequestId: "PR_7" } })
		}),
	)

	it.effect("merges one whose checks fail only on a yes to that, and none that moved", () =>
		Effect.gen(function* () {
			const failing = setUp({ checks: "failure" })
			assert.strictEqual(
				(yield* failing.ask(`${AT}/merge`, { head: HEAD, anyway: null })).status,
				409,
			)
			assert.deepStrictEqual(failing.written(), [])
			assert.strictEqual(
				(yield* failing.ask(`${AT}/merge`, { head: HEAD, anyway: "failing" })).status,
				200,
			)
			const moved = setUp({ head: MOVED })
			assert.strictEqual(
				(yield* moved.ask(`${AT}/merge`, { head: HEAD, anyway: null })).status,
				409,
			)
			assert.deepStrictEqual(moved.written(), [])
		}),
	)

	it.effect("writes nothing for an app's sign-in, or for a person not signed in there", () =>
		Effect.gen(function* () {
			const asks = [
				[`${AT}/review`, APPROVE],
				[`${AT}/reply`, { to: "acme/web#7/line:12", body: "Yes" }],
				[`${AT}/merge`, { head: HEAD, anyway: null }],
			] as const
			const app = setUp()
			const out = setUp({ signedIn: false })
			for (const [path, body] of asks) {
				const asAgent = yield* app.ask(path, body, {
					[ACTOR_HEADER]: ADA,
					[AGENT_HEADER]: "Helper",
				})
				assert.strictEqual(asAgent.status, 403, path)
				const { status, said } = yield* out.ask(path, body)
				assert.strictEqual(status, 409, path)
				assert.include(JSON.stringify(said), "Sign in to GitHub as yourself first")
			}
			assert.deepStrictEqual([...app.written(), ...out.written()], [])
		}),
	)

	it.effect("says why the code host refused, and that it can't tell when it broke", () =>
		Effect.gen(function* () {
			const refused = setUp({
				refuses: Response.json(
					{ message: "At least 1 approving review is required" },
					{ status: 405 },
				),
			})
			const no = yield* refused.ask(`${AT}/merge`, { head: HEAD, anyway: null })
			assert.strictEqual(no.status, 409)
			assert.deepInclude(no.said, {
				error: "GitHub refused it: At least 1 approving review is required",
			})
			const broke = setUp({ refuses: new Response("", { status: 502 }) })
			const unknown = yield* broke.ask(`${AT}/merge`, { head: HEAD, anyway: null })
			assert.strictEqual(unknown.status, 502)
			assert.include(JSON.stringify(unknown.said), "look on GitHub before you press again")
			assert.lengthOf(broke.written(), 1)
		}),
	)
})
