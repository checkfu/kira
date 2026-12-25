import { HtmlLocator, HtmlScene } from "effect/ui/html/testing"
import { Locator } from "effect/ui/testing"
import { Effect } from "effect"
import { describe, it } from "vitest"
import { JoinWorkspace, RefreshAll } from "../src/Kira.ts"
import { INVITED, started } from "../src/Onboarding.ts"
import { NOT_STARTED, Welcome, WelcomeEvents } from "../src/Welcome.ts"

// The welcome screen, driven as a person drives it: what it shows for each
// kind of person the board can answer with, and what it asks the board to do.

const person = {
	email: "bea@example.com",
	name: null,
	prefix: "KIR",
	mayJoin: true,
	claiming: false,
	agentService: false,
	tracker: false,
	formerPrefixes: [],
}

const join = HtmlLocator.role("button", { name: "Join" })
const another = HtmlLocator.role("link", { name: "Sign in as somebody else" })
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
				.toHaveValue("Bea")
				.expect(Locator.text("Restore from a backup"))
				.toBeAbsent()
				.expect(Locator.text("Backup file"))
				.toBeAbsent()
				.click(join)
				.expectExact(JoinWorkspace.make({ name: "Bea" }))
				.resolve(JoinWorkspace, { error: null })
				.emitted(WelcomeEvents.Started({ setup: INVITED }))
				// joined: what the screens hold is read again for a member
				.expectExact(RefreshAll.make({}))
				.resolve(RefreshAll, undefined)
		})
	})

	// SEEN: between Join and the app, the page showed a bare shell with only the name for seconds
	it("offers a name made from the parts of the address, each capitalized", () => {
		scene((s) => {
			s.loaded("whoami", { ...person, email: "vivian.huang@example.com" })
				.expect(HtmlLocator.label("Your name"))
				.toHaveValue("Vivian Huang")
		})
	})

	it("says Joining… on a held button, with the name still there, until the board answers", () => {
		scene((s) => {
			s.loaded("whoami", person)
				.click(join)
				.expectExact(JoinWorkspace.make({ name: "Bea" }))
				.keepPending(JoinWorkspace)
				.expect(HtmlLocator.role("button", { name: "Joining…" }))
				.toBeDisabled()
				.expect(HtmlLocator.label("Your name"))
				.toHaveValue("Bea")
				.resolve(JoinWorkspace, { error: "That name is taken" })
		})
	})

	it("stays on, still Joining…, once joined, until the app reads them as a member", () => {
		scene((s) => {
			s.loaded("whoami", person)
				.click(join)
				.expectExact(JoinWorkspace.make({ name: "Bea" }))
				.resolve(JoinWorkspace, { error: null })
				.emitted(WelcomeEvents.Started({ setup: INVITED }))
				.expectExact(RefreshAll.make({}))
				.keepPending(RefreshAll)
				.expect(HtmlLocator.role("button", { name: "Joining…" }))
				.toBeDisabled()
				.expect(HtmlLocator.label("Your name"))
				.toExist()
				// the board reads them as a member: the app takes the screen
				.loaded("whoami", { ...person, name: "Bea" })
				.expect(HtmlLocator.label("Your name"))
				.toBeAbsent()
				.resolve(RefreshAll, undefined)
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

	it("does not go on under an empty name, and says a name is needed", () => {
		scene((s) => {
			s.loaded("whoami", person)
				.type(HtmlLocator.label("Your name"), "   ")
				.click(join)
				.expectNone()
				.expect(HtmlLocator.role("form", { name: "Join" }))
				.toExist()
				.expect(Locator.text("Type the name others will see."))
				.toExist()
				// a real name still goes on, and the note goes once they type
				.type(HtmlLocator.label("Your name"), "Bea")
				.expect(Locator.text("Type the name others will see."))
				.toBeAbsent()
				.click(join)
				.expectExact(JoinWorkspace.make({ name: "Bea" }))
				.resolve(JoinWorkspace, { error: null })
				.emitted(WelcomeEvents.Started({ setup: INVITED }))
				// joined: what the screens hold is read again for a member
				.expectExact(RefreshAll.make({}))
				.resolve(RefreshAll, undefined)
		})
	})

	it("does not start the workspace without a prefix, and says one is needed", () => {
		scene((s) => {
			s.loaded("whoami", { ...person, claiming: true })
				.type(HtmlLocator.label("Issue prefix"), "12")
				.click(HtmlLocator.role("button", { name: "Start workspace" }))
				.expectNone()
				.expect(Locator.text("Type one to five capitals for the issue prefix."))
				.toExist()
		})
	})

	it("lets whoever is first pick the prefix, and offers no backup to bring in", () => {
		scene((s) => {
			s.loaded("whoami", { ...person, claiming: true })
				.expect(Locator.text("Restore from a backup"))
				.toBeAbsent()
				.type(HtmlLocator.label("Issue prefix"), "ab1c")
				// the first person starts the workspace: the button says so, and no "Join" is offered
				.expect(join)
				.toBeAbsent()
				.click(HtmlLocator.role("button", { name: "Start workspace" }))
				.expectExact(JoinWorkspace.make({ name: "Bea", prefix: "ABC" }))
				.resolve(JoinWorkspace, { error: null })
				.emitted(WelcomeEvents.Started({ setup: started(false) }))
				// joined: what the screens hold is read again for a member
				.expectExact(RefreshAll.make({}))
				.resolve(RefreshAll, undefined)
		})
	})

	it("tells the app that the person started a workspace that has an agent service, once the board took it", () => {
		scene((s) => {
			s.loaded("whoami", { ...person, claiming: true, agentService: true })
				.click(HtmlLocator.role("button", { name: "Start workspace" }))
				.expectExact(JoinWorkspace.make({ name: "Bea", prefix: "KIR" }))
				.resolve(JoinWorkspace, { error: null })
				.emitted(WelcomeEvents.Started({ setup: started(true) }))
				.expectExact(RefreshAll.make({}))
				.resolve(RefreshAll, undefined)
		})
	})

	it("says nothing of a setup when the board refused the start", () => {
		scene((s) => {
			s.loaded("whoami", { ...person, claiming: true, agentService: true })
				.click(HtmlLocator.role("button", { name: "Start workspace" }))
				.expectExact(JoinWorkspace.make({ name: "Bea", prefix: "KIR" }))
				.resolve(JoinWorkspace, { error: "Couldn't reach the workspace. Try again." })
				// a step that sends while an event is unacknowledged throws: none was emitted
				.type(HtmlLocator.label("Your name"), "Bea B")
		})
	})

	it("offers their own two steps to someone who joined, and no model key where there is no agent service", () => {
		scene((s) => {
			s.loaded("whoami", { ...person, agentService: true })
				.click(join)
				.expectExact(JoinWorkspace.make({ name: "Bea" }))
				.resolve(JoinWorkspace, { error: null })
				.emitted(WelcomeEvents.Started({ setup: INVITED }))
				.expectExact(RefreshAll.make({}))
				.resolve(RefreshAll, undefined)
		})
		scene((s) => {
			s.loaded("whoami", { ...person, claiming: true, agentService: false })
				.click(HtmlLocator.role("button", { name: "Start workspace" }))
				.expectExact(JoinWorkspace.make({ name: "Bea", prefix: "KIR" }))
				.resolve(JoinWorkspace, { error: null })
				.emitted(WelcomeEvents.Started({ setup: started(false) }))
				.expectExact(RefreshAll.make({}))
				.resolve(RefreshAll, undefined)
		})
	})

	it("tells someone not of the account that the workspace is not started, and offers nothing", () => {
		scene((s) => {
			s.loaded("whoami", { ...person, mayJoin: false, claiming: true })
				.expect(Locator.text(NOT_STARTED, { exact: false }))
				.toExist()
				.expect(Locator.text("haven't been invited"))
				.toBeAbsent()
				.expect(join)
				.toBeAbsent()
				.expect(HtmlLocator.role("button", { name: "Start workspace" }))
				.toBeAbsent()
				.expect(another)
				.toExist()
		})
	})

	it("tells someone who was not invited so, and offers only to sign in as somebody else", () => {
		scene((s) => {
			s.loaded("whoami", { ...person, mayJoin: false })
				.expect(Locator.text("haven't been invited"))
				.toExist()
				.expect(join)
				.toBeAbsent()
				.expect(another)
				.toHaveAttribute("href", "/api/sign-out")
				// left to the browser: the app's own routes would take it for a page of theirs
				.expect(another)
				.toHaveAttribute("rel", "external")
		})
	})
})
