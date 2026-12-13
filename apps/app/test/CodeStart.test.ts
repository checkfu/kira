import { HtmlLocator, HtmlScene } from "effect/ui/html/testing"
import { Locator } from "effect/ui/testing"
import { Command } from "effect/ui"
import { Effect } from "effect"
import { describe, it } from "vitest"
import { HostCode } from "../src/CodeRun.ts"
import { StartSession, StartSessionEvents } from "../src/CodeStart.ts"
import { Composer } from "../src/ui/uicontext/components/Composer.ts"

// Starting a session, driven as a person drives it: it starts on the agents' host, and
// nowhere else.

/** The start, with what comes back from it left aside: a scene matches it by its arguments. */
const answered = Command.match({ onSuccess: () => "started", onFailure: () => "failed" })
const scene = (work: (s: Effect.Success<ReturnType<typeof start>>) => void) =>
	Effect.runSync(Effect.scoped(Effect.map(start(), work)))
const start = () => HtmlScene.make(StartSession, { project: null, from: null })

describe("starting a session", () => {
	it("starts on the agents' host when there is one, on its first model", () => {
		scene((s) => {
			s.loaded("projects", [])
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

	it("offers no way to start before the agents' host is connected, and no machine to connect", () => {
		scene((s) => {
			s.loaded("projects", [])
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
