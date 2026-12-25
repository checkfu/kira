import { EVENT_CATALOG } from "@kira/board/AutomationEvents"
import { makeBoard } from "@kira/board/Board"
import { person } from "@kira/board/Values"
import { assert, describe, it } from "@effect/vitest"
import * as Effect from "effect/Effect"
import * as ConfigProvider from "effect/ConfigProvider"
import * as HttpServerRequest from "effect/http/HttpServerRequest"
import * as Option from "effect/Option"
import * as Redacted from "effect/Redacted"
import { createHmac } from "node:crypto"
import { GITHUB_HOOK_PATH, HOOK_BODY_MOST, hookSecret, makeGitHubHook } from "../src/GitHubHook.ts"
import { memory } from "../../../packages/board/test/sqlite.ts"

// The code host's webhook: signed with the workspace's secret over its bytes as
// they came, or nothing in it is read.

/** Reads the workspace's secret from exactly what was given: no snapshot of this process's
 * environment stands in for it. */
const readSecret = async (secret: string | undefined) => {
	const given = Effect.provideService(
		hookSecret,
		ConfigProvider.ConfigProvider,
		ConfigProvider.fromEnvRecord(secret === undefined ? {} : { GITHUB_WEBHOOK_SECRET: secret }),
	)
	try {
		return Option.getOrUndefined(await Effect.runPromise(given))
	} catch (error) {
		return error
	}
}
describe("the workspace's webhook secret", () => {
	it("holds none when none was given", async () => {
		assert.strictEqual(await readSecret(undefined), undefined)
	})

	it("stops the workspace when the one given is too short to hold a guess off", async () => {
		const stopped = await readSecret("it is a secret")
		assert.match(String(stopped), /shorter than 24 characters/u)
	})

	it("holds one long enough whole", async () => {
		assert.notStrictEqual(await readSecret("a".repeat(24)), undefined)
	})
})

const ADA = "ada@example.com"
const SECRET = "it is a secret"
const HEAD = "c".repeat(40)

const signed = (body: string, secret = SECRET) =>
	`sha256=${createHmac("sha256", secret).update(body).digest("hex")}`

const delivery = (
	over: {
		repo?: string
		body?: string
		merged?: boolean
		state?: string
		/** the repository its head is in: the same as the base's when left out; null once it is deleted */
		headRepo?: string | null
		/** when it last changed, by the host's clock */
		updated?: string
	} = {},
) =>
	JSON.stringify({
		action: "opened",
		pull_request: {
			number: 7,
			title: "Make login work",
			html_url: "https://github.com/acme/web/pull/7",
			state: over.state ?? "open",
			merged: over.merged ?? false,
			...(over.updated === undefined ? {} : { updated_at: over.updated }),
			body: over.body ?? "Fixes KIR-1",
			user: { login: "bea" },
			head: {
				ref: "feature",
				sha: HEAD,
				repo:
					over.headRepo === null ? null : { full_name: over.headRepo ?? over.repo ?? "acme/web" },
			},
		},
		repository: { full_name: over.repo ?? "acme/web" },
	})

/** A check run's delivery: "test" on the pull request's head, completed as `conclusion`. */
const checkRun = (conclusion: string) =>
	JSON.stringify({
		action: "completed",
		check_run: {
			name: "test",
			head_sha: HEAD,
			status: "completed",
			conclusion,
			html_url: "https://github.com/acme/web/runs/1",
		},
		repository: { full_name: "acme/web" },
	})

interface Wrote {
	readonly event: "pull_request_review" | "pull_request_review_comment" | "issue_comment"
	readonly action: string
	readonly id?: number
	readonly body?: string | null
	readonly login?: string
	readonly type?: string
	readonly association?: string
	readonly state?: string
	/** which version of the file its line counts in */
	readonly side?: "LEFT"
	/** an issue's comment that is on no pull request */
	readonly issue?: boolean
}

/** Something written on pull request 7, which octocat opened, as the code host delivers it. */
const wrote = (over: Wrote) => {
	const comment = {
		id: over.id ?? 1,
		user: { login: over.login ?? "grace", type: over.type ?? "User" },
		body: over.body === undefined ? "Please rename this." : over.body,
		html_url: "https://github.com/acme/web/pull/7#r1",
		author_association: over.association ?? "MEMBER",
	}
	const opened = { number: 7, user: { login: "octocat", type: "User" } }
	const repository = { full_name: "Acme/Web" }
	switch (over.event) {
		case "pull_request_review": {
			return JSON.stringify({
				action: over.action,
				review: { ...comment, state: over.state ?? "changes_requested" },
				pull_request: opened,
				repository,
			})
		}
		case "pull_request_review_comment": {
			return JSON.stringify({
				action: over.action,
				comment: { ...comment, path: "src/app.ts", line: 12, side: over.side ?? "RIGHT" },
				pull_request: opened,
				repository,
			})
		}
		case "issue_comment": {
			return JSON.stringify({
				action: over.action,
				comment,
				issue: { ...opened, ...(over.issue === true ? {} : { pull_request: { url: "x" } }) },
				repository,
			})
		}
	}
}

const CODE = "code_1"
/** A session's pull request is open: what is written on it is kept. */
const withSession = Effect.gen(function* () {
	const made = setUp()
	const { pullRequest } = made
	const board = made.board
	board.code.host({ id: CODE, title: "Go", prompt: "Build it", issue: "i1" }, person(ADA, 4), "c1")
	yield* pullRequest(delivery().replace('"feature"', `"kira/${CODE}"`))
	let count = 0
	return {
		...made,
		comments: () => board.pullComments.of(CODE).comments,
		/** Delivered, under an id of its own unless one is given. */
		says: (over: Wrote, id?: string) => {
			count += 1
			return pullRequest(wrote(over), id ?? `w${count}`, over.event)
		},
	}
})

const setUp = (secret: string | null = SECRET) => {
	const board = makeBoard(memory())
	board.people.join(ADA, "Ada", person(ADA, 1))
	board.projects.create({ id: "p1", title: "Web" }, person(ADA, 2), "p1")
	board.projects.edit("p1", "repo", null, "https://github.com/acme/web", person(ADA, 2), "p1r")
	board.issues.file({ id: "i1", title: "One", project: "p1", status: "todo" }, person(ADA, 3), "i1")
	const hook = makeGitHubHook(
		board,
		secret === null ? Option.none() : Option.some(Redacted.make(secret)),
	)
	const send = (
		body: string | ReadableStream<Uint8Array>,
		headers: Record<string, string>,
		method = "POST",
	) =>
		hook.pipe(
			Effect.provideService(
				HttpServerRequest.HttpServerRequest,
				HttpServerRequest.fromWeb(
					new Request(`https://kira.internal${GITHUB_HOOK_PATH}`, {
						method,
						headers,
						...(method === "POST" ? { body, duplex: "half" } : {}),
					}),
				),
			),
		)
	const pullRequest = (body: string, id = "d1", event = "pull_request") =>
		send(body, {
			"x-github-event": event,
			"x-github-delivery": id,
			"x-hub-signature-256": signed(body),
		})
	return { board, send, pullRequest, status: () => board.issues.get("i1")?.status }
}

describe("the code host's webhook", () => {
	it.effect("is not there until the workspace is given a secret", () =>
		Effect.gen(function* () {
			const { pullRequest, status } = setUp(null)
			assert.strictEqual((yield* pullRequest(delivery())).status, 404)
			assert.strictEqual(status(), "todo")
			// a blank secret is none
			const blank = setUp("")
			assert.strictEqual((yield* blank.pullRequest(delivery())).status, 404)
		}),
	)

	it.effect("moves a fixed issue for a signed pull request on the project's repository", () =>
		Effect.gen(function* () {
			const { board, pullRequest, status } = setUp()
			// moving is a rule a person sets: none moves an issue until they do
			board.rules.set("pr_opened", null, { _tag: "Move", to: "in_progress" }, person(ADA, 5), "r1")
			board.rules.set("pr_merged", null, { _tag: "Move", to: "done" }, person(ADA, 5), "r2")
			const answer = yield* pullRequest(delivery())
			assert.strictEqual(answer.status, 202)
			assert.strictEqual(status(), "in_progress")
			const merged = yield* pullRequest(delivery({ state: "closed", merged: true }), "d2")
			assert.strictEqual(merged.status, 202)
			assert.strictEqual(status(), "done")
			assert.strictEqual(board.pullRequests.fixing("i1")[0]?.state, "merged")
		}),
	)

	it.effect("takes no older word of a pull request that comes after it merged", () =>
		Effect.gen(function* () {
			const { board, pullRequest } = setUp()
			board.rules.set("pr_merged", null, { _tag: "Move", to: "done" }, person(ADA, 4), "r1")
			const merged = delivery({ state: "closed", merged: true, updated: "2026-12-24T10:00:02Z" })
			yield* pullRequest(merged, "d1")
			assert.strictEqual(board.issues.get("i1")?.status, "done")
			// the edit just before the merge, signed and never seen, is delivered after it
			const late = yield* pullRequest(delivery({ updated: "2026-12-24T10:00:01Z" }), "d2")
			assert.strictEqual(late.status, 202)
			assert.strictEqual(board.pullRequests.fixing("i1")[0]?.state, "merged")
			assert.strictEqual(board.issues.get("i1")?.status, "done")
		}),
	)

	it.effect("keeps a pull request's branch and whether its head is in another repository", () =>
		Effect.gen(function* () {
			const { board, pullRequest } = setUp()
			let starts = 0
			const startedFrom = (number: number) =>
				board.code.host(
					{
						id: `h${(starts += 1)}`,
						title: "From it",
						prompt: "Go",
						project: "p1",
						base: { kind: "pull", number },
					},
					person(ADA, 5),
					`k${starts}`,
				).base
			yield* pullRequest(delivery())
			assert.deepStrictEqual(
				board.pullRequests.toStartFrom("p1").map(({ number, author }) => [number, author]),
				[[7, "bea"]],
			)
			assert.deepStrictEqual(startedFrom(7), {
				kind: "pull",
				number: 7,
				branch: "feature",
				fork: false,
			})
			// the same number from a head elsewhere, said by the host: a fork
			yield* pullRequest(delivery({ headRepo: "mallory/web" }), "d2")
			assert.deepStrictEqual(startedFrom(7), {
				kind: "pull",
				number: 7,
				branch: "feature",
				fork: true,
			})
		}),
	)

	it.effect("takes a pull request whose head repository was deleted for a fork", () =>
		Effect.gen(function* () {
			const { board, pullRequest } = setUp()
			yield* pullRequest(delivery({ headRepo: null }))
			const base = board.code.host(
				{
					id: "h1",
					title: "From it",
					prompt: "Go",
					project: "p1",
					base: { kind: "pull", number: 7 },
				},
				person(ADA, 5),
				"k1",
			).base
			assert.deepStrictEqual(base, {
				kind: "pull",
				number: 7,
				branch: "feature",
				fork: true,
			})
		}),
	)

	it.effect(
		"reads nothing of an unsigned call, one signed wrong, or one changed after it was signed",
		() =>
			Effect.gen(function* () {
				const { send, status } = setUp()
				const body = delivery()
				const event = { "x-github-event": "pull_request", "x-github-delivery": "d1" }
				assert.strictEqual((yield* send(body, event)).status, 401)
				assert.strictEqual(
					(yield* send(body, { ...event, "x-hub-signature-256": signed(body, "another secret") }))
						.status,
					401,
				)
				assert.strictEqual(
					(yield* send(`${body} `, { ...event, "x-hub-signature-256": signed(body) })).status,
					401,
				)
				assert.strictEqual(
					(yield* send(body, { ...event, "x-hub-signature-256": "sha256=zz" })).status,
					401,
				)
				assert.strictEqual(
					(yield* send(body, { ...event, "x-hub-signature-256": signed(body).slice(7) })).status,
					401,
				)
				// not JSON and unsigned: refused for its signature, so it was never parsed
				assert.strictEqual((yield* send("{not json", event)).status, 401)
				assert.strictEqual(status(), "todo")
			}),
	)

	it.effect("reads only pull requests, and answers GitHub's ping", () =>
		Effect.gen(function* () {
			const { pullRequest, status } = setUp()
			assert.strictEqual((yield* pullRequest(delivery(), "d1", "push")).status, 202)
			assert.strictEqual(status(), "todo")
			assert.strictEqual((yield* pullRequest("{}", "d2", "ping")).status, 200)
			// signed but not a pull request
			assert.strictEqual((yield* pullRequest("{}", "d3")).status, 400)
		}),
	)

	it.effect("knows which events its webhook sends: by its ping, and by what comes after", () =>
		Effect.gen(function* () {
			const { board, pullRequest } = setUp()
			const heard = () => board.hookEvents.of("https://github.com/Acme/Web")
			const ping = (events: ReadonlyArray<string>) =>
				JSON.stringify({ hook: { events }, repository: { full_name: "acme/web" } })
			assert.strictEqual(heard()._tag, "NotHeard")
			yield* pullRequest(delivery(), "d1")
			assert.notInclude(JSON.stringify(heard()), '"pull_request"')
			const made = ping(["push", "pull_request", "check_run", "issue_comment"])
			assert.strictEqual((yield* pullRequest(made, "p1", "ping")).status, 200)
			const reviews = ["pull_request_review", "pull_request_review_comment"]
			assert.deepStrictEqual<unknown>(heard(), { _tag: "Missing", events: reviews })
			// ticked since: nobody says so, but one comes
			const of = JSON.stringify({ repository: { full_name: "acme/web" } })
			yield* pullRequest(of, "d2", "pull_request_review")
			yield* pullRequest(of, "d3", "pull_request_review_comment")
			assert.deepStrictEqual(heard(), { _tag: "All" })
			// the first ping sent again tells of it as it was
			yield* pullRequest(made, "p1", "ping")
			assert.deepStrictEqual(heard(), { _tag: "All" })
			yield* pullRequest(ping(["push"]), "p2", "ping")
			assert.strictEqual(heard()._tag, "Missing")
			yield* pullRequest(ping(["*"]), "p3", "ping")
			assert.deepStrictEqual(heard(), { _tag: "All" })
		}),
	)

	it.effect("moves nothing for a different repository", () =>
		Effect.gen(function* () {
			const { board, pullRequest, status } = setUp()
			assert.strictEqual((yield* pullRequest(delivery({ repo: "evil/web" }))).status, 202)
			assert.strictEqual(status(), "todo")
			assert.deepStrictEqual(board.pullRequests.fixing("i1"), [])
		}),
	)

	it.effect("moves nothing twice for a replay, under its own delivery id or a new one", () =>
		Effect.gen(function* () {
			const { board, pullRequest } = setUp()
			yield* pullRequest(delivery())
			const lines = board.history("issue", "i1").length
			const again = yield* pullRequest(delivery())
			assert.strictEqual(again.status, 202)
			// the same news under a new id: its moves are keyed by what they are
			yield* pullRequest(delivery(), "d9")
			assert.strictEqual(board.history("issue", "i1").length, lines)
		}),
	)

	it.effect("refuses a body past the most, whether it says its length or not", () =>
		Effect.gen(function* () {
			const { send, status } = setUp()
			const heavy = `${delivery()}${" ".repeat(HOOK_BODY_MOST)}`
			const headers = {
				"x-github-event": "pull_request",
				"x-github-delivery": "d1",
				"x-hub-signature-256": signed(heavy),
			}
			assert.strictEqual((yield* send(heavy, headers)).status, 413)
			// in chunks, with no length said
			const bytes = new TextEncoder().encode(heavy)
			const chunked = new ReadableStream<Uint8Array>({
				start(controller) {
					for (let at = 0; at < bytes.length; at += 64_000) {
						controller.enqueue(bytes.slice(at, at + 64_000))
					}
					controller.close()
				},
			})
			assert.strictEqual((yield* send(chunked, headers)).status, 413)
			assert.strictEqual(status(), "todo")
		}),
	)

	// The door turns a heavy delivery away by the length it says. The workspace does not take
	// that length's word: it weighs the bytes as they come.
	it.effect("refuses a body past the most that says it is small", () =>
		Effect.gen(function* () {
			const { send, status } = setUp()
			const heavy = `${delivery()}${" ".repeat(HOOK_BODY_MOST)}`
			const answer = yield* send(heavy, {
				"x-github-event": "pull_request",
				"x-github-delivery": "d1",
				"x-hub-signature-256": signed(heavy),
				"content-length": "10",
			})
			assert.strictEqual(answer.status, 413)
			assert.strictEqual(status(), "todo")
		}),
	)

	// The door hands on anything that carries a signature header. With no secret set there is
	// nothing to check one against, so nothing is taken: never an unsigned delivery accepted.
	it.effect("with no secret takes nothing: unsigned, or signed with anything", () =>
		Effect.gen(function* () {
			for (const secret of [null, "", "   "]) {
				const { send, status } = setUp(secret)
				const body = delivery()
				const event = { "x-github-event": "pull_request", "x-github-delivery": "d1" }
				assert.strictEqual((yield* send(body, event)).status, 404)
				assert.strictEqual(
					(yield* send(body, { ...event, "x-hub-signature-256": "sha256=00" })).status,
					404,
				)
				assert.strictEqual(
					(yield* send(body, { ...event, "x-hub-signature-256": signed(body) })).status,
					404,
				)
				assert.strictEqual(status(), "todo")
			}
		}),
	)

	it.effect("takes only POST", () =>
		Effect.gen(function* () {
			const { send } = setUp()
			assert.strictEqual((yield* send("", {}, "GET")).status, 405)
		}),
	)

	it.effect(
		"keeps a signed check run on the pull request at its head, and reads nothing of an unsigned one",
		() =>
			Effect.gen(function* () {
				const { board, send, pullRequest } = setUp()
				yield* pullRequest(delivery())
				const unsigned = yield* send(checkRun("failure"), {
					"x-github-event": "check_run",
					"x-github-delivery": "c0",
				})
				assert.strictEqual(unsigned.status, 401)
				assert.isNull(board.pullRequests.fixing("i1")[0]?.checks)
				assert.strictEqual((yield* pullRequest(checkRun("failure"), "c1", "check_run")).status, 202)
				assert.strictEqual(board.pullRequests.fixing("i1")[0]?.checks?.state, "failing")
				// signed, but not a check run
				assert.strictEqual((yield* pullRequest("{}", "c2", "check_run")).status, 400)
			}),
	)

	// "When a pull request's check fails, post in #eng": the delivery is what starts it, once, and from
	// outside: anyone the code host lets write there can cause it
	it.effect(
		"starts an automation once for a pull request's check that fails, however often it is delivered",
		() =>
			Effect.gen(function* () {
				const { board, pullRequest } = setUp()
				const bot = `agent_${"c".repeat(32)}`
				board.bots.connect(bot, "Claude", person(ADA, 4))
				const event = EVENT_CATALOG.find((each) => each.id === "pull_request.check_failed")
				assert.isDefined(event)
				board.automations.create({ id: "a1", title: "Tell #eng" }, person(ADA, 5), "a1")
				const saved = board.automations.saveDraft(
					"a1",
					0,
					{
						trigger: {
							kind: "event",
							on: event?.on ?? "",
							when: event?.when ?? "",
							conditions: [...(event?.implied ?? [])],
						},
						start: "post",
						steps: { post: { kind: "agent", prompt: "Say so in #eng.", next: null } },
						bot,
						budget: 25,
					},
					person(ADA, 6),
					"d1",
				)
				assert.deepStrictEqual(saved.problems, [])
				board.automations.turnOn("a1", 1, saved.digest, {}, person(ADA, 7), "on")
				board.automations.sent("a1", "aut_1", board.automations.work().send[0]?.digest ?? "")
				yield* pullRequest(delivery())
				// passing starts nothing
				yield* pullRequest(checkRun("success"), "ok", "check_run")
				assert.strictEqual(board.automations.runs("a1").length, 0)
				// failing starts one run, marked outside; the same delivery sent again, and the same failure again, none
				yield* pullRequest(checkRun("failure"), "bad", "check_run")
				yield* pullRequest(checkRun("failure"), "bad", "check_run")
				yield* pullRequest(checkRun("failure"), "bad-again", "check_run")
				assert.strictEqual(board.automations.runs("a1").length, 1)
				assert.strictEqual(board.automations.runs("a1")[0]?.outside, true)
				// it is due at once: what follows a delivery sets the alarm for it (WorkspaceWiring.test.ts)
				assert.strictEqual(board.automations.work().start.length, 1)
			}),
	)

	it.effect("keeps a review, a comment on a line and a comment, each as what it is", () =>
		Effect.gen(function* () {
			const { says, comments } = yield* withSession
			for (const event of [
				"pull_request_review",
				"pull_request_review_comment",
				"issue_comment",
			] as const) {
				const action = event === "pull_request_review" ? "submitted" : "created"
				assert.strictEqual((yield* says({ event, action })).status, 202)
			}
			assert.deepStrictEqual(
				comments()
					.map((each) => [each.id, each.verdict, each.path, each.line])
					.toSorted((one, two) => String(one[0]).localeCompare(String(two[0]))),
				[
					["acme/web#7/comment:1", null, null, null],
					["acme/web#7/line:1", null, "src/app.ts", 12],
					["acme/web#7/review:1", "changes_requested", null, null],
				],
			)
		}),
	)

	it.effect("keeps one once, replayed or delivered anew, and follows its edit and deletion", () =>
		Effect.gen(function* () {
			const { says, comments } = yield* withSession
			const event = "issue_comment" as const
			yield* says({ event, action: "created" }, "same")
			const replay = yield* says({ event, action: "created" }, "same")
			assert.strictEqual(replay.status, 202)
			yield* says({ event, action: "created" })
			assert.strictEqual(comments().length, 1)
			yield* says({ event, action: "edited", body: "Never mind the name." })
			assert.strictEqual(comments()[0]?.body, "Never mind the name.")
			yield* says({ event, action: "deleted" })
			assert.deepStrictEqual(comments(), [])
		}),
	)

	it.effect("says who wrote it: its author, a member, a bot, or anyone else", () =>
		Effect.gen(function* () {
			const { says, comments } = yield* withSession
			const event = "issue_comment" as const
			const action = "created"
			yield* says({ event, action, id: 1, login: "OctoCat", association: "OWNER" })
			yield* says({ event, action, id: 2, association: "COLLABORATOR" })
			yield* says({ event, action, id: 3, login: "lint[bot]", type: "Bot", association: "NONE" })
			yield* says({ event, action, id: 4, association: "CONTRIBUTOR" })
			assert.deepStrictEqual(
				Object.fromEntries(comments().map((each) => [each.id.split(":")[1], each.writer])),
				{ 1: "author", 2: "member", 3: "bot", 4: "other" },
			)
		}),
	)

	it.effect("reads nothing of one unsigned, on a plain issue, or that it can't read", () =>
		Effect.gen(function* () {
			const { send, pullRequest, says, comments } = yield* withSession
			const event = "issue_comment" as const
			const unsigned = yield* send(wrote({ event, action: "created" }), {
				"x-github-event": event,
				"x-github-delivery": "u1",
				"x-hub-signature-256": signed(wrote({ event, action: "created" }), "another secret"),
			})
			assert.strictEqual(unsigned.status, 401)
			assert.strictEqual((yield* says({ event, action: "created", issue: true })).status, 202)
			assert.strictEqual((yield* pullRequest("{}", "u2", "pull_request_review")).status, 400)
			assert.deepStrictEqual(comments(), [])
		}),
	)

	it.effect("tells no agent, starts nothing and says nothing in the session's activity", () =>
		Effect.gen(function* () {
			const { board, says, comments } = yield* withSession
			const before = board.activity("code_session", CODE)
			yield* says({ event: "pull_request_review", action: "submitted" })
			yield* says({ event: "pull_request_review_comment", action: "created", side: "LEFT" })
			assert.deepStrictEqual(
				comments().map((each) => [each.state._tag, each.outside]),
				[
					["Waiting", true],
					["Waiting", true],
				],
			)
			// a line of the file as it was is no line of the changed one
			assert.deepStrictEqual(
				comments()
					.filter(({ path }) => path !== null)
					.map(({ line }) => line),
				[null],
			)
			assert.isUndefined(board.codeWaiting.next(CODE))
			assert.deepStrictEqual(board.activity("code_session", CODE), before)
			assert.isFalse(board.pullComments.reached(CODE))
		}),
	)
})
