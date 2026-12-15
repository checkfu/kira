import { NodeServices } from "@effect/platform-node"
import { afterAll, describe, expect, it } from "@effect/vitest"
import * as Effect from "effect/Effect"
import * as Stream from "effect/Stream"
import { tmpdir } from "node:os"
import { connectCore } from "../src/Core.ts"
import type { CoreError } from "../src/Core.ts"
import { installed, ownCore } from "./ownCore.ts"

// these run against herdr-core itself, under a session of their own
const stopCore = installed ? ownCore() : () => {}
afterAll(stopCore)

/** A name no other run of these tests has taken. */
let made = 0
const fresh = () => `kira-test-${process.pid}-${++made}`

const utf8 = new TextEncoder()
const text = new TextDecoder()

/** Read a terminal's output until it has shown `wanted`. */
const until = (output: Stream.Stream<Uint8Array, CoreError>, wanted: string) =>
	output.pipe(
		Stream.scan(
			() => "",
			(seen: string, bytes: Uint8Array) => seen + text.decode(bytes),
		),
		Stream.takeUntil((seen) => seen.includes(wanted)),
		Stream.runLast,
		Effect.timeout("15 seconds"),
	)

describe.skipIf(!installed)("herdr-core", () => {
	it.live("starts a program in a terminal, types into it and reads what it wrote", () =>
		Effect.gen(function* () {
			const core = yield* connectCore()
			const name = fresh()
			const started = yield* core.run({ argv: ["sh"], cwd: tmpdir(), name })
			try {
				expect(started.name).toBe(name)
				expect((yield* core.list).map((terminal) => terminal.address)).toContain(started.address)

				const attached = yield* core.attach(started.address, { cols: 80, rows: 24 })
				expect(attached.terminal.address).toBe(started.address)
				// The shell works out 6 * 7, so the answer is in its output and not in what was typed.
				yield* attached.type(utf8.encode("echo kira-$((6*7))\n"))
				yield* until(attached.output, "kira-42")
				// who opens it later is given what went by before
				yield* attached.type(utf8.encode("seq 1 $((100*2))\n"))
				yield* until(attached.output, "200")
				const later = yield* core.attach(
					started.address,
					{ cols: 80, rows: 24 },
					{ observe: true, history: 1000 },
				)
				yield* until(later.output, "kira-42")
			} finally {
				yield* Effect.ignore(
					Effect.andThen(core.kill(started.address), core.remove(started.address)),
				)
			}
		}).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
	)

	it.live("tells of a terminal as it is made", () =>
		Effect.gen(function* () {
			const core = yield* connectCore()
			const watching = yield* core.watch
			const name = fresh()
			const started = yield* core.run({ argv: ["sh"], cwd: tmpdir(), name })
			try {
				const created = yield* watching.changes.pipe(
					Stream.filter((event) => event.type === "created" && event.terminal === started.address),
					Stream.runHead,
					Effect.timeout("15 seconds"),
				)
				expect(created._tag).toBe("Some")
			} finally {
				yield* Effect.ignore(
					Effect.andThen(core.kill(started.address), core.remove(started.address)),
				)
			}
		}).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
	)

	it.live("says so when a terminal is not there", () =>
		Effect.gen(function* () {
			const core = yield* connectCore()
			const refused = yield* Effect.flip(core.attach("t999999", { cols: 80, rows: 24 }))
			expect(refused.kind).toBe("not_found")
		}).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
	)

	it.live("says so when herdr-core is not installed", () =>
		Effect.gen(function* () {
			const refused = yield* Effect.flip(connectCore(["hc-that-is-not-installed"]))
			expect(refused.kind).toBe("lost")
		}).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
	)
})
