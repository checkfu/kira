import { makeBoard } from "@kira/board/Board"
import { ACTOR_HEADER } from "@kira/board/Handlers"
import { ENTER_PATH, labelIn } from "@kira/board/PreviewNames"
import { isRefused } from "@kira/board/Refused"
import { person } from "@kira/board/Values"
import { PREVIEW_COOKIE } from "@kira/wire/DataLine"
import type { Open } from "@kira/wire/DataLine"
import { assert, describe, it } from "@effect/vitest"
import { Duration, Effect, Option, Redacted } from "effect"
import { SecureRandom } from "effect/crypto"
import { HttpServerRequest, HttpServerResponse } from "effect/http"
import { TestClock } from "effect/testing"
import { makeMachineRoutes } from "../src/MachineRoutes.ts"
import type { Leave, LineReached } from "../src/OnItsLine.ts"
import { makePreviewKeys } from "../src/PreviewKeys.ts"
import type { Grant } from "../src/PreviewKeys.ts"
import { entering, makePreviews } from "../src/Previews.ts"
import { memory } from "../../../packages/board/test/sqlite.ts"
import { NOT_CONNECTED } from "./offlineMachine.ts"

// Who is shown a session's running app from another device: from kira's page, by an address and a
// cookie of its own, to the machine, with the board asked at each step.

const DOMAIN = "previews.example"
const ADA = "ada@example.com"
const LOOKS: Omit<Grant, "use" | "until"> = {
	session: "s1",
	run: "r1",
	person: ADA,
	port: 39_400,
	picked: false,
}
const BUCKET = {
	put: () => Effect.void,
	get: () => Effect.succeed(null),
	delete: () => Effect.void,
}
const keysOf = (key: string) => {
	const keys = makePreviewKeys(Redacted.make(key))
	if (keys === undefined) {
		throw new Error("no keys")
	}
	return keys
}

const setUp = (
	key = "ab".repeat(32),
	/** who may look, where it is not as `now` says */
	may?: (grant: Grant) => Effect.Effect<Leave>,
) => {
	const keys = keysOf(key)
	const passed: Array<{ readonly machine: string; readonly open: Open; readonly grant: Grant }> = []
	let looks: Leave = { ok: true, machine: "m1" }
	let reach: Effect.Effect<LineReached> = Effect.succeed("up")
	const previews = makePreviews(
		keys,
		may ?? (() => Effect.sync(() => looks)),
		() => Effect.suspend(() => reach),
		(machine, open, _request, grant) =>
			Effect.sync(() => {
				passed.push({ machine, open, grant })
				return HttpServerResponse.text("app")
			}),
	)
	/** Asks as a browser would, at an address and with what it holds. */
	const ask = (url: string, headers: Record<string, string> = {}, method = "GET") =>
		Effect.map(
			previews(
				labelIn(new URL(url).hostname, DOMAIN) ?? "",
				HttpServerRequest.fromWeb(new Request(url, { headers, method })),
			),
			(answer) => HttpServerResponse.toWeb(answer),
		)
	const enter = (of = LOOKS, to = "/") => entering(keys, DOMAIN, of, to)
	/** What a browser holds once it came in. */
	const come = (url: string) =>
		Effect.map(ask(url), (entered) => ({
			at: new URL(url).origin,
			to: entered.headers.get("location"),
			cookie: (entered.headers.get("set-cookie") ?? "").split(";")[0] ?? "",
		}))
	return {
		ask,
		come,
		enter,
		passed,
		now: (next: Leave) => {
			looks = next
		},
		reaching: (next: typeof reach) => {
			reach = next
		},
	}
}

describe("a running app shown on another device", () => {
	it.effect(
		"is passed on once its person came from kira's page, and is told no path of kira's",
		() =>
			Effect.gen(function* () {
				const { ask, come, enter, passed } = setUp()
				const { at, cookie, to } = yield* come(yield* enter(LOOKS, "/login?next=1"))
				assert.strictEqual(to, `${at}/login?next=1`)
				assert.isTrue(cookie.startsWith(`${PREVIEW_COOKIE}=`))
				const shown = yield* ask(`${at}/api/me?x=1`, { cookie })
				assert.strictEqual(yield* Effect.promise(() => shown.text()), "app")
				assert.strictEqual(passed[0]?.machine, "m1")
				assert.deepInclude(passed[0]?.open, {
					_tag: "Request",
					session: "s1",
					port: 39_400,
					path: "/api/me?x=1",
					method: "GET",
				})
				// sent only ever to a path of its own
				for (const to of [
					"https://evil.example/",
					"//evil.example/",
					String.raw`/\evil.example/`,
					"http://[",
				]) {
					assert.strictEqual((yield* come(yield* enter(LOOKS, to))).to, `${at}/`, to)
				}
				// a path that reads as another address by itself stays at this one
				for (const to of ["/.//evil.example", ".//evil.example", "//evil.example"]) {
					const sent = (yield* come(yield* enter(LOOKS, to))).to ?? ""
					assert.strictEqual(new URL(sent, at).origin, at, to)
				}
			}),
	)

	it.effect(
		"is closed without a cookie, with another address's, and with one signed elsewhere",
		() =>
			Effect.gen(function* () {
				const { ask, come, enter, passed } = setUp()
				const mine = yield* come(yield* enter())
				const other = yield* come(yield* enter({ ...LOOKS, port: 39_401 }))
				const elsewhere = setUp("cd".repeat(32))
				const forged = yield* elsewhere.come(yield* elsewhere.enter())
				assert.notStrictEqual(mine.at, other.at)
				for (const cookie of ["", other.cookie, forged.cookie, `${mine.cookie}x`]) {
					assert.strictEqual((yield* ask(`${mine.at}/`, { cookie })).status, 403, cookie)
				}
				// a key in an address is not what a browser holds, nor the other way round
				const key = new URL(yield* enter()).searchParams.get("key") ?? ""
				const held = mine.cookie.slice(PREVIEW_COOKIE.length + 1)
				assert.strictEqual(
					(yield* ask(`${mine.at}/`, { cookie: `${PREVIEW_COOKIE}=${key}` })).status,
					403,
				)
				assert.strictEqual((yield* ask(`${mine.at}${ENTER_PATH}?key=${held}`)).status, 403)
				assert.lengthOf(passed, 0)
			}),
	)

	it.effect("is shown from where its owner picks, at the address it has anyway", () =>
		Effect.gen(function* () {
			const { ask, come, enter, passed } = setUp()
			const plain = yield* come(yield* enter())
			const picking = yield* come(yield* enter({ ...LOOKS, pick: 50_001 }))
			assert.strictEqual(picking.at, plain.at)
			yield* ask(`${plain.at}/a`, { cookie: picking.cookie })
			yield* ask(`${plain.at}/a`, { cookie: plain.cookie })
			assert.deepInclude(passed[0]?.open, { port: 50_001, picked: true, path: "/a" })
			assert.deepInclude(passed[1]?.open, { port: 39_400, picked: false, path: "/a" })
		}),
	)

	it.effect("lets a key in an address go after a minute, and a browser after half a day", () =>
		Effect.gen(function* () {
			const { ask, come, enter } = setUp()
			const early = yield* enter()
			const { at, cookie } = yield* come(yield* enter())
			yield* TestClock.adjust(Duration.seconds(61))
			assert.strictEqual((yield* ask(early)).status, 403)
			assert.strictEqual((yield* ask(`${at}/`, { cookie })).status, 200)
			yield* TestClock.adjust(Duration.hours(12))
			assert.strictEqual((yield* ask(`${at}/`, { cookie })).status, 403)
		}),
	)

	it.effect("asks the board at every request, and opens a line only for its own page", () =>
		Effect.gen(function* () {
			const { ask, come, enter, now, passed } = setUp()
			const { at, cookie } = yield* come(yield* enter())
			const socket = { cookie, upgrade: "websocket", "sec-websocket-protocol": "a, b" }
			assert.strictEqual(
				(yield* ask(`${at}/live`, { ...socket, origin: "https://evil.example" })).status,
				403,
			)
			assert.lengthOf(passed, 0)
			yield* ask(`${at}/live`, { ...socket, origin: at })
			assert.deepInclude(passed[0]?.open, { _tag: "Socket", protocols: ["a", "b"] })
			// the line is kept with what let it through, for the board to be asked again while it is open
			assert.deepInclude(passed[0]?.grant, LOOKS)
			// nor is anything sent to it from another page, which the app would take for its own
			for (const from of [
				{ origin: "https://evil.example", "sec-fetch-site": "cross-site" },
				{ origin: "null", "sec-fetch-site": "cross-site" },
				{ origin: `https://1-${"0".repeat(20)}.${DOMAIN}`, "sec-fetch-site": "same-site" },
			]) {
				assert.strictEqual((yield* ask(`${at}/pay`, { cookie, ...from }, "POST")).status, 403)
			}
			assert.lengthOf(passed, 1)
			yield* ask(`${at}/pay`, { cookie, origin: at, "sec-fetch-site": "same-origin" }, "POST")
			assert.deepInclude(passed[1]?.open, { _tag: "Request", method: "POST", path: "/pay" })
			// a form of an app that sends no referrer
			yield* ask(`${at}/pay`, { cookie, origin: "null", "sec-fetch-site": "same-origin" }, "POST")
			assert.lengthOf(passed, 3)
			now({ ok: false, status: 403, error: "The app is not running now." })
			const refused = yield* ask(`${at}/`, { cookie })
			assert.strictEqual(refused.status, 403)
			assert.strictEqual(yield* Effect.promise(() => refused.text()), "The app is not running now.")
			assert.lengthOf(passed, 3)
		}),
	)
})

describe("a machine whose line has to be waited for", () => {
	it.effect("is sent nothing for someone who may look no more once it is up", () =>
		Effect.gen(function* () {
			const { ask, come, enter, now, passed, reaching } = setUp()
			const { at, cookie } = yield* come(yield* enter())
			reaching(Effect.succeed("came"))
			assert.strictEqual((yield* ask(`${at}/`, { cookie })).status, 200)
			assert.lengthOf(passed, 1)
			reaching(
				Effect.sync(() => {
					now({ ok: false, status: 403, error: "It is shared no more." })
					return "came" as const
				}),
			)
			for (const headers of [{ cookie }, { cookie, upgrade: "websocket", origin: at }]) {
				now({ ok: true, machine: "m1" })
				const refused = yield* ask(`${at}/`, headers)
				assert.strictEqual(refused.status, 403)
				assert.strictEqual(yield* Effect.promise(() => refused.text()), "It is shared no more.")
			}
			now({ ok: true, machine: "m1" })
			reaching(Effect.succeed("away"))
			assert.strictEqual((yield* ask(`${at}/`, { cookie })).status, 503)
			reaching(Effect.succeed("old"))
			const old = yield* ask(`${at}/`, { cookie })
			assert.strictEqual(old.status, 409)
			assert.include(yield* Effect.promise(() => old.text()), "Update it there.")
			assert.lengthOf(passed, 1)
		}),
	)
})

describe("who may look at the app a run started", () => {
	const BEN = "ben@example.com"
	const MINI = `machine_${"a".repeat(32)}`
	const board = () => {
		const made = makeBoard(memory())
		made.people.join(ADA, "Ada", person(ADA, 1))
		made.people.invite(BEN, person(ADA, 1))
		made.people.join(BEN, "Ben", person(BEN, 1))
		made.machines.connect({ id: MINI, name: "Mini" }, person(ADA, 2))
		made.machines.saidAcp(MINI, true)
		made.projects.create({ id: "p1", title: "Kiosk" }, person(ADA, 2), "k1")
		made.projects.edit("p1", "run_script", null, "bun dev", person(ADA, 2), "k2")
		made.code.start({ id: "s1", title: "Go", machine: MINI, harness: "acp" }, person(ADA, 3), "k3")
		made.code.edit("s1", "project", null, "p1", person(ADA, 3), "k4")
		made.code.placed("s1", "agent", person(ADA, 4), "k5")
		made.code.told("s1", "idle", person(ADA, 5), 5)
		made.codeScriptRuns.start("s1", "r1", person(ADA, 5), 5, true)
		const may = (who: string, port: number, picked = false, run = "r1") => {
			try {
				return made.codeScriptRuns.viewable("s1", run, { port, picked }, person(who, 9))
			} catch (error) {
				return isRefused(error) ? error.tag : "threw"
			}
		}
		return { made, may }
	}

	it("is its owner alone, on the ports kept for it, or another they opened", () => {
		const { made, may } = board()
		assert.strictEqual(may(ADA, 39_400), "NotAllowedHere")
		made.codeScriptRuns.told("s1", "r1", { _tag: "Going", port: 39_400 })
		assert.strictEqual(may(ADA, 39_409), MINI)
		assert.strictEqual(may(ADA, 39_410), "NotAllowedHere")
		assert.strictEqual(may(ADA, 5432, true), MINI)
		assert.strictEqual(may(BEN, 39_400), "NotYours")
		assert.strictEqual(may(ADA, 39_400, false, "r0"), "NotFound")
	})

	it("is never a viewer: not of a shared app, and not one who was a member until now", () => {
		const { made, may } = board()
		made.codeScriptRuns.told("s1", "r1", { _tag: "Going", port: 39_400 })
		made.codeScriptRuns.share("s1", "r1", true, person(ADA, 6))
		const shown = (who = BEN) => made.codeScriptRuns.shown("s1", person(who, 9), true)
		assert.strictEqual(may(BEN, 39_400), MINI)
		assert.isTrue(shown().run?.shared)
		assert.isTrue(shown().away)
		made.people.setRole(BEN, "viewer", person(ADA, 7))
		assert.strictEqual(may(BEN, 39_400), "NotYours")
		assert.isFalse(shown().run?.shared)
		assert.isFalse(shown().away)
		assert.isTrue(shown(ADA).away)
	})

	it.effect("ends for a member made a viewer at the next request of the app they have open", () =>
		Effect.gen(function* () {
			const { made } = board()
			made.codeScriptRuns.told("s1", "r1", { _tag: "Going", port: 39_400 })
			made.codeScriptRuns.share("s1", "r1", true, person(ADA, 6))
			const gate = makeMachineRoutes<never, never, never>(made, BUCKET)
			const { ask, come, enter, passed } = setUp(undefined, (grant) =>
				Effect.sync(() => gate.looks(grant, 9)),
			)
			const { at, cookie } = yield* come(yield* enter({ ...LOOKS, person: BEN }))
			assert.strictEqual((yield* ask(`${at}/`, { cookie })).status, 200)
			made.people.setRole(BEN, "viewer", person(ADA, 7))
			assert.strictEqual((yield* ask(`${at}/`, { cookie })).status, 403)
			const socket = { cookie, upgrade: "websocket", origin: at }
			assert.strictEqual((yield* ask(`${at}/live`, socket)).status, 403)
			assert.lengthOf(passed, 1)
		}),
	)

	it("is every member once it is shared, on the ports kept for it, until it no longer is", () => {
		const { made, may } = board()
		made.codeScriptRuns.told("s1", "r1", { _tag: "Going", port: 39_400 })
		made.codeScriptRuns.share("s1", "r1", true, person(ADA, 6))
		assert.strictEqual(may(BEN, 39_400), MINI)
		assert.strictEqual(may(BEN, 5432, true), "NotAllowedHere")
		made.codeScriptRuns.share("s1", "r1", false, person(ADA, 7))
		assert.strictEqual(may(BEN, 39_400), "NotYours")
		made.codeScriptRuns.share("s1", "r1", true, person(ADA, 8))
		made.codeScriptRuns.stop("s1", "r1", person(ADA, 9), 9)
		assert.strictEqual(may(BEN, 39_400), "NotAllowedHere")
	})

	it.effect("lets only whoever runs it point at something in it, though they share it", () =>
		Effect.gen(function* () {
			const { made } = board()
			made.codeScriptRuns.told("s1", "r1", { _tag: "Going", port: 39_400 })
			made.codeScriptRuns.share("s1", "r1", true, person(ADA, 6))
			const gate = makeMachineRoutes<never, never, never>(
				made,
				BUCKET,
				undefined,
				{
					...NOT_CONNECTED,
					// a connector that says kira may pass it on, but for one port
					pick: (_machine, _session, { port }) =>
						Effect.succeed({
							_tag: "Answered",
							outcome: { _tag: "Picking", port: 50_001, token: "t", relayed: port === 39_400 },
						}),
				},
				undefined,
				undefined,
				undefined,
				undefined,
				{ domain: DOMAIN, keys: keysOf("ab".repeat(32)) },
			)
			const asks = (who: string, what: string, port?: number) => {
				const path = `/api/code/sessions/s1/run/r1/${what}`
				const method = port === undefined ? "GET" : "POST"
				const request = new Request(`https://kira.example${path}`, {
					method,
					headers: { [ACTOR_HEADER]: who, origin: "https://kira.example" },
					...(port === undefined ? {} : { body: JSON.stringify({ port, away: true }) }),
				})
				return Option.getOrThrow(gate.act(path.replace(/\?.*$/u, ""), method)).pipe(
					Effect.provideService(
						HttpServerRequest.HttpServerRequest,
						HttpServerRequest.fromWeb(request),
					),
					Effect.map((answer) => HttpServerResponse.toWeb(answer)),
				)
			}
			const opened = yield* asks(ADA, "pick", 39_400)
			const said = yield* Effect.promise(() => opened.text())
			const entered = yield* asks(ADA, "preview?port=39400&pick=50001")
			assert.strictEqual(entered.status, 302)
			const { origin } = new URL(entered.headers.get("location") ?? "")
			assert.include(said, `"origin":"${origin}"`)
			assert.strictEqual((yield* asks(ADA, "pick", 39_401)).status, 409)
			assert.strictEqual((yield* asks(ADA, "preview?port=39400&pick=x")).status, 400)
			assert.strictEqual((yield* asks(BEN, "pick", 39_400)).status, 403)
			assert.strictEqual((yield* asks(BEN, "preview?port=39400&pick=50001")).status, 403)
			assert.strictEqual((yield* asks(BEN, "preview?port=39400")).status, 302)
		}).pipe(Effect.provide(SecureRandom.layerWebCrypto)),
	)

	it("is nobody once its session is archived, though its machine may still run it", () => {
		const { made, may } = board()
		made.codeScriptRuns.told("s1", "r1", { _tag: "Going", port: 39_400 })
		made.codeScriptRuns.share("s1", "r1", true, person(ADA, 6))
		made.code.edit("s1", "archived", false, true, person(ADA, 7), "k6")
		assert.strictEqual(may(ADA, 39_400), "NotFound")
		assert.strictEqual(may(BEN, 39_400), "NotFound")
	})
})
