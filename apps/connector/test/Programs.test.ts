import { NodeServices } from "@effect/platform-node"
import { assert, describe, it } from "@effect/vitest"
import * as Effect from "effect/Effect"
import * as Fiber from "effect/Fiber"
import * as Schedule from "effect/Schedule"
import { existsSync, mkdtempSync, readFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { Ended, makeRunning } from "../src/Programs.ts"

const sh = (script: string, takes: "30 seconds" | "300 millis" = "30 seconds", cwd?: string) =>
	Effect.flatMap(makeRunning, (run) =>
		run("sh", ["-c", script], {
			env: { SAID: "hello" },
			takes,
			...(cwd === undefined ? {} : { cwd }),
		}),
	).pipe(Effect.provide(NodeServices.layer))

/** Whether the process whose number is in this file still runs. */
const runs = (file: string) => {
	try {
		process.kill(Number(readFileSync(file, "utf8")), 0)
		return true
	} catch {
		return false
	}
}

describe("running another program", () => {
	it.live("reads what it prints and how it ended, with what this program has set", () =>
		Effect.gen(function* () {
			assert.deepStrictEqual(
				yield* sh('printf "$SAID"; printf "no" >&2; test -n "$PATH" && exit 3'),
				Ended.Exited({ code: 3, out: "hello", err: "no" }),
			)
			assert.deepStrictEqual(yield* sh("true", "30 seconds", "/not/here/at/all"), Ended.NotThere())
			const much = yield* sh("yes | head -c 5000000; sleep 60")
			assert.strictEqual(much._tag, "TooMuch")
			assert.strictEqual(much._tag === "TooMuch" && much.out.length, 4 * 1024 * 1024)
			assert.deepStrictEqual(
				yield* sh("printf begun; exec sleep 60", "300 millis"),
				Ended.Stopped({ out: "begun", err: "" }),
			)
		}),
	)

	it.live("stops it once nobody waits for it", () =>
		Effect.gen(function* () {
			const file = join(mkdtempSync(join(tmpdir(), "kira-programs-")), "pid")
			const going = yield* Effect.forkChild(sh(`echo $$ > ${file}; exec sleep 60`))
			yield* Effect.repeat(
				Effect.sync(() => existsSync(file) && runs(file)),
				{ until: (is) => is, schedule: Schedule.spaced("20 millis") },
			)
			yield* Fiber.interrupt(going)
			assert.isFalse(runs(file))
		}),
	)
})
