import { hasRole, Role } from "@kira/board/People"
import { Command, Component, UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import { Option, Schema } from "effect"
import { AsyncResult } from "effect/reactivity"
import { CopyText } from "../Clipboard.ts"
import { ago, DAY } from "../Dates.ts"
import { PersonSelect } from "../AutomationHandOver.ts"
import {
	AutomationsOf,
	failureText,
	GetMe,
	InvitePerson,
	nameOf,
	People,
	peopleOf,
	RemovePerson,
	SetPersonRole,
	WithdrawInvite,
	nothingRead,
} from "../Kira.ts"
import { NotLoaded } from "../NotLoaded.ts"
import { nowOf, nowSource } from "../Now.ts"
import { changesSinceHref } from "../routes.ts"
import { Button, ButtonLink } from "../ui/uicontext/components/Button.ts"
import { ConfirmDialog } from "../ui/uicontext/components/Dialog.ts"
import { Input, Select } from "../ui/uicontext/components/FormControls.ts"
import { Avatar } from "../ui/uicontext/components/Glyph.ts"
import { localeSource } from "../ui/uicontext/components/Locale.ts"
import { sx } from "../ui/uicontext/components/Sx.ts"
import { showToast, ToastProvider } from "../ui/uicontext/components/Toast.ts"
import { header, part } from "./parts.ts"

const MembersMessage = UiSchema.TaggedEnum({
	TypedInvite: { email: Schema.String },
	PickedInviteRole: { role: Role },
	SubmittedInvite: {},
	ClickedWithdraw: { email: Schema.String },
	PickedRole: { email: Schema.String, role: Role },
	CanceledLowering: {},
	ConfirmedLowering: {},
	ClickedRemove: { email: Schema.String },
	/** who is asked to take over the automations that run as the one being removed */
	PickedHeir: { email: Schema.String },
	CanceledRemove: {},
	ConfirmedRemove: {},
	PeopleChanged: { reason: Schema.NullOr(Schema.String), invited: Schema.Boolean },
	ClickedCopyInvite: {},
	CopySettled: { title: Schema.String, copied: Schema.Boolean },
})
type MembersMessage = typeof MembersMessage.Type

/** A refused invitation, said for this screen: an address that's already a member reads as that. */
const inviteRefusal = (failure: Parameters<typeof failureText>[0]) =>
	failure._tag === "Refused" && failure.tag === "NameTaken"
		? "They are already a member."
		: failureText(failure)

/**
 * What an invited person is told, by the one who invited them: kira sends no email, and an
 * invitation is taken up by signing in at this workspace's address as the address invited
 * (People.invite and its join on first sign-in, in the board).
 */
/** Under the page's name: what it is for, in one line. */
export const MEMBERS_LEDE = "Invite people to this workspace and see who is in it."
/** The same, for someone who can't invite. */
const MEMBERS_LEDE_LOOKING = "Who is in this workspace, and what each of them is."

/** By the invite field: what each role an invitation can give may do. */
export const JOINED_CAN =
	"A viewer reads everything and changes nothing. A member does all the work there is. An admin runs the workspace."

/** To an owner who has made nobody an admin yet: what no one else here can do. */
export const ONLY_OWNERS =
	"Members can't invite or remove people, connect an app for the workspace, import, or delete for good. Make someone an admin below to share that."

const ROLE_NAMES = { viewer: "Viewer", member: "Member", admin: "Admin", owner: "Owner" }

/** Under the invite field: who needs no invitation, and so who does. */
export const JOIN_WITHOUT_INVITE =
	"People on the Cloudflare account kira runs on join without an invitation. Anyone else needs one."

export const INVITE_NEXT =
	"kira sends no email. Send them this workspace's address; they join by signing in there with the email invited, within 7 days."

/** What a person made a viewer is about to lose: said before it is done. */
export const LOWERED_SAYS =
	"They can read everything and change nothing. Their agents and machines are disconnected, the coding sessions they have running stop, and their tasks, watches and automations turn off; you are asked to take over the automations. Issues assigned to them stay theirs. Made a member again, they connect and turn on each one themself."

/** What stops when someone is removed, by name: the automations that act as them. */
const stoppingWords = (automations: ReadonlyArray<{ readonly title: string }>): string =>
	automations.length === 1
		? `${automations[0]?.title ?? "One automation"} runs as them and turns off. It stays off until someone takes it over with a bot of their own.`
		: `${automations.length} automations run as them and turn off: ${automations.map(({ title }) => title).join(", ")}. Each stays off until someone takes it over with a bot of their own.`

const MembersShown = Html.component({
	name: "SettingsMembers",
	// the pieces' words: kira's, from the shell
	reads: { locale: localeSource, now: nowSource },
	model: Schema.Struct({
		/** the address being typed to invite */
		invite: Schema.String,
		/** what the address being invited will be */
		inviteRole: Role,
		/** the member a confirmation asks to remove */
		removing: Schema.NullOr(Schema.String),
		/** the member a confirmation asks to make a viewer */
		lowering: Schema.NullOr(Schema.String),
		/** the member picked to be asked to take their automations over; null for the reader */
		heir: Schema.NullOr(Schema.String),
		error: Schema.NullOr(Schema.String),
	}),
	message: MembersMessage,
	queries: {
		me: { query: GetMe, args: () => ({}) },
		directory: { query: People, args: () => ({}) },
		// those that run as a member stop when they are removed
		automations: { query: AutomationsOf, args: () => ({}) },
	},
}).make({
	init: () => ({
		invite: "",
		inviteRole: "member" as const,
		removing: null,
		lowering: null,
		heir: null,
		error: null,
	}),
	update: ($, message) => {
		const changed = Command.match({
			onSuccess: () => MembersMessage.PeopleChanged({ reason: null, invited: false }),
			onFailure: (failure: Parameters<typeof failureText>[0]) =>
				MembersMessage.PeopleChanged({ reason: failureText(failure), invited: false }),
		})
		return MembersMessage.match(message, {
			TypedInvite: ({ email }) => $.evolve({ invite: email }),
			PickedInviteRole: ({ role }) => $.evolve({ inviteRole: role }),
			SubmittedInvite: () =>
				$.model.invite.trim() === ""
					? $.model
					: $.evolve({ error: null }).run(
							InvitePerson.make({ email: $.model.invite.trim(), role: $.model.inviteRole }).pipe(
								Command.match({
									onSuccess: () => MembersMessage.PeopleChanged({ reason: null, invited: true }),
									onFailure: (failure) =>
										MembersMessage.PeopleChanged({
											reason: inviteRefusal(failure),
											invited: false,
										}),
								}),
							),
						),
			ClickedWithdraw: ({ email }) =>
				$.evolve({ error: null }).run(WithdrawInvite.make({ email }).pipe(changed)),
			// what they had going stops, so it is asked first
			PickedRole: ({ email, role }) =>
				role === "viewer"
					? $.evolve({ lowering: email, error: null })
					: $.evolve({ error: null }).run(SetPersonRole.make({ email, role }).pipe(changed)),
			CanceledLowering: () => $.evolve({ lowering: null }),
			ConfirmedLowering: () =>
				$.model.lowering === null
					? $.model
					: $.evolve({ lowering: null }).run(
							SetPersonRole.make({ email: $.model.lowering, role: "viewer" }).pipe(changed),
						),
			ClickedRemove: ({ email }) => $.evolve({ removing: email, heir: null, error: null }),
			PickedHeir: ({ email }) => $.evolve({ heir: email }),
			CanceledRemove: () => $.evolve({ removing: null }),
			ConfirmedRemove: () =>
				$.model.removing === null
					? $.model
					: $.evolve({ removing: null }).run(
							RemovePerson.make({
								email: $.model.removing,
								...($.model.heir === null ? {} : { automationsTo: $.model.heir }),
							}).pipe(changed),
						),
			PeopleChanged: ({ reason, invited }) =>
				$.evolve(invited ? { error: reason, invite: "", inviteRole: "member" } : { error: reason }),
			// the workspace's own address: where an invited person signs in
			ClickedCopyInvite: () =>
				$.run(CopyText.make({ text: "/", title: "Invite link copied", here: true })),
			CopySettled: ({ title, copied }) =>
				$.send(
					ToastProvider,
					showToast({ id: `copy:${title}`, title, variant: copied ? "success" : "danger" }),
				),
		})
	},
	view: (h, model) => {
		// the shell's shared time, for "5m ago" and "since yesterday"
		const now = nowOf(h)
		const me = Option.getOrUndefined(AsyncResult.value(h.queries.me))
		const everyone = peopleOf(h.queries.directory)
		const members = everyone.filter((person) => person.state === "active")
		const mine = members.find((person) => person.email === me?.email)?.role ?? "member"
		const runs = hasRole(mine, "admin")
		const invited = everyone.filter((person) => person.state === "invited")
		const inviterOf = (email: string | null) =>
			email === null ? "someone" : nameOf(everyone, email)
		const removing = everyone.find((person) => person.email === model.removing)
		const lowering = everyone.find((person) => person.email === model.lowering)
		// an owner makes an owner, an admin the rest
		const givable = Role.literals.filter((role) => role !== "owner" || mine === "owner")
		const stopping = AsyncResult.getOrElse(h.queries.automations, () => []).filter(
			(each) =>
				each.on &&
				removing !== undefined &&
				each.turnedOnBy?.toLowerCase() === removing.email.toLowerCase(),
		)
		const heirs = members.filter((person) => person.email !== removing?.email)
		const roleOf = (person: (typeof everyone)[number]) => person.role ?? "member"
		const roleOptions = (picked: Role) =>
			givable.map((role) =>
				h.option
					.key(role)
					.attrs({ value: role, selected: role === picked ? "" : undefined })
					.children(ROLE_NAMES[role]),
			)
		const personRow = (
			person: (typeof everyone)[number],
			end: ReturnType<typeof Button<MembersMessage>> | null | false,
			hint: string,
		) =>
			h.div
				.key(person.email)
				.attrs(sx(part.row, part.person))
				.children(
					Avatar(h, { id: person.email, name: person.name }, 24),
					h.div
						.attrs(sx(part.rowText, part.personText))
						.children(
							h.span.attrs(sx(part.label)).children(person.name),
							h.span.attrs({ title: hint, ...sx(part.hint, part.personHint) }).children(hint),
						),
					h.div.attrs(sx(part.personEnd)).children(
						person.state === "active" &&
							now !== null &&
							ButtonLink(h, changesSinceHref(person.email, now - DAY), {
								size: "sm",
								emphasis: "ghost",
							})
								.attrs({
									title: `What ${person.name} changed in the last day, to look over or put back`,
								})
								.children("What they changed"),
						person.state === "active" && roleMenu(person),
						end,
					),
				)
		/** What someone may be made, by the reader: an owner makes and lowers an owner, an admin the rest. */
		const roleMenu = (person: (typeof everyone)[number]) =>
			!runs || (roleOf(person) === "owner" && mine !== "owner")
				? h.span.attrs(sx(part.hint)).children(ROLE_NAMES[roleOf(person)])
				: Select(h, { size: "sm" })
						.attrs({ "aria-label": `Role of ${person.name}` })
						.value(roleOf(person))
						.on("change", ({ value }) =>
							MembersMessage.PickedRole({
								email: person.email,
								role: Schema.is(Role)(value) ? value : "member",
							}),
						)
						.children(roleOptions(roleOf(person)))
		return h.div.attrs(sx(part.section)).children(
			...header(h, "Members", runs ? MEMBERS_LEDE : MEMBERS_LEDE_LOOKING),
			// the board checks an address and says why in the page's words: the browser's own bubble
			// is not this page's look, and says less
			runs &&
				h.form
					.attrs({ "aria-label": "Invite someone", novalidate: "", ...sx(part.inviteForm) })
					.on("submit", MembersMessage.SubmittedInvite(), { preventDefault: true })
					.children(
						Input(h, { size: "sm" })
							.attrs({
								type: "email",
								"aria-label": "Email to invite",
								placeholder: "name@example.com",
								autocomplete: "off",
							})
							.value(model.invite)
							.on("input", ({ value }) => MembersMessage.TypedInvite({ email: value })),
						Select(h, { size: "sm" })
							.attrs({ "aria-label": "Role to invite them as" })
							.value(model.inviteRole)
							.on("change", ({ value }) =>
								MembersMessage.PickedInviteRole({
									role: Schema.is(Role)(value) ? value : "member",
								}),
							)
							.children(roleOptions(model.inviteRole)),
						Button(h, { size: "sm", tone: "accent", type: "submit" })
							.disabled(model.invite.trim() === "")
							.children("Invite"),
					),
			// said where it matters: by the field an invitation starts from
			runs && h.p.attrs(sx(part.formHint)).children(JOINED_CAN, " ", JOIN_WITHOUT_INVITE),
			model.error === null
				? null
				: h.p.attrs({ role: "alert", ...sx(part.empty) }).children(model.error),
			invited.length === 0 ? null : h.h3.attrs(sx(part.heading)).children("Invited"),
			invited.length === 0
				? null
				: h.div.attrs(sx(part.card, part.afterHeading)).children(
						invited.map((person) =>
							personRow(
								person,
								runs &&
									Button(h, { size: "sm", emphasis: "outline" })
										.attrs({ "aria-label": `Withdraw the invite for ${person.email}` })
										.on("click", MembersMessage.ClickedWithdraw({ email: person.email }))
										.children("Withdraw"),
								`${ROLE_NAMES[roleOf(person)]}, invited by ${inviterOf(person.invitedBy ?? null)}${person.invitedAt === null || person.invitedAt === undefined ? "" : ` ${ago(person.invitedAt, now)}`}`,
							),
						),
					),
			invited.length === 0
				? null
				: h.div
						.attrs(sx(part.note))
						.children(
							h.p.attrs(sx(part.noteText)).children(INVITE_NEXT),
							Button(h, { size: "sm", emphasis: "outline" })
								.on("click", MembersMessage.ClickedCopyInvite())
								.children("Copy invite link"),
						),
			// not the page's own name again: who is invited, then how many have joined
			h.h3
				.attrs(sx(part.heading))
				.children(members.length === 1 ? "1 person" : `${members.length} people`),
			mine === "owner" &&
				members.length > 1 &&
				!members.some((person) => person.email !== me?.email && roleOf(person) !== "member") &&
				h.p.attrs(sx(part.formHint)).children(ONLY_OWNERS),
			h.div.attrs(sx(part.card, part.afterHeading)).children(
				nothingRead(h.queries.directory)
					? NotLoaded(h, { key: "not-loaded", props: { what: "the people" } })
					: members.length === 0
						? h.p.attrs(sx(part.empty)).children("No one has joined yet.")
						: members.map((person) =>
								personRow(
									person,
									// an owner is removed by an owner
									person.email === me?.email ||
										!runs ||
										(roleOf(person) === "owner" && mine !== "owner")
										? null
										: Button(h, { size: "sm", emphasis: "outline" })
												.attrs({ "aria-label": `Remove ${person.name}` })
												.on("click", MembersMessage.ClickedRemove({ email: person.email }))
												.children("Remove"),
									[person.email, ...(person.email === me?.email ? ["you"] : [])].join(" · "),
								),
							),
			),
			lowering !== undefined &&
				ConfirmDialog(h, {
					key: "lower-member",
					open: true,
					title: `Make ${lowering.name} a viewer?`,
					description: LOWERED_SAYS,
					confirmLabel: "Make viewer",
					onCancel: MembersMessage.CanceledLowering(),
					onConfirm: MembersMessage.ConfirmedLowering(),
				}),
			ConfirmDialog(h, {
				key: "remove-member",
				open: removing !== undefined,
				title: `Remove ${removing?.name ?? "this member"}?`,
				description:
					"Their bots are disconnected, their issues are unassigned, their projects are left without a lead and the invitations they sent are withdrawn. The removal itself can't be undone: invite them again to bring them back. The changes it makes are yours in history, each to put back on its own.",
				...(stopping.length === 0
					? {}
					: {
							body: [
								h.p.attrs(sx(part.noteText)).children(stoppingWords(stopping)),
								PersonSelect(h, {
									id: "automations-to",
									label: "Ask to take them over",
									people: heirs,
									picked: model.heir ?? me?.email ?? "",
									onPick: (email) => MembersMessage.PickedHeir({ email }),
								}),
							],
						}),
				confirmLabel: "Remove",
				onCancel: MembersMessage.CanceledRemove(),
				onConfirm: MembersMessage.ConfirmedRemove(),
			}),
		)
	},
})

/** Everyone in the workspace, and those invited to it: invite, withdraw, remove. */
export const Members = MembersShown.pipe(Component.provide(CopyText.layer))
