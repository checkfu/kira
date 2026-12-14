import { Effect } from "effect"
import { HtmlLocator, HtmlScene } from "effect/ui/html/testing"
import { Locator } from "effect/ui/testing"
import { describe, it } from "vitest"
import { Approval, ApprovalEvents } from "../src/ui/uicontext/components/Approval.ts"

// An approval card's keys. Escape is what everyone presses to close a menu, a dialog or Settings: on
// a card it closes an open Details and nothing else, and never answers. ⌘↵ approves, only from
// inside the card.

const CARD = HtmlLocator.role("region", { name: "Approval: Claude wants to file an issue" })
const DENY = HtmlLocator.role("button", { name: "Deny" })
const props = {
	id: "approval_1",
	title: "Claude wants to file an issue",
	fields: [{ label: "Project", value: "Launch" }],
	digest: "approval_1",
	actor: { id: "agent_1", name: "Ada via Claude", kind: "agent" as const },
	details: "It waits.\n\ntitle: Fix the login page",
	choices: [
		{ id: "no", label: "Deny" },
		{ id: "yes", label: "Approve", primary: true },
	],
	can: ["answer" as const],
	state: { _tag: "Pending" as const },
	listed: true,
}
const scene = (work: (s: Effect.Success<ReturnType<typeof start>>) => void) =>
	Effect.runSync(Effect.scoped(Effect.map(start(), work)))
const start = () => HtmlScene.make(Approval, props)
const details = Locator.make("the card's Details", (root) =>
	Locator.elements(root).filter((node) => node.tag === "details"),
)

describe("an approval card's keys", () => {
	// SEEN by a tester on live: with Details open, Deny showed an Esc keycap, and Escape denied
	it("closes an open Details on Escape, and the approval still waits", () => {
		scene((s) => {
			s.click(Locator.text("Details"))
				.expect(details)
				.toHaveAttribute("open", "")
				.keydown(CARD, "Escape")
				.expectDefaultPrevented()
				.expect(details)
				.toHaveAttribute("open", false)
				// Deny has no key, and says none
				.expect(DENY)
				.toHaveAttribute("aria-keyshortcuts", false)
				.expect(CARD)
				.toHaveAttribute("aria-keyshortcuts", "Meta+Enter")
				// Escape again, with Details shut, is not the card's: nothing was answered
				.keydown(CARD, "Escape")
				.expectIgnored()
				// ⌘↵ from inside the card is still the yes
				.keydown(CARD, "Enter", { meta: true })
				.emitted(ApprovalEvents.RequestedPick({ choice: "yes" }))
		})
	})
})
