import { assert, describe, it } from "@effect/vitest"
import * as Effect from "effect/Effect"
import * as Redacted from "effect/Redacted"
import { afterEach, vi } from "vitest"
import { pullFromHost } from "../src/PullFromHost.ts"

// A pull request as the code host says it stands now: its branch, its head, and the checks on that
// head, or an error. Never a guess: what a merge goes by is all of it or none.

const SHA = "b".repeat(40)

afterEach(() => {
	vi.unstubAllGlobals()
})

interface Run {
	readonly status: string
	readonly conclusion: string | null
}
const passed: Run = { status: "completed", conclusion: "success" }

/** A code host with pull request 7; each part as given. `asked` is what was read of it. */
const github = (
	over: {
		readonly pull?: object
		readonly runs?: ReadonlyArray<Run>
		readonly older?: { readonly total_count: number; readonly state: string }
		readonly missing?: "checks" | "status"
		/** what GraphQL answers of its repository, or nothing that can be read */
		readonly rules?: object
	} = {},
) => {
	const asked: Array<string> = []
	const runs = over.runs ?? [passed]
	vi.stubGlobal("fetch", (input: Request | string | URL) => {
		const url = new URL(typeof input === "object" && "url" in input ? input.url : input)
		asked.push(url.pathname)
		if (url.pathname === "/graphql" && over.rules !== undefined) {
			return Promise.resolve(Response.json({ data: { repository: over.rules } }))
		}
		const page = Number(url.searchParams.get("page") ?? "1")
		if (url.pathname === "/repos/acme/web/pulls/7") {
			return Promise.resolve(
				Response.json({
					number: 7,
					state: "open",
					draft: false,
					merged: false,
					base: { ref: "release" },
					head: { sha: SHA },
					...over.pull,
				}),
			)
		}
		if (url.pathname === `/repos/acme/web/commits/${SHA}/check-runs` && over.missing !== "checks") {
			return Promise.resolve(
				Response.json({
					total_count: runs.length,
					check_runs: runs.slice((page - 1) * 100, page * 100),
				}),
			)
		}
		if (url.pathname === `/repos/acme/web/commits/${SHA}/status` && over.missing !== "status") {
			return Promise.resolve(Response.json(over.older ?? { total_count: 0, state: "pending" }))
		}
		return Promise.resolve(new Response("{}", { status: 404 }))
	})
	return asked
}

const read = pullFromHost("acme/web", 7)

describe("a pull request read from the code host before it is merged", () => {
	it.effect("is read as the workspace's app where it is on the repository, every part of it", () =>
		Effect.gen(function* () {
			const as: Array<string | null> = []
			github()
			const answered = globalThis.fetch
			vi.stubGlobal("fetch", (input: Request | string | URL, init?: RequestInit) => {
				as.push(new Request(input, init).headers.get("authorization"))
				return answered(input, init)
			})
			yield* pullFromHost("acme/web", 7, () => Effect.succeed(Redacted.make("ghs_app")))
			assert.deepStrictEqual(as, ["Bearer ghs_app", "Bearer ghs_app", "Bearer ghs_app"])
			as.length = 0
			yield* pullFromHost("acme/web", 7, () => Effect.undefined)
			assert.deepStrictEqual(as, [null, null, null])
		}),
	)

	it.effect("is its branch, its head and how the checks on that head stand", () =>
		Effect.gen(function* () {
			const asked = github()
			assert.deepStrictEqual(yield* read, {
				repo: "acme/web",
				number: 7,
				stands: "open",
				into: "release",
				head: SHA,
				checks: "passing",
				later: "unknown",
			})
			assert.strictEqual(asked.length, 3)
		}),
	)

	it.effect("says how its checks stand from both kinds, every page of them", () =>
		Effect.gen(function* () {
			const failed: Run = { status: "completed", conclusion: "failure" }
			const going: Run = { status: "in_progress", conclusion: null }
			const checks = Effect.map(read, (now) => now.checks)
			github({ runs: [] })
			assert.strictEqual(yield* checks, "none")
			github({ runs: [passed, going] })
			assert.strictEqual(yield* checks, "running")
			github({ runs: [going, failed] })
			assert.strictEqual(yield* checks, "failing")
			// the one that failed is on the second page
			github({ runs: [...Array.from({ length: 120 }, () => passed), failed] })
			assert.strictEqual(yield* checks, "failing")
			github({ older: { total_count: 1, state: "failure" } })
			assert.strictEqual(yield* checks, "failing")
			github({ runs: [], older: { total_count: 1, state: "pending" } })
			assert.strictEqual(yield* checks, "running")
		}),
	)

	it.effect("says whether the host would hold it until its required checks pass", () =>
		Effect.gen(function* () {
			const going: Run = { status: "in_progress", conclusion: null }
			const later = Effect.map(
				pullFromHost("acme/web", 7, () => Effect.succeed(Redacted.make("ghs_app"))),
				(now) => now.later,
			)
			const check = (name: string, status: string, isRequired: boolean) => ({
				name,
				status,
				isRequired,
			})
			const rules = (
				over: {
					readonly allowed?: boolean
					readonly queue?: boolean
					readonly state?: string
					readonly required?: ReadonlyArray<string>
					readonly reported?: ReadonlyArray<ReturnType<typeof check>>
				} = {},
			) => ({
				autoMergeAllowed: over.allowed ?? true,
				pullRequest: {
					mergeStateStatus: over.state ?? "BLOCKED",
					isMergeQueueEnabled: over.queue ?? false,
					baseRef: {
						refUpdateRule:
							over.required === undefined ? null : { requiredStatusCheckContexts: over.required },
					},
					statusCheckRollup: {
						contexts: { nodes: over.reported ?? [check("test", "IN_PROGRESS", true)] },
					},
				},
			})
			const cases = [
				["can", rules()],
				["can", rules({ allowed: false, queue: true })],
				// one that is required and was not reported yet
				["can", rules({ required: ["all"], reported: [check("test", "IN_PROGRESS", false)] })],
				["not_allowed", rules({ allowed: false })],
				["not_waited", rules({ state: "UNSTABLE" })],
				["not_waited", rules({ state: "CLEAN" })],
				// held by something else, such as a review: it would go at the approval, whatever the checks say
				["unknown", rules({ reported: [check("test", "IN_PROGRESS", false)] })],
				[
					"unknown",
					rules({
						required: ["all"],
						reported: [check("all", "SUCCESS", true), check("test", "QUEUED", false)],
					}),
				],
				["unknown", rules({ state: "BEHIND" })],
				["unknown", undefined],
			] as const
			for (const [said, told] of cases) {
				github({ runs: [going], ...(told === undefined ? {} : { rules: told }) })
				assert.strictEqual(yield* later, said, JSON.stringify(told))
			}
			// asked only while a check runs, and with a token to ask with
			const asked = github({ rules: rules() })
			assert.strictEqual(yield* later, "unknown")
			assert.notInclude(asked, "/graphql")
			github({ runs: [going], rules: rules() })
			assert.strictEqual((yield* read).later, "unknown")
			github({ pull: { auto_merge: { merge_method: "squash" } } })
			assert.strictEqual((yield* read).later, "set")
		}),
	)

	it.effect("says when it is a draft, closed or merged", () =>
		Effect.gen(function* () {
			const stands = Effect.map(read, (now) => now.stands)
			github({ pull: { draft: true } })
			assert.strictEqual(yield* stands, "draft")
			github({ pull: { state: "closed" } })
			assert.strictEqual(yield* stands, "closed")
			github({ pull: { state: "closed", merged: true } })
			assert.strictEqual(yield* stands, "merged")
		}),
	)

	it.effect("is an error when any part of it can't be read, never passing checks", () =>
		Effect.gen(function* () {
			const why = Effect.map(Effect.flip(read), (failed) => failed.why)
			github({ missing: "checks" })
			assert.match(yield* why, /its repository may be private/u)
			github({ missing: "status" })
			assert.isString(yield* why)
			github({ pull: { head: { sha: "not a commit" } } })
			assert.isString(yield* why)
			github({ runs: Array.from({ length: 501 }, () => passed) })
			assert.match(yield* why, /more checks than kira reads/u)
		}),
	)
})
