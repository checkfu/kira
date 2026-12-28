import { HtmlLocator, HtmlPlay, HtmlScene } from "effect/ui/html/testing"
import { Locator, TestHost } from "effect/ui/testing"
import { TestClock } from "effect/testing"
import { LiveIssues } from "../src/LiveIssues.ts"
import { Effect, Layer, Schema } from "effect"
import { Command, UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import { refusal } from "@kira/board/Refused"
import type { Role } from "@kira/board/People"
import { person as by } from "@kira/board/Values"
import { assert, describe, it } from "vitest"
import type { LinksListed } from "@kira/wire/LinksApi"
import { PublicLinksOf } from "../src/PublicLinks.ts"
import { EndSignIns, InvitePerson, SetPersonRole, WithdrawInvite } from "../src/Kira.ts"
import { CopySettled, CopyText } from "../src/Clipboard.ts"
import { Members } from "../src/settings/Members.ts"
import { membersLabels as WORDS } from "../src/settings/locale/en/members.ts"
import { DialogFrame } from "../src/ui/uicontext/components/Dialog.ts"
import { showToast, ToastProvider } from "../src/ui/uicontext/components/Toast.ts"
import { BEA, world } from "./world.ts"

// The Members section of Settings, driven as a person drives it.

const ADA = "ada@example.com"
const BEN = "ben@example.com"
const CY = "cy@example.com"
const person = (email: string, name: string, role: Role = "member") => ({
	email,
	name,
	joinedAt: 1,
	state: "active" as const,
	invitedBy: null,
	invitedAt: null,
	role,
	owner: role === "owner",
})

// what the board answers is not this test's: only what was asked
const asked = Command.match({ onSuccess: () => null, onFailure: () => null })
/** The frame one of its dialogs opens in, around its portal, by the dialog's key: an id writes "-" as "_19_". */
const frame = (key: string) =>
	Locator.make(`the ${key} dialog's frame`, (root) =>
		Locator.elements(root).filter((node) =>
			(node.children ?? []).some((child) =>
				(child.attrs?.["data-dialog-portal"] ?? "").includes(key.replaceAll("-", "_19_")),
			),
		),
	)
// the remove confirmation's frame is on the page from the start, closed; nobody has made a public link
const start = () =>
	Effect.map(HtmlScene.make(Members, {}), (s) =>
		s.expectMount(DialogFrame({})).loaded("links", { on: true, offers: [], links: [] }),
	)
const scene = (work: (s: Effect.Success<ReturnType<typeof start>>) => void) =>
	Effect.runSync(Effect.scoped(Effect.map(start(), work)))
const loaded = (s: Effect.Success<ReturnType<typeof start>>) =>
	s
		.loaded("me", { email: ADA, name: "Ada", prefix: "KIR" })
		.loaded("directory", [person(ADA, "Ada", "owner"), person(BEN, "Ben")])
		.loaded("automations", [])

describe("settings: members", () => {
	it("invites the address typed, and says why when the board refuses", () => {
		scene((s) => {
			loaded(s)
				.type(HtmlLocator.label("Email to invite"), " cy@example.com ")
				.click(HtmlLocator.role("button", { name: "Invite" }))
				.expectExact(InvitePerson.make({ email: "cy@example.com", role: "member" }).pipe(asked))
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
				.expectExact(InvitePerson.make({ email: "not an email", role: "member" }).pipe(asked))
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
				.expect(Locator.text(WORDS["settings.members.lede"], { exact: true }))
				.toExist()
				.expect(Locator.text("Only an invited address", { exact: false }))
				.toBeAbsent()
				.expect(
					Locator.text("Invite people to this workspace and see who is in it.", { exact: true }),
				)
				.toExist()
				.expect(Locator.text(WORDS["settings.members.roles"], { exact: false }))
				.toHaveCount(1)
		})
	})

	it("says who joins without an invitation and who needs one", () => {
		scene((s) => {
			loaded(s)
				.expect(Locator.text(WORDS["settings.members.whoNeeds"]))
				.toExist()
				// said once, by the field: not in the paragraph every member reads too
				.expect(Locator.text("Cloudflare account", { exact: false }))
				.toHaveCount(1)
		})
	})

	it("offers Remove for everyone but the reader", () => {
		scene((s) => {
			loaded(s)
				.expect(HtmlLocator.role("button", { name: "Remove Ben" }))
				.toHaveCount(1)
				.expect(Locator.text("ada@example.com · you"))
				.toExist()
		})
	})

	// KIR-225: a person invited a minute ago was offered Remove beside the one who started the workspace
	it("offers an admin no Remove and no role to pick beside an owner, and says what they are", () => {
		scene((s) => {
			s.loaded("me", { email: ADA, name: "Ada", prefix: "KIR" })
				.loaded("directory", [person(ADA, "Ada", "admin"), person(BEN, "Ben", "owner")])
				.loaded("automations", [])
				.expect(HtmlLocator.role("button", { name: "Remove Ben" }))
				.toBeAbsent()
				.expect(HtmlLocator.label("Role of Ben"))
				.toBeAbsent()
				.expect(Locator.text("Owner", { exact: true }))
				.toHaveCount(1)
				.expect(Locator.text(WORDS["settings.members.onlyOwners"]))
				.toBeAbsent()
		})
	})

	it("has an owner give a role, and says what members can't do until someone is an admin", () => {
		scene((s) => {
			loaded(s)
				.expect(Locator.text(WORDS["settings.members.onlyOwners"]))
				.toExist()
				// one who may only look runs nothing either
				.loaded("directory", [person(ADA, "Ada", "owner"), person(BEN, "Ben", "viewer")])
				.expect(Locator.text(WORDS["settings.members.onlyOwners"]))
				.toExist()
				.change(HtmlLocator.label("Role of Ben"), "admin")
				.expectExact(SetPersonRole.make({ email: BEN, role: "admin" }).pipe(asked))
				.resolve(SetPersonRole, { ...person(BEN, "Ben", "admin") })
				.loaded("directory", [person(ADA, "Ada", "owner"), person(BEN, "Ben", "admin")])
				.expect(Locator.text(WORDS["settings.members.onlyOwners"]))
				.toBeAbsent()
		})
	})

	it("invites someone as a viewer", () => {
		scene((s) => {
			loaded(s)
				.type(HtmlLocator.label("Email to invite"), "cy@example.com")
				.change(HtmlLocator.label("Role to invite them as"), "viewer")
				.click(HtmlLocator.role("button", { name: "Invite" }))
				.expectExact(InvitePerson.make({ email: "cy@example.com", role: "viewer" }).pipe(asked))
				.resolve(InvitePerson, { ...person(CY, "cy", "viewer"), state: "invited" })
				.expect(HtmlLocator.label("Email to invite"))
				.toHaveValue("")
				.expect(HtmlLocator.label("Role to invite them as"))
				.toHaveValue("member")
		})
	})

	for (const [email, role] of [
		["next@example.com", "member"],
		[CY, "viewer"],
		["next@example.com", "viewer"],
	] as const) {
		it(`keeps the next invitation for ${email} as ${role} when the previous one succeeds`, () => {
			scene((s) => {
				const address = HtmlLocator.label("Email to invite")
				const access = HtmlLocator.label("Role to invite them as")
				const invite = HtmlLocator.role("button", { name: "Invite" })
				loaded(s)
					.type(address, CY)
					.click(invite)
					.expectExact(InvitePerson.make({ email: CY, role: "member" }).pipe(asked))
					.keepPending(InvitePerson)
					.type(address, email)
					.change(access, role)
					.resolve(InvitePerson, { ...person(CY, "Cy"), state: "invited" })
					.expect(address)
					.toHaveValue(email)
					.expect(access)
					.toHaveValue(role)
					.click(invite)
					.expectExact(InvitePerson.make({ email, role }).pipe(asked))
					.resolve(InvitePerson, { ...person(email, email, role), state: "invited" })
					.expect(address)
					.toHaveValue("")
			})
		})
	}

	it("names the earlier address if a refusal arrives while typing another", () => {
		scene((s) => {
			const address = HtmlLocator.label("Email to invite")
			loaded(s)
				.type(address, BEN)
				.click(HtmlLocator.role("button", { name: "Invite" }))
				.expectExact(InvitePerson.make({ email: BEN, role: "member" }).pipe(asked))
				.keepPending(InvitePerson)
				.type(address, CY)
				.fail(InvitePerson, refusal("NameTaken"))
				.expect(address)
				.toHaveValue(CY)
				.expect(Locator.text(`${BEN} · They are already a member.`))
				.toExist()
		})
	})

	it("shows a member who is here, and nothing only an admin does", () => {
		scene((s) => {
			s.loaded("me", { email: ADA, name: "Ada", prefix: "KIR" })
				.loaded("directory", [
					person(ADA, "Ada"),
					person(BEN, "Ben", "owner"),
					{ ...person(CY, "cy"), state: "invited", invitedBy: BEN, invitedAt: 1 },
				])
				.loaded("automations", [])
				.expect(Locator.text("Ben", { exact: true }))
				.toExist()
				.expect(HtmlLocator.role("form", { name: "Invite someone" }))
				.toBeAbsent()
				.expect(HtmlLocator.role("button", { name: `Withdraw the invite for ${CY}` }))
				.toBeAbsent()
				.expect(HtmlLocator.role("button", { name: "Remove Ben" }))
				.toBeAbsent()
				.expect(HtmlLocator.label("Role of Ben"))
				.toBeAbsent()
		})
	})

	it("lists who left with sign-ins still kept, and deletes them once an admin has said so twice", () => {
		const left = { ...person(CY, "Cy"), state: "removed" as const, signInsUntil: 1_800_000_000_000 }
		const DELETE = HtmlLocator.role("button", { name: "Delete the sign-ins of Cy's bots now" })
		scene((s) => {
			s.loaded("me", { email: ADA, name: "Ada", prefix: "KIR" })
				.loaded("directory", [person(ADA, "Ada", "admin"), person(BEN, "Ben", "owner"), left])
				.loaded("automations", [])
				.click(DELETE)
				.expectMount(frame("end-sign-ins"), DialogFrame({}))
				.expect(Locator.text("Delete the sign-ins of Cy's bots?"))
				.toExist()
				.click(HtmlLocator.role("button", { name: "Delete now" }))
				.expectExact(EndSignIns.make({ email: CY }).pipe(asked))
				.resolve(EndSignIns, undefined)
		})
		scene((s) => {
			s.loaded("me", { email: ADA, name: "Ada", prefix: "KIR" })
				.loaded("directory", [person(ADA, "Ada"), person(BEN, "Ben", "owner"), left])
				.loaded("automations", [])
				.expect(DELETE)
				.toBeAbsent()
		})
	})

	it("withdraws an invitation", () => {
		scene((s) => {
			s.loaded("me", { email: ADA, name: "Ada", prefix: "KIR" })
				.loaded("directory", [
					person(ADA, "Ada", "owner"),
					{ ...person(BEN, "ben"), state: "invited", invitedBy: ADA, invitedAt: 1 },
				])
				.loaded("automations", [])
				.expect(Locator.text("Member, invited by Ada"))
				.toExist()
				.click(HtmlLocator.role("button", { name: `Withdraw the invite for ${BEN}` }))
				.expectExact(WithdrawInvite.make({ email: BEN }).pipe(asked))
				.resolve(WithdrawInvite, undefined)
		})
	})

	// SEEN: after Invite the page listed the address and nothing said what happens next
	it("says under the invited that kira sends no email, and copies the workspace's address", () => {
		scene((s) => {
			s.loaded("me", { email: ADA, name: "Ada", prefix: "KIR" })
				.loaded("directory", [
					person(ADA, "Ada", "owner"),
					{ ...person(BEN, "ben"), state: "invited", invitedBy: ADA, invitedAt: 1 },
				])
				.loaded("automations", [])
				.expect(Locator.text(WORDS["settings.members.inviteNext"]))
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
				.expect(Locator.text(WORDS["settings.members.inviteNext"]))
				.toHaveCount(0)
				.expect(HtmlLocator.role("button", { name: "Copy invite link" }))
				.toHaveCount(0)
		})
	})
})

/** The section as Settings shows it: what it copies is said in a toast, so one is around it. */
const InSettings = Html.component({
	name: "InSettings",
	model: Schema.Struct({}),
	message: UiSchema.TaggedEnum({ None: {} }),
}).make({
	init: () => ({}),
	update: ($) => $.model,
	view: (h) =>
		ToastProvider(h, {
			props: {},
			view: () =>
				h.div.children(LiveIssues(h, { key: "live" }), Members(h, { key: "members", props: {} })),
		}),
})

it("refreshes a mounted member list when someone joins and renames themselves", async () => {
	const { board, layer, pulse } = world()
	await Effect.gen(function* () {
		const page = yield* HtmlPlay.make(InSettings, {})
		const refresh = pulse.pipe(
			Effect.andThen(TestHost.settle),
			Effect.andThen(TestClock.adjust("3 seconds")),
			Effect.andThen(TestHost.settle),
		)
		yield* refresh
		const remove = (name: string) => HtmlLocator.role("button", { name: `Remove ${name}` })
		yield* page.expect(remove("Ben")).toBeAbsent()
		board.people.join(BEN, "Ben", by(BEN, 2), true)
		yield* refresh
		yield* page.expect(remove("Ben")).toExist()
		board.people.rename(BEN, "Ben II", by(BEN, 3))
		yield* refresh
		yield* page.expect(remove("Ben II")).toExist()
	}).pipe(Effect.scoped, Effect.provide(Layer.merge(layer, TestClock.layer())), Effect.runPromise)
})

it("says what stops before making someone a viewer, and does it only once told to", async () => {
	const { board, layer } = world((made) => made.people.join(BEN, "Ben", by(BEN, 2), true))
	await Effect.gen(function* () {
		const page = yield* HtmlPlay.make(InSettings, {})
		yield* page.change(HtmlLocator.label("Role of Ben"), "viewer")
		yield* page.expect(Locator.text(WORDS["settings.members.lowerHint"])).toExist()
		assert.strictEqual(board.people.get(BEN)?.role, "member")
		yield* page.click(HtmlLocator.role("button", { name: "Make viewer" }))
		yield* TestHost.settle
	}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	assert.strictEqual(board.people.get(BEN)?.role, "viewer")
})

describe("settings: the public links of a member who goes", () => {
	const link = (id: string, madeBy: string) => ({
		id,
		item: { kind: "design" as const, id },
		title: "Landing",
		version: null,
		madeBy,
		madeAt: 1,
		expiresAt: null,
		openedAt: null,
		keptAt: null,
	})
	const mine = link("d9", BEA)
	const cases: ReadonlyArray<
		readonly [what: string, listed: LinksListed | null, said: string | null]
	> = [
		[
			"counts them",
			{ on: true, offers: ["design"], links: [link("d1", BEN), link("d2", BEN), mine] },
			"2 public links they made stay open",
		],
		[
			"counts one",
			{ on: true, offers: ["design"], links: [link("d1", BEN), mine] },
			"1 public link they made stays open",
		],
		["says nothing with none of theirs", { on: true, offers: ["design"], links: [mine] }, null],
		[
			"says nothing while the workspace has them turned off",
			{ on: false, offers: ["design"], links: [link("d1", BEN)] },
			null,
		],
		["says what stays open when they can't be read", null, "Any public link they made stays open"],
	]
	for (const [what, listed, said] of cases) {
		it(what, async () => {
			const { layer } = world((made) => made.people.join(BEN, "Ben", by(BEN, 2), true))
			const links = PublicLinksOf.toLayer(
				Effect.succeed(() => (listed === null ? Effect.fail("Not now.") : Effect.succeed(listed))),
			)
			await Effect.gen(function* () {
				const page = yield* HtmlPlay.make(InSettings, {})
				const where = HtmlLocator.role("link", { name: WORDS["settings.members.linksWhere"] })
				const says = Effect.gen(function* () {
					if (said === null) {
						yield* page.expect(where).toBeAbsent()
					} else {
						yield* page.expect(Locator.text(said, { exact: false })).toExist()
						yield* page.expect(where).toHaveAttribute("href", "/settings/workspace")
					}
				})
				yield* page.click(HtmlLocator.role("button", { name: "Remove Ben" }))
				yield* says
				yield* page.click(HtmlLocator.role("button", { name: "Cancel" }))
				yield* page.change(HtmlLocator.label("Role of Ben"), "viewer")
				yield* says
			}).pipe(Effect.scoped, Effect.provide(Layer.provideMerge(links, layer)), Effect.runPromise)
		})
	}
})

describe("settings: removing a member automations run as", () => {
	const REX = `agent_${"f".repeat(32)}`
	it("says which stop, and asks the one picked to take them over", async () => {
		const { board, layer } = world((made) => {
			for (const [email, name] of [
				[BEN, "Ben"],
				[CY, "Cy"],
			] as const) {
				made.people.invite(email, by(BEA, 1))
				made.people.join(email, name, by(email, 2))
			}
			made.bots.connect(REX, "Rex", by(BEN, 2))
			made.automations.create({ id: "a1", title: "Morning summary" }, by(BEN, 3), "a1")
			const saved = made.automations.saveDraft(
				"a1",
				0,
				{
					trigger: { kind: "manual" },
					start: "look",
					steps: { look: { kind: "agent", prompt: "Look.", next: null } },
					bot: REX,
					budget: 100,
				},
				by(BEN, 4),
				"d1",
			)
			made.automations.turnOn("a1", 1, saved.digest, {}, by(BEN, 5), "on")
		})
		const driven = Effect.gen(function* () {
			const page = yield* HtmlPlay.make(InSettings, {})
			yield* page.click(HtmlLocator.role("button", { name: "Remove Ben" }))
			// SEEN 2026-12-19 (KIR-1280): the ask said "Each change can be put back from history",
			// but the removal itself is in no history: only a new invitation brings them back
			yield* page.expect(Locator.text("put back from history", { exact: false })).toBeAbsent()
			yield* page
				.expect(
					Locator.text(
						"The removal itself can't be undone: invite them again to bring them back.",
						{
							exact: false,
						},
					),
				)
				.toExist()
			yield* page
				.expect(Locator.text("Morning summary runs as them and turns off", { exact: false }))
				.toExist()
			yield* page.expect(HtmlLocator.label("Ask to take them over")).toHaveValue(BEA)
			yield* page.change(HtmlLocator.label("Ask to take them over"), CY)
			yield* page.click(HtmlLocator.role("button", { name: "Remove" }))
			yield* TestHost.settle
		}).pipe(Effect.scoped, Effect.provide(layer))
		await Effect.runPromise(driven)
		assert.isFalse(board.automations.get("a1")?.on)
		assert.strictEqual(board.notices.inbox(CY).entries[0]?.subject, "a1")
	})
})
