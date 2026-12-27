import { hasRole, Role } from "@kira/board/People"
import { Command, Component, UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import { Option, Schema } from "effect"
import { CopyText } from "../Clipboard.ts"
import { ago, DAY, fullDay } from "../Dates.ts"
import { PersonSelect } from "../AutomationHandOver.ts"
import {
	AutomationsOf,
	failureText,
	GetMe,
	InvitePerson,
	nameOf,
	People,
	peopleOf,
	EndSignIns,
	RemovePerson,
	SetPersonRole,
	WithdrawInvite,
	nothingRead,
} from "../Kira.ts"
import { NotLoaded } from "../NotLoaded.ts"
import { nowOf, nowSource } from "../Now.ts"
import { PublicLinksOf } from "../PublicLinks.ts"
import { AppRoute, changesSinceHref } from "../routes.ts"
import { Button, ButtonLink } from "../ui/uicontext/components/Button.ts"
import { ConfirmDialog } from "../ui/uicontext/components/Dialog.ts"
import { Input, Select } from "../ui/uicontext/components/FormControls.ts"
import { Avatar } from "../ui/uicontext/components/Glyph.ts"
import { localeSource } from "../ui/uicontext/components/locale/key.ts"
import { countLabel, labels as wordsOf } from "../ui/uicontext/components/locale/labels.ts"
import type { LabelSource } from "../ui/uicontext/components/locale/labels.ts"
import { sx } from "../ui/uicontext/components/Sx.ts"
import { showToast, ToastProvider } from "../ui/uicontext/components/Toast.ts"
import { membersLabels } from "./locale/en/members.ts"
import { header, part } from "./parts.ts"
import { stillOpen } from "../StillOpen.ts"

const { t: say } = wordsOf(membersLabels)

const MembersMessage = UiSchema.TaggedEnum({
	TypedInvite: { email: Schema.String },
	PickedInviteRole: { role: Role },
	SubmittedInvite: {},
	InviteSettled: { email: Schema.String, role: Role, reason: Schema.NullOr(Schema.String) },
	ClickedWithdraw: { email: Schema.String },
	PickedRole: { email: Schema.String, role: Role },
	CanceledLowering: {},
	ConfirmedLowering: {},
	ClickedRemove: { email: Schema.String },
	/** who is asked to take over the automations that run as the one being removed */
	PickedHeir: { email: Schema.String },
	CanceledRemove: {},
	ConfirmedRemove: {},
	ClickedEndSignIns: { email: Schema.String },
	CanceledEndSignIns: {},
	ConfirmedEndSignIns: {},
	PeopleChanged: { reason: Schema.NullOr(Schema.String) },
	ClickedCopyInvite: {},
	CopySettled: { title: Schema.String, copied: Schema.Boolean },
})
type MembersMessage = typeof MembersMessage.Type

/** A refused invitation, said for this screen: an address that's already a member reads as that. */
const inviteRefusal = (from: LabelSource, failure: Parameters<typeof failureText>[0]) =>
	failure._tag === "Refused" && failure.tag === "NameTaken"
		? say(from, "settings.members.already")
		: failureText(failure)

const ROLE_NAMES = {
	viewer: "settings.members.viewer",
	member: "settings.members.member",
	admin: "settings.members.admin",
	owner: "settings.members.owner",
} as const satisfies Record<Role, string>

/** What stops when someone is removed, by name: the automations that act as them. */
const stoppingWords = (
	from: LabelSource,
	automations: ReadonlyArray<{ readonly title: string }>,
): string => {
	const titles = automations.map(({ title }) => title).join(", ")
	return automations.length === 1
		? say(from, "settings.members.stopsOne", { title: titles })
		: say(from, "settings.members.stops", { count: automations.length, titles })
}

/** What a confirmation says under its question, where there is anything. */
const bodyOf = <C>(said: ReadonlyArray<C>) => (said.length === 0 ? {} : { body: said })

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
		/** who left, whose bots' sign-ins a confirmation asks to delete */
		ending: Schema.NullOr(Schema.String),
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
		// those a member made stay open
		links: { query: PublicLinksOf, args: () => ({}) },
	},
}).make({
	init: () => ({
		invite: "",
		inviteRole: "member" as const,
		removing: null,
		lowering: null,
		ending: null,
		heir: null,
		error: null,
	}),
	update: ($, message) => {
		const changed = Command.match({
			onSuccess: () => MembersMessage.PeopleChanged({ reason: null }),
			onFailure: (failure: Parameters<typeof failureText>[0]) =>
				MembersMessage.PeopleChanged({ reason: failureText(failure) }),
		})
		return MembersMessage.match(message, {
			TypedInvite: ({ email }) => $.evolve({ invite: email }),
			PickedInviteRole: ({ role }) => $.evolve({ inviteRole: role }),
			SubmittedInvite: () => {
				const { invite, inviteRole } = $.model
				const email = invite.trim()
				if (email === "") {
					return $.model
				}
				const settled = (reason: string | null) =>
					MembersMessage.InviteSettled({ email: invite, role: inviteRole, reason })
				return $.evolve({ error: null }).run(
					InvitePerson.make({ email, role: inviteRole }).pipe(
						Command.match({
							onSuccess: () => settled(null),
							onFailure: (failure) => settled(inviteRefusal($, failure)),
						}),
					),
				)
			},
			InviteSettled: ({ email, role, reason }) => {
				const same = $.model.invite === email && $.model.inviteRole === role
				if (reason !== null) {
					return $.evolve({ error: same ? reason : `${email.trim()} · ${reason}` })
				}
				return same ? $.evolve({ invite: "", inviteRole: "member" }) : $.model
			},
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
			ClickedEndSignIns: ({ email }) => $.evolve({ ending: email, error: null }),
			CanceledEndSignIns: () => $.evolve({ ending: null }),
			ConfirmedEndSignIns: () =>
				$.model.ending === null
					? $.model
					: $.evolve({ ending: null }).run(
							EndSignIns.make({ email: $.model.ending }).pipe(changed),
						),
			PeopleChanged: ({ reason }) => $.evolve({ error: reason }),
			// the workspace's own address: where an invited person signs in
			ClickedCopyInvite: () =>
				$.run(CopyText.make({ text: "/", title: say($, "settings.members.copied"), here: true })),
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
		const me = Option.getOrUndefined(stillOpen(h.queries.me))
		const everyone = peopleOf(h.queries.directory)
		const members = everyone.filter((person) => person.state === "active")
		const mine = members.find((person) => person.email === me?.email)?.role ?? "member"
		const runs = hasRole(mine, "admin")
		const invited = everyone.filter((person) => person.state === "invited")
		const inviterOf = (email: string | null) =>
			email === null ? say(h, "settings.members.someone") : nameOf(everyone, email)
		/** Under someone invited: what they will be, by whom, and when where that is known. */
		const inviteWords = (person: (typeof everyone)[number]) => {
			const role = say(h, ROLE_NAMES[roleOf(person)])
			const name = inviterOf(person.invitedBy ?? null)
			return person.invitedAt === null || person.invitedAt === undefined
				? say(h, "settings.members.invitedBy", { role, name })
				: say(h, "settings.members.invitedByWhen", {
						role,
						name,
						when: ago(person.invitedAt, now),
					})
		}
		const removing = everyone.find((person) => person.email === model.removing)
		const lowering = everyone.find((person) => person.email === model.lowering)
		const ending = everyone.find((person) => person.email === model.ending)
		const left = everyone.flatMap((person) =>
			person.signInsUntil === undefined ? [] : [{ person, until: person.signInsUntil }],
		)
		// an owner makes an owner, an admin the rest
		const givable = Role.literals.filter((role) => role !== "owner" || mine === "owner")
		const stopping = Option.getOrElse(stillOpen(h.queries.automations), () => []).filter(
			(each) =>
				each.on &&
				removing !== undefined &&
				each.turnedOnBy?.toLowerCase() === removing.email.toLowerCase(),
		)
		/** What is said of the public links someone made, before they are removed or made a viewer. */
		const linksOf = (email: string) => {
			const listed = Option.getOrUndefined(stillOpen(h.queries.links))
			// with links turned off none opens
			const count =
				listed === undefined
					? undefined
					: listed.on
						? listed.links.filter((each) => each.madeBy.toLowerCase() === email.toLowerCase())
								.length
						: 0
			return count === 0
				? []
				: [
						h.p.attrs(sx(part.noteText)).children(
							`${
								count === undefined
									? say(h, "settings.members.linksSome")
									: count === 1
										? say(h, "settings.members.linksOne")
										: say(h, "settings.members.links", { count })
							} `,
							h.a
								.attrs({
									href: AppRoute.SettingsSection.href({ params: { section: "workspace" } }),
									...sx(part.inlineLink),
								})
								.children(say(h, "settings.members.linksWhere")),
							".",
						),
					]
		}
		const heirs = members.filter((person) => person.email !== removing?.email)
		const roleOf = (person: (typeof everyone)[number]) => person.role ?? "member"
		const roleOptions = (picked: Role) =>
			givable.map((role) =>
				h.option
					.key(role)
					.attrs({ value: role, selected: role === picked ? "" : undefined })
					.children(say(h, ROLE_NAMES[role])),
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
									title: say(h, "settings.members.changesNamed", { name: person.name }),
								})
								.children(say(h, "settings.members.changes")),
						person.state === "active" && roleMenu(person),
						end,
					),
				)
		/** What someone may be made, by the reader: an owner makes and lowers an owner, an admin the rest. */
		const roleMenu = (person: (typeof everyone)[number]) =>
			!runs || (roleOf(person) === "owner" && mine !== "owner")
				? h.span.attrs(sx(part.hint)).children(say(h, ROLE_NAMES[roleOf(person)]))
				: Select(h, { size: "sm" })
						.attrs({ "aria-label": say(h, "settings.members.roleOf", { name: person.name }) })
						.value(roleOf(person))
						.on("change", ({ value }) =>
							MembersMessage.PickedRole({
								email: person.email,
								role: Schema.is(Role)(value) ? value : "member",
							}),
						)
						.children(roleOptions(roleOf(person)))
		return h.div.attrs(sx(part.section)).children(
			...header(
				h,
				say(h, "settings.members.title"),
				say(h, runs ? "settings.members.lede" : "settings.members.ledeLooking"),
			),
			// the board checks an address and says why in the page's words: the browser's own bubble
			// is not this page's look, and says less
			runs &&
				h.form
					.attrs({
						"aria-label": say(h, "settings.members.inviteSomeone"),
						novalidate: "",
						...sx(part.inviteForm),
					})
					.on("submit", MembersMessage.SubmittedInvite(), { preventDefault: true })
					.children(
						Input(h, { size: "sm" })
							.attrs({
								type: "email",
								"aria-label": say(h, "settings.members.email"),
								placeholder: "name@example.com",
								autocomplete: "off",
							})
							.value(model.invite)
							.on("input", ({ value }) => MembersMessage.TypedInvite({ email: value })),
						Select(h, { size: "sm" })
							.attrs({ "aria-label": say(h, "settings.members.inviteRole") })
							.value(model.inviteRole)
							.on("change", ({ value }) =>
								MembersMessage.PickedInviteRole({
									role: Schema.is(Role)(value) ? value : "member",
								}),
							)
							.children(roleOptions(model.inviteRole)),
						Button(h, { size: "sm", tone: "accent", type: "submit" })
							.disabled(model.invite.trim() === "")
							.children(say(h, "settings.members.invite")),
					),
			// said where it matters: by the field an invitation starts from
			runs &&
				h.p
					.attrs(sx(part.formHint))
					.children(say(h, "settings.members.roles"), " ", say(h, "settings.members.whoNeeds")),
			model.error === null
				? null
				: h.p.attrs({ role: "alert", ...sx(part.empty) }).children(model.error),
			invited.length === 0
				? null
				: h.h3.attrs(sx(part.heading)).children(say(h, "settings.members.invited")),
			invited.length === 0
				? null
				: h.div.attrs(sx(part.card, part.afterHeading)).children(
						invited.map((person) =>
							personRow(
								person,
								runs &&
									Button(h, { size: "sm", emphasis: "outline" })
										.attrs({
											"aria-label": say(h, "settings.members.withdrawNamed", {
												email: person.email,
											}),
										})
										.on("click", MembersMessage.ClickedWithdraw({ email: person.email }))
										.children(say(h, "settings.members.withdraw")),
								inviteWords(person),
							),
						),
					),
			invited.length === 0
				? null
				: h.div
						.attrs(sx(part.note))
						.children(
							h.p.attrs(sx(part.noteText)).children(say(h, "settings.members.inviteNext")),
							Button(h, { size: "sm", emphasis: "outline" })
								.on("click", MembersMessage.ClickedCopyInvite())
								.children(say(h, "settings.members.copy")),
						),
			// not the page's own name again: who is invited, then how many have joined
			h.h3.attrs(sx(part.heading)).children(countLabel(h, members.length, "person")),
			mine === "owner" &&
				members.length > 1 &&
				!members.some(
					(person) => person.email !== me?.email && ["owner", "admin"].includes(roleOf(person)),
				) &&
				h.p.attrs(sx(part.formHint)).children(say(h, "settings.members.onlyOwners")),
			h.div.attrs(sx(part.card, part.afterHeading)).children(
				nothingRead(h.queries.directory)
					? NotLoaded(h, { key: "not-loaded", props: { what: say(h, "settings.members.what") } })
					: members.length === 0
						? h.p.attrs(sx(part.empty)).children(say(h, "settings.members.empty"))
						: members.map((person) =>
								personRow(
									person,
									// an owner is removed by an owner
									person.email === me?.email ||
										!runs ||
										(roleOf(person) === "owner" && mine !== "owner")
										? null
										: Button(h, { size: "sm", emphasis: "outline" })
												.attrs({
													"aria-label": say(h, "settings.members.removeNamed", {
														name: person.name,
													}),
												})
												.on("click", MembersMessage.ClickedRemove({ email: person.email }))
												.children(say(h, "settings.members.remove")),
									[
										person.email,
										...(person.email === me?.email ? [say(h, "settings.members.you")] : []),
									].join(" · "),
								),
							),
			),
			runs &&
				left.length > 0 &&
				h.h3.attrs(sx(part.heading)).children(say(h, "settings.members.left")),
			runs &&
				left.length > 0 &&
				h.div.attrs(sx(part.card, part.afterHeading)).children(
					left.map(({ person, until }) =>
						personRow(
							person,
							Button(h, { size: "sm", emphasis: "outline" })
								.attrs({
									"aria-label": say(h, "settings.members.endSignInsNamed", { name: person.name }),
								})
								.on("click", MembersMessage.ClickedEndSignIns({ email: person.email }))
								.children(say(h, "settings.members.endSignIns")),
							say(h, "settings.members.signInsUntil", { when: fullDay(until) }),
						),
					),
				),
			ending !== undefined &&
				ConfirmDialog(h, {
					key: "end-sign-ins",
					open: true,
					title: say(h, "settings.members.endSignInsAsk", { name: ending.name }),
					description: say(h, "settings.members.endSignInsHint", { name: ending.name }),
					confirmLabel: say(h, "settings.members.endSignIns"),
					onCancel: MembersMessage.CanceledEndSignIns(),
					onConfirm: MembersMessage.ConfirmedEndSignIns(),
				}),
			lowering !== undefined &&
				ConfirmDialog(h, {
					key: "lower-member",
					open: true,
					title: say(h, "settings.members.lower", { name: lowering.name }),
					description: say(h, "settings.members.lowerHint"),
					...bodyOf(linksOf(lowering.email)),
					confirmLabel: say(h, "settings.members.makeViewer"),
					onCancel: MembersMessage.CanceledLowering(),
					onConfirm: MembersMessage.ConfirmedLowering(),
				}),
			ConfirmDialog(h, {
				key: "remove-member",
				open: removing !== undefined,
				title:
					removing === undefined
						? say(h, "settings.members.removeAsk")
						: say(h, "settings.members.removeAskNamed", { name: removing.name }),
				description: say(h, "settings.members.removeHint"),
				...bodyOf([
					...(removing === undefined ? [] : linksOf(removing.email)),
					...(stopping.length === 0
						? []
						: [
								h.p.attrs(sx(part.noteText)).children(stoppingWords(h, stopping)),
								PersonSelect(h, {
									id: "automations-to",
									label: say(h, "settings.members.heir"),
									people: heirs,
									picked: model.heir ?? me?.email ?? "",
									onPick: (email) => MembersMessage.PickedHeir({ email }),
								}),
							]),
				]),
				confirmLabel: say(h, "settings.members.remove"),
				onCancel: MembersMessage.CanceledRemove(),
				onConfirm: MembersMessage.ConfirmedRemove(),
			}),
		)
	},
})

/** Everyone in the workspace, and those invited to it: invite, withdraw, remove. */
export const Members = MembersShown.pipe(Component.provide(CopyText.layer))
