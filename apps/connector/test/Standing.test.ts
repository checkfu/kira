import { NodeServices } from "@effect/platform-node"
import { assert, describe, it } from "@effect/vitest"
import { ASKED_MOST } from "@kira/wire/MachineApi"
import * as Effect from "effect/Effect"
import type { Status, Terminal } from "../src/Core.ts"
import { standingOf, withoutSecrets } from "../src/Standing.ts"
import { setUp } from "./fakeBridge.ts"

/** A live terminal whose program reports, standing as given. */
const live = (status: Status | null, more: Partial<Terminal> = {}): Terminal => ({
	address: "t1",
	state: "live",
	status,
	status_ms: 50,
	reported: true,
	...more,
})
const none = { since: 50, message: null } as const

describe("how a terminal's agent stands", () => {
	it("says what a blocked one waits for, and what it asks", () => {
		const blocked = (kind: string | null, msg?: string) =>
			standingOf(live({ state: "blocked", kind, ...(msg === undefined ? {} : { msg }) }))
		assert.deepStrictEqual(blocked("permission", "npm test"), {
			state: "waiting",
			detail: { kind: "permission", since: 50, message: "npm test" },
		})
		assert.deepStrictEqual(
			[blocked("question"), blocked("auth"), blocked(null), blocked("a kind from later")].map(
				({ detail }) => detail,
			),
			[
				{ kind: "question", ...none },
				{ kind: "sign_in", ...none },
				{ kind: "answer", ...none },
				{ kind: "answer", ...none },
			],
		)
	})

	it("waits when something under it does, whatever it says of itself", () => {
		const under = { dialog: { state: "blocked", kind: "permission", msg: "Edit a.ts?" } }
		for (const status of [null, { state: "working" }, { state: "done" }]) {
			assert.deepStrictEqual(standingOf(live(status, { records: under })), {
				state: "waiting",
				detail: { kind: "permission", since: null, message: "Edit a.ts?" },
			})
		}
		assert.strictEqual(
			standingOf(live({ state: "working" }, { records: { task: { state: "working" } } })).state,
			"working",
		)
	})

	it("tells one that finished its turn, hit an error or says nothing from one at its prompt", () => {
		assert.deepStrictEqual(
			[
				standingOf(live({ state: "done", msg: "all of it" })),
				standingOf(live({ state: "error" })),
				standingOf(live(null, { reported: false, status_ms: null })),
				standingOf(live({ state: "idle" })),
				// a core that does not say whether it reports
				standingOf({ address: "t1", state: "live" }),
				standingOf(live({ state: "working" })),
			],
			[
				{ state: "idle", detail: { kind: "done", ...none } },
				{ state: "idle", detail: { kind: "error", ...none } },
				{ state: "idle", detail: { kind: "unknown", since: null, message: null } },
				{ state: "idle", detail: null },
				{ state: "idle", detail: null },
				{ state: "working", detail: null },
			],
		)
	})

	it("has ended when its terminal has, whatever it last said", () => {
		const ended = { state: "ended", detail: null } as const
		assert.deepStrictEqual(standingOf(undefined), ended)
		assert.deepStrictEqual(
			standingOf(live({ state: "blocked", kind: "question" }, { state: "finished" })),
			ended,
		)
	})

	it("sends what it asks on one line, cut short, and never half a letter", () => {
		const asked = (msg: string) =>
			standingOf(live({ state: "blocked", kind: "question", msg })).detail?.message
		assert.strictEqual(asked("  Which\n\tone?\u001B "), "Which one?")
		assert.strictEqual(asked(" \n "), null)
		assert.strictEqual(asked("a".repeat(ASKED_MOST))?.length, ASKED_MOST)
		const long = asked(`${"a".repeat(ASKED_MOST - 2)}\u{1F600}${"b".repeat(50)}`)
		assert.strictEqual(long, `${"a".repeat(ASKED_MOST - 2)}\u2026`)
	})

	it("takes out what looks like a secret before it leaves the machine", () => {
		assert.deepStrictEqual(
			[
				"API_KEY=abc123 npm test",
				"deploy --token 'a b c' now",
				"curl -H 'Authorization: Bearer abcdef123456'",
				"git clone https://me:pw@example.com/a.git",
				"echo sk-ant-REDACTED",
				"press any key to go on",
			].map(withoutSecrets),
			[
				"API_KEY=[hidden] npm test",
				"deploy --token [hidden] now",
				"curl -H 'Authorization: Bearer [hidden]'",
				"git clone https://[hidden]@example.com/a.git",
				"echo [hidden]",
				"press any key to go on",
			],
		)
	})
})

describe("what kira is told of how a session stands", () => {
	it.effect("is told again when only what it asks changed, and not when nothing did", () =>
		Effect.gen(function* () {
			const { bridge, says, details } = yield* setUp
			details.length = 0
			says("t1", { state: "blocked", kind: "permission", msg: "npm test" })
			yield* bridge.reconcile
			yield* bridge.reconcile
			says("t1", { state: "blocked", kind: "permission", msg: "npm run build" })
			yield* bridge.reconcile
			says("t1", { state: "working" })
			yield* bridge.reconcile
			yield* bridge.reconcile
			assert.deepStrictEqual(
				details.map((detail) => detail?.message ?? null),
				["npm test", "npm run build", null],
			)
		}).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
	)
})
