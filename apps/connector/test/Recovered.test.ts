import { NodeServices } from "@effect/platform-node"
import { afterAll, describe, expect, it } from "@effect/vitest"
import * as Effect from "effect/Effect"
import * as Schedule from "effect/Schedule"
import { existsSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { connectCore } from "../src/Core.ts"
import type { Core, Terminal } from "../src/Core.ts"
import { makeDelivering, makeTyped } from "../src/Delivering.ts"
import type { Delivered } from "../src/Delivering.ts"
import { isKnown, replacedAs, startedAs } from "../src/Program.ts"
import { installed, ownCore } from "./ownCore.ts"

// What herdr-core itself does with a kept terminal whose program is lost, and that a message meant
// for the agent is never run by the shell brought back in its place. The "agent" is a few lines of
// shell that write down what they are told, in a folder made for the test, under a core of its own.
const stopCore = installed ? ownCore() : () => {}
const folder = realpathSync(mkdtempSync(join(tmpdir(), "kira-stand-in-")))
afterAll(() => {
	stopCore()
	rmSync(folder, { recursive: true, force: true })
})

const heard = join(folder, "heard.txt")
const standIn = join(folder, "stand-in.sh")
// says it is idle, as an agent does, then keeps each line it is told
writeFileSync(
	standIn,
	`printf '\\033]7501;state=idle\\033\\\\'\nwhile IFS= read -r line; do printf '%s\\n' "$line" >> '${heard}'; done\n`,
)

const soon = { schedule: Schedule.spaced("100 millis") }
const read = (core: Core, address: string) =>
	Effect.map(core.list, (all) => all.find((each) => each.address === address))
const until = (core: Core, address: string, is: (terminal: Terminal) => boolean) =>
	read(core, address).pipe(
		Effect.repeat({ ...soon, until: (found) => found !== undefined && is(found) }),
		Effect.timeout("20 seconds"),
		Effect.flatMap(Effect.fromNullishOr),
	)
const heardIt = (words: string) =>
	Effect.sync(() => existsSync(heard) && readFileSync(heard, "utf8").includes(words)).pipe(
		Effect.repeat({ ...soon, until: (is) => is }),
		Effect.timeout("10 seconds"),
	)

describe.skipIf(!installed)("a kept terminal whose program is lost", () => {
	it.live(
		"comes back as a shell, which is told nothing meant for the agent",
		() =>
			Effect.gen(function* () {
				const core = yield* connectCore()
				const { address } = yield* core.run({
					argv: ["/bin/sh", standIn],
					cwd: folder,
					keep: true,
					env: { SHELL: "/bin/sh" },
					labels: { "kira.session": "code_one" },
				})
				const deliver = makeDelivering(
					core,
					() => read(core, address),
					() => Effect.succeed([]),
					makeTyped(),
				)
				const say = (text: string, how: Partial<Delivered>) =>
					deliver("code_one", { text, mode: "steer", ...how })
				const agent = yield* until(core, address, ({ status }) => status?.state === "idle")
				yield* core.label(address, startedAs(agent) ?? {})
				expect(yield* say("hello agent", { mode: "rest", byItself: true })).toBe("sent")
				yield* heardIt("hello agent")

				process.kill(agent.pid ?? Number.NaN, "SIGKILL")
				const shell = yield* until(
					core,
					address,
					({ pid, state }) => state === "live" && typeof pid === "number" && pid !== agent.pid,
				)
				// the same address and the same labels, with another program in it that says nothing
				expect(shell.labels).toMatchObject({ "kira.session": "code_one" })
				expect(shell.status ?? null).toBe(null)
				expect(isKnown(shell)).toBe(false)

				const ran = join(folder, "ran.txt")
				const words = `touch '${ran}'`
				const every: ReadonlyArray<Partial<Delivered>> = [
					{ mode: "rest", byItself: true },
					{ mode: "rest" },
					{ mode: "steer" },
				]
				for (const how of every) {
					expect(yield* say(words, how)).toBe("no_terminal")
				}
				// nor once kira was told another program runs there
				yield* core.label(address, replacedAs(shell) ?? {})
				for (const how of every) {
					expect(yield* say(words, how)).toBe("no_terminal")
				}
				yield* Effect.sleep("1 second")
				expect(existsSync(ran)).toBe(false)
				// and it would have been run: the same words, typed past the check
				yield* core.send(address, words, { onlyIdle: false })
				yield* Effect.sync(() => existsSync(ran)).pipe(
					Effect.repeat({ ...soon, until: (is) => is }),
					Effect.timeout("10 seconds"),
				)

				// an agent started there again is told what its person sends, and nothing by itself
				yield* core.send(address, `exec /bin/sh '${standIn}'`, { onlyIdle: false })
				yield* until(core, address, ({ status }) => status?.state === "idle")
				yield* core.label(address, { "kira.program": String(agent.pid) })
				expect(yield* say("by itself", { mode: "rest", byItself: true })).toBe("no_terminal")
				expect(yield* say("by a person", { mode: "rest" })).toBe("sent")
				yield* heardIt("by a person")
				expect(readFileSync(heard, "utf8")).not.toContain("by itself")
			}).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
		60_000,
	)
})
