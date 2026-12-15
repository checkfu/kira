import { HtmlLocator, HtmlScene } from "effect/ui/html/testing"
import { Locator } from "effect/ui/testing"
import { Effect } from "effect"
import { Command } from "effect/ui"
import { refusal } from "@kira/board/Refused"
import { describe, it } from "vitest"
import { InvitePerson, WithdrawInvite } from "../src/Kira.ts"
import { CopySettled, CopyText } from "../src/Clipboard.ts"
import {
	INVITE_NEXT,
	JOINED_CAN,
	Members,
	MEMBERS_LEDE,
	SIGN_IN_REFUSED,
} from "../src/settings/Members.ts"
import { DialogFrame } from "../src/ui/uicontext/components/Dialog.ts"
import { showToast, ToastProvider } from "../src/ui/uicontext/components/Toast.ts"

// The Members section of Settings, driven as a person drives it.

const ADA = "ada@example.com"
const BEN = "ben@example.com"
const person = (email: string, name: string) => ({
	email,
	name,
	joinedAt: 1,
	state: "active" as const,
	invitedBy: null,
	invitedAt: null,
})

// what the board answers is not this test's: only what was asked
const asked = Command.match({ onSuccess: () => null, onFailure: () => null })
// the remove confirmation's frame is on the page from the start, closed
const start = () => Effect.map(HtmlScene.make(Members, {}), (s) => s.expectMount(DialogFrame({})))
const scene = (work: (s: Effect.Success<ReturnType<typeof start>>) => void) =>
	Effect.runSync(Effect.scoped(Effect.map(start(), work)))
const loaded = (s: Effect.Success<ReturnType<typeof start>>) =>
	s
		.loaded("me", { email: ADA, name: "Ada", prefix: "KIR" })
		.loaded("directory", [person(ADA, "Ada"), person(BEN, "Ben")])

describe("settings: members", () => {
	it("invites the address typed, and says why when the board refuses", () => {
		scene((s) => {
			loaded(s)
				.type(HtmlLocator.label("Email to invite"), " cy@example.com ")
				.click(HtmlLocator.role("button", { name: "Invite" }))
				.expectExact(InvitePerson.make({ email: "cy@example.com" }).pipe(asked))
				.fail(InvitePerson, refusal("NameTaken"))
				.expect(Locator.text("They are already a member."))
				.toExist()
		})
	})

	// SEEN: a typed "not an email" met the browser's own bubble, not the page's words
	it("leaves an address to the board, which says why it is refused in the page's words", () => {
		scene((s) => {
			loaded(s)
				.expect(HtmlLocator.role("form", { name: "Invite someone" }))
				.toHaveAttribute("novalidate", "")
				.type(HtmlLocator.label("Email to invite"), "not an email")
				.click(HtmlLocator.role("button", { name: "Invite" }))
				.expectExact(InvitePerson.make({ email: "not an email" }).pipe(asked))
				.fail(InvitePerson, refusal("BadInput", "That isn't an email address."))
				.expect(Locator.text("That isn't an email address."))
				.toExist()
		})
	})

	// SEEN: the page said "Members" twice, its name and then the list's heading under it
	it("names itself once: the list of who has joined is headed by their count", () => {
		scene((s) => {
			loaded(s)
				.expect(Locator.text("Members", { exact: true }))
				.toHaveCount(1)
				.expect(Locator.text("2 people", { exact: true }))
				.toExist()
		})
	})

	// SEEN: the page opened with paragraphs of explanation before anything to do
	it("opens with one short line of what it is for; what joining allows is said by the invite field", () => {
		scene((s) => {
			loaded(s)
				.expect(Locator.text(MEMBERS_LEDE, { exact: true }))
				.toExist()
				.expect(Locator.text("Only an invited address", { exact: false }))
				.toBeAbsent()
				.expect(
					Locator.text("Invite people to this workspace and see who is in it.", { exact: true }),
				)
				.toExist()
				.expect(Locator.text(JOINED_CAN, { exact: false }))
				.toHaveCount(1)
		})
	})

	it("says who to ask when sign-in refuses an invited person", () => {
		scene((s) => {
			loaded(s)
				.expect(Locator.text(SIGN_IN_REFUSED))
				.toExist()
				// said once, by the field: not in the paragraph every member reads too
				.expect(Locator.text("whoever set up this Kira", { exact: false }))
				.toHaveCount(1)
		})
	})

	it("offers Remove for everyone but the reader", () => {
		scene((s) => {
			loaded(s)
				.expect(HtmlLocator.role("button", { name: "Remove" }))
				.toHaveCount(1)
				.expect(Locator.text("ada@example.com · you"))
				.toExist()
		})
	})

	it("withdraws an invitation", () => {
		scene((s) => {
			s.loaded("me", { email: ADA, name: "Ada", prefix: "KIR" })
				.loaded("directory", [
					person(ADA, "Ada"),
					{ ...person(BEN, "ben"), state: "invited", invitedBy: ADA, invitedAt: 1 },
				])
				.expect(Locator.text("Invited by Ada"))
				.toExist()
				.click(HtmlLocator.role("button", { name: "Withdraw" }))
				.expectExact(WithdrawInvite.make({ email: BEN }).pipe(asked))
				.resolve(WithdrawInvite, undefined)
		})
	})

	// SEEN: after Invite the page listed the address and nothing said what happens next
	it("says under the invited that Kira sends no email, and copies the workspace's address", () => {
		scene((s) => {
			s.loaded("me", { email: ADA, name: "Ada", prefix: "KIR" })
				.loaded("directory", [
					person(ADA, "Ada"),
					{ ...person(BEN, "ben"), state: "invited", invitedBy: ADA, invitedAt: 1 },
				])
				.expect(Locator.text(INVITE_NEXT))
				.toHaveCount(1)
				.click(HtmlLocator.role("button", { name: "Copy invite link" }))
				.expectExact(CopyText.make({ text: "/", title: "Invite link copied", here: true }))
				.resolve(CopyText, CopySettled.make({ title: "Invite link copied", copied: true }))
				.sent(
					ToastProvider,
					showToast({
						id: "copy:Invite link copied",
						title: "Invite link copied",
						variant: "success",
					}),
				)
		})
	})

	it("says nothing of invitations while no one is invited", () => {
		scene((s) => {
			loaded(s)
				.expect(Locator.text(INVITE_NEXT))
				.toHaveCount(0)
				.expect(HtmlLocator.role("button", { name: "Copy invite link" }))
				.toHaveCount(0)
		})
	})
})
