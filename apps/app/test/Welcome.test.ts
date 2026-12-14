import { HtmlLocator, HtmlScene } from "effect/ui/html/testing"
import { Locator } from "effect/ui/testing"
import { Effect } from "effect"
import { describe, it } from "vitest"
import { JoinWorkspace } from "../src/Kira.ts"
import { Welcome } from "../src/Welcome.ts"

// The welcome screen, driven as a person drives it: what it shows for each
// kind of person the board can answer with, and what it asks the board to do.

const person = {
	email: "bea@example.com",
	name: null,
	prefix: "KIR",
	mayJoin: true,
	claiming: false,
}

const join = HtmlLocator.role("button", { name: "Join" })
const scene = (work: (s: Effect.Success<ReturnType<typeof start>>) => void) =>
	Effect.runSync(Effect.scoped(Effect.map(start(), work)))
const start = () => HtmlScene.make(Welcome, {})

describe("the welcome screen", () => {
	it("shows nothing to a member", () => {
		scene((s) => {
			s.loaded("whoami", { ...person, name: "Bea" })
				.expect(join)
				.toBeAbsent()
		})
	})

	it("offers an invited person Join, under the name their address suggests", () => {
		scene((s) => {
			s.loaded("whoami", person)
				.expect(HtmlLocator.label("Your name"))
				.toHaveValue("bea")
				.expect(Locator.text("Restore from a backup"))
				.toBeAbsent()
				.click(join)
				.expectExact(JoinWorkspace.make({ name: "bea" }))
				.resolve(JoinWorkspace, { error: null })
		})
	})

	it("joins under the name typed", () => {
		scene((s) => {
			s.loaded("whoami", person)
				.type(HtmlLocator.label("Your name"), "Bea")
				.click(join)
				.expectExact(JoinWorkspace.make({ name: "Bea" }))
				.resolve(JoinWorkspace, { error: "That name is taken" })
				.expect(Locator.text("That name is taken"))
				.toExist()
		})
	})

	it("lets whoever is first pick the prefix and bring a backup in", () => {
		scene((s) => {
			s.loaded("whoami", { ...person, claiming: true })
				.expect(Locator.text("Restore from a backup"))
				.toExist()
				.type(HtmlLocator.label("Issue prefix"), "ab1c")
				// the first person starts the workspace: the button says so, and no "Join" is offered
				.expect(join)
				.toBeAbsent()
				.click(HtmlLocator.role("button", { name: "Start workspace" }))
				.expectExact(JoinWorkspace.make({ name: "bea", prefix: "ABC" }))
				.resolve(JoinWorkspace, { error: null })
		})
	})

	it("tells someone who was not invited so, and offers nothing to fill in", () => {
		scene((s) => {
			s.loaded("whoami", { ...person, mayJoin: false })
				.expect(Locator.text("haven't been invited"))
				.toExist()
				.expect(join)
				.toBeAbsent()
		})
	})
})
