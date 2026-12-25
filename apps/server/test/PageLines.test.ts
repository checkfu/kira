import { ACTOR_HEADER, AGENT_HEADER } from "@kira/board/Handlers"
import { assert, describe, it } from "@effect/vitest"
import { Effect } from "effect"
import { Headers, HttpServerRequest, HttpServerResponse } from "effect/http"
import { holderHeaders, holderIn } from "../src/LineHolder.ts"
import type { Holder } from "../src/LineHolder.ts"
import { LINE_HEADER, openHeaders, SESSION_HEADER, SHELL_HEADER } from "../src/Machine.ts"
import type { Leave, LineReached } from "../src/OnItsLine.ts"
import { makePageLines, pageLineOf } from "../src/PageLines.ts"

// The lines a page may have to a session's machine, by their paths. Who may have one is the board's to
// say (shellReach, in MachineRoutes.test.ts).

const SHELL = `shell_${"0".repeat(16)}`

describe("a page's line to a session's machine", () => {
	it("is to a shell, or to the browser of the session its path names", () => {
		const shell = pageLineOf(`/api/code/sessions/code_one/shells/${SHELL}/line`)
		assert.strictEqual(shell?.session, "code_one")
		assert.strictEqual(shell?.headers[SESSION_HEADER], "code_one")
		assert.strictEqual(shell?.headers[SHELL_HEADER], SHELL)
		const browser = pageLineOf("/api/code/sessions/code_one/browser/line")
		assert.strictEqual(browser?.session, "code_one")
		assert.deepStrictEqual(browser?.headers, openHeaders({ _tag: "Browser", session: "code_one" }))
		assert.notStrictEqual(browser?.headers[LINE_HEADER], shell?.headers[LINE_HEADER])
	})

	it("is none for any other path", () => {
		for (const path of [
			"/api/code/sessions/code_one/browser",
			"/api/code/sessions/code_one/browser/line/more",
			"/api/code/sessions/../browser/line",
			"/api/code/sessions/code_one/shells/line",
		]) {
			assert.isUndefined(pageLineOf(path), path)
		}
	})
})

const ADA = "ada@example.com"
const BROWSER = "/api/code/sessions/code_one/browser/line"
const TERMINAL = `/api/code/sessions/code_one/shells/${SHELL}/line`

/** The gate before a machine, whose data line stands as `line` says once it was asked for. */
const gate = (line: LineReached, ...leaves: ReadonlyArray<Leave>) => {
	const did: Array<string> = []
	const holders: Array<Holder | null> = []
	let asks = 0
	const lines = makePageLines(
		(session, caller) =>
			Effect.sync((): Leave => {
				did.push(`may ${caller} ${session}`)
				asks += 1
				return leaves[asks - 1] ?? { ok: true, machine: "m1" }
			}),
		(machine) =>
			Effect.sync(() => {
				did.push(`reach ${machine}`)
				return line
			}),
		(machine, headers) =>
			Effect.sync(() => {
				holders.push(holderIn(Headers.fromInput(headers)))
				did.push(`open ${machine}`)
				return HttpServerResponse.text("open")
			}),
	)
	const ask = (path: string, headers: Record<string, string> = { [ACTOR_HEADER]: ADA }) =>
		Effect.gen(function* () {
			const asked = pageLineOf(path)
			if (asked === undefined) {
				return yield* Effect.die("no line of a page's")
			}
			const request = HttpServerRequest.fromWeb(
				new Request(`https://kira.example${path}`, { headers }),
			)
			return (yield* lines(asked, request)).status
		})
	return { ask, did, holders }
}

const MAY = `may ${ADA} code_one`

describe("who has a page's line opened", () => {
	it.effect("has the machine's data line brought up first, for a browser", () =>
		Effect.gen(function* () {
			const up = gate("up")
			assert.strictEqual(yield* up.ask(BROWSER), 200)
			assert.deepStrictEqual(up.did, [MAY, "reach m1", "open m1"])
			const came = gate("came")
			assert.strictEqual(yield* came.ask(BROWSER), 200)
			assert.deepStrictEqual(came.did, [MAY, "reach m1", MAY, "open m1"])
			const away = gate("away")
			assert.strictEqual(yield* away.ask(BROWSER), 503)
			assert.deepStrictEqual(away.did, [MAY, "reach m1"])
			// connected, and from before data lines: another try does nothing, and updating it does
			const old = gate("old")
			assert.strictEqual(yield* old.ask(BROWSER), 409)
			assert.deepStrictEqual(old.did, [MAY, "reach m1"])
			// a terminal's goes over the machine's first line
			const terminal = gate("away")
			assert.strictEqual(yield* terminal.ask(TERMINAL), 200)
			assert.deepStrictEqual(terminal.did, [MAY, "open m1"])
		}),
	)

	it.effect("is kept with the line, whoever the caller says it is", () =>
		Effect.gen(function* () {
			const { ask, holders } = gate("up")
			const forged = holderHeaders({
				_tag: "Owner",
				session: "code_two",
				person: "ben@example.com",
			})
			for (const path of [BROWSER, TERMINAL]) {
				yield* ask(path, { ...forged, [ACTOR_HEADER]: ADA })
			}
			const ada: Holder = { _tag: "Owner", session: "code_one", person: ADA }
			assert.deepStrictEqual(holders, [ada, ada])
			// what can't be read names nobody: such a line is ended as it is next looked at
			for (const sent of [{}, { "x-kira-holder": "%" }, { "x-kira-holder": "Ada" }]) {
				assert.isNull(holderIn(Headers.fromInput(sent)))
			}
		}),
	)

	it.effect("is refused where they lost their leave while the line was waited for", () =>
		Effect.gen(function* () {
			const { ask, did } = gate(
				"came",
				{ ok: true, machine: "m1" },
				{ ok: false, status: 403, error: "Not yours" },
			)
			assert.strictEqual(yield* ask(BROWSER), 403)
			assert.deepStrictEqual(did, [MAY, "reach m1", MAY])
		}),
	)

	it.effect("is a person signed in, whom the board lets: nothing is dialed for anyone else", () =>
		Effect.gen(function* () {
			for (const path of [BROWSER, TERMINAL]) {
				const { ask, did } = gate("up", { ok: false, status: 403, error: "Not yours" })
				assert.strictEqual(yield* ask(path, {}), 401)
				assert.strictEqual(yield* ask(path, { [ACTOR_HEADER]: ADA, [AGENT_HEADER]: "a bot" }), 403)
				assert.deepStrictEqual(did, [])
				assert.strictEqual(yield* ask(path), 403)
				assert.deepStrictEqual(did, [MAY])
			}
		}),
	)
})
