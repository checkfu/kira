import { HtmlLocator, HtmlScene } from "effect/ui/html/testing"
import { Locator } from "effect/ui/testing"
import { Command } from "effect/ui"
import { Effect } from "effect"
import { describe, it } from "vitest"
import { StartCode } from "../src/Code.ts"
import { HostCode } from "../src/CodeRun.ts"
import { StartSession, StartSessionEvents } from "../src/CodeStart.ts"
import { Composer } from "../src/ui/uicontext/components/Composer.ts"

// Starting a session, driven as a person drives it: it starts on one of the
// person's own machines that is online, and nowhere else.

const BEA = "bea@example.com"
const STUDIO = `machine_${"a".repeat(32)}`
const LAPTOP = `machine_${"b".repeat(32)}`
const machine = (id: string, name: string, owner: string, online = true) => ({
	id,
	name,
	owner,
	connectedAt: 1,
	lastSeenAt: 1,
	revokedAt: null,
	online,
})

/** The start, with what comes back from it left aside: a scene matches it by its arguments. */
const answered = Command.match({ onSuccess: () => "started", onFailure: () => "failed" })
const scene = (work: (s: Effect.Success<ReturnType<typeof start>>) => void) =>
	Effect.runSync(Effect.scoped(Effect.map(start(), work)))
const start = () => HtmlScene.make(StartSession, { project: null, from: null })

describe("starting a session", () => {
	it("starts on the agents' host when there is one, on its first model, with no machine needed", () => {
		scene((s) => {
			s.loaded("me", { email: BEA, name: "Bea", prefix: "KIR" })
				.loaded("machines", [])
				.loaded("projects", [])
				.loaded("models", ["sonnet", "other"])
				.childEmit(Composer, "start", {
					_tag: "Sent",
					text: "Fix the login bug",
					mode: null,
					queued: false,
				})
				.expectExact(
					HostCode.make({
						prompt: "Fix the login bug",
						project: null,
						model: "sonnet",
						askedIn: null,
						issue: null,
					}).pipe(answered),
				)
				.resolve(HostCode, { id: "code_1" })
				.emitted(StartSessionEvents.Started({ id: "code_1" }))
			// what leaves Kira is said before the first word is typed
			s.expect(HtmlLocator.role("note")).toHaveText(/sent to the agents' host/u)
		})
	})

	it("starts what was typed on the person's own online machine, with the tool picked", () => {
		scene((s) => {
			s.loaded("me", { email: BEA, name: "Bea", prefix: "KIR" })
				.loaded("machines", [
					machine(LAPTOP, "Ada's laptop", "ada@example.com"),
					machine(STUDIO, "Studio", BEA),
				])
				.loaded("projects", [])
				// no host is set up here: a session runs on a machine
				.loadFailed("models", "No host is set up.")
				// the composer is a component of its own: what it emits when a person sends
				.childEmit(Composer, "start", {
					_tag: "Sent",
					text: "Fix the login bug",
					mode: null,
					queued: false,
				})
				.expectExact(
					StartCode.make({
						prompt: "Fix the login bug",
						project: null,
						machine: STUDIO,
						harness: "claude-code",
						askedIn: null,
					}).pipe(answered),
				)
				.resolve(StartCode, { id: "code_1" })
				// and tells its page, which takes the person there
				.emitted(StartSessionEvents.Started({ id: "code_1" }))
		})
	})

	it("offers no way to start before the agents' host is connected, and no machine to connect", () => {
		scene((s) => {
			s.loaded("me", { email: BEA, name: "Bea", prefix: "KIR" })
				.loaded("machines", [machine(LAPTOP, "Ada's laptop", "ada@example.com")])
				.loaded("projects", [])
				// no host is set up here: the home's Getting started says how, not a machine to connect
				.loadFailed("models", "No host is set up.")
				.expect(HtmlLocator.role("status"))
				.toHaveText(
					/^Sessions start once the agents' host is connected: whoever runs this workspace sets where it is and the key to it\.$/u,
				)
				.expect(HtmlLocator.role("region", { name: "Connect a machine" }))
				.toBeAbsent()
				.expect(Locator.text("herdr"))
				.toBeAbsent()
				.expect(Locator.text("connector"))
				.toBeAbsent()
				.expectNone()
		})
	})
})
