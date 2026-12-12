import { HtmlLocator, HtmlScene } from "effect/ui/html/testing"
import { Command, Router } from "effect/ui"
import { Effect } from "effect"
import { describe, it } from "vitest"
import { StartCode } from "../src/Code.ts"
import { CodeHome } from "../src/CodeHomePage.ts"
import { AppRoute } from "../src/routes.ts"
import { Composer } from "../src/ui/uicontext/components/Composer.ts"

// Code's home, driven as a person drives it: a session starts on one of the
// person's own machines that is online, and nowhere else.

const BEA = "bea@example.com"
const STUDIO = `machine_${"a".repeat(32)}`
const LAPTOP = `machine_${"b".repeat(32)}`
const machine = (id: string, name: string, owner: string) => ({
	id,
	name,
	owner,
	connectedAt: 1,
	lastSeenAt: 1,
	revokedAt: null,
})

/** The start, with what comes back from it left aside: a scene matches it by its arguments. */
const answered = Command.match({ onSuccess: () => "started", onFailure: () => "failed" })
const scene = (work: (s: Effect.Success<ReturnType<typeof start>>) => void) =>
	Effect.runSync(Effect.scoped(Effect.map(start(), work)))
const start = () => HtmlScene.make(CodeHome, { project: null })

describe("Code's home", () => {
	it("starts what was typed on the person's own online machine, with the tool picked", () => {
		scene((s) => {
			s.loaded("me", { email: BEA, name: "Bea", prefix: "KIR" })
				.loaded("machines", [
					machine(LAPTOP, "Ada's laptop", "ada@example.com"),
					machine(STUDIO, "Studio", BEA),
				])
				.loaded("online", [LAPTOP, STUDIO])
				.loaded("projects", [])
				.loaded("sessions", [])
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
					}).pipe(answered),
				)
				.resolve(StartCode, { id: "code_1" })
				// and the person is taken to the new session's terminal
				.expectExact(
					Router.push(AppRoute, AppRoute.CodeSession({ params: { id: "code_1" } })).pipe(
						Command.as("there"),
					),
				)
				.resolve(Router.Push, "navigated")
		})
	})

	it("offers no way to start with none of the person's machines online: it says how to connect one", () => {
		scene((s) => {
			s.loaded("me", { email: BEA, name: "Bea", prefix: "KIR" })
				.loaded("machines", [machine(LAPTOP, "Ada's laptop", "ada@example.com")])
				.loaded("online", [LAPTOP])
				.loaded("projects", [])
				.loaded("sessions", [])
				.expect(HtmlLocator.role("status"))
				.toHaveText(/A session runs on a computer of your own/u)
				.expectNone()
		})
	})
})
