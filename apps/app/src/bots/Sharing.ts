import * as stylex from "@stylexjs/stylex"
import { Schema } from "effect"
import { UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import { sharingOf } from "@kira/board/HostedBots"
import type { Sharing } from "@kira/board/HostedBots"
import { Asked, askedAtRest, BUSY, ended, failureOf, IDLE, isBusy } from "../Asked.ts"
import { EditHostedBot, settledAs } from "../Kira.ts"
import { listed } from "../ScheduleWords.ts"
import { hostedBotHref } from "../routes.ts"
import { part as settings } from "../settings/parts.ts"
import { Button } from "../ui/uicontext/components/Button.ts"
import { Checkbox } from "../ui/uicontext/components/Checkbox.ts"
import { InlineNotice } from "../ui/uicontext/components/InlineNotice.ts"
import { SegmentedControl } from "../ui/uicontext/components/SegmentedControl.ts"
import { sx } from "../ui/uicontext/components/Sx.ts"
import { part } from "./parts.ts"

// Who may chat with a bot, for its person to choose: every member, some of them, or nobody else.
// What is picked waits for Save, so nobody loses the bot while a list is being made.

const Member = Schema.Struct({
	email: Schema.String,
	name: Schema.String,
	/** a viewer can chat with no bot: one is listed only where they were chosen before they became one */
	viewer: Schema.optional(Schema.Boolean),
})
type Member = typeof Member.Type

/** The members as sharing asks of them: a viewer can chat with no bot. */
export const memberOf = ({
	email,
	name,
	role,
}: {
	readonly email: string
	readonly name: string
	readonly role: string
}): Member => ({ email, name, ...(role === "viewer" ? { viewer: true } : {}) })

const Choice = Schema.Literals(["Everyone", "People", "Mine"])
type Choice = typeof Choice.Type

const Draft = Schema.Struct({ to: Choice, chosen: Schema.Array(Schema.String) })
type Draft = typeof Draft.Type

const SharingMessage = UiSchema.TaggedEnum({
	Picked: { to: Choice },
	Ticked: { person: Schema.String, on: Schema.Boolean },
	ClickedSave: {},
	ClickedCancel: {},
	Settled: { reason: Schema.NullOr(Schema.String) },
})

const styles = stylex.create({
	root: { display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 8 },
	people: { display: "flex", flexDirection: "column" },
	buttons: { display: "flex", gap: 8, alignItems: "center" },
})

const CHOICES: Readonly<Record<Choice, string>> = {
	Everyone: "Everyone",
	People: "Chosen people",
	Mine: "Only me",
}

/** Where a bot's page says what it is told, with its earlier versions. */
export const TOLD_AT = "bot-told"

/** What a bot asks its person again once it was shared, on their own computer; null where it does nothing there. */
const asksAgain = (files: boolean, programs: boolean): string | null =>
	files && programs
		? "On your computer it asks you before each file it changes, whatever you let it do before, and has no tool of its programs until you confirm them."
		: files
			? "On your computer it asks you before each file it changes, whatever you let it do before."
			: programs
				? "It has no tool of its programs on your computer until you confirm them."
				: null

/** What stands where the people to choose from would. */
const NOBODY = {
	None: "There is nobody else here to choose yet.",
	Loading: "Loading the people here…",
	Failed: "The people here could not be loaded. Look again in a moment.",
} as const

const nameIn = (members: ReadonlyArray<Member>, email: string): string =>
	members.find((each) => each.email === email)?.name ?? email

/** Who may chat with a bot, said to its person; `members` null while they are not read. */
export const usedByWords = (
	name: string,
	sharing: Sharing,
	members: ReadonlyArray<Member> | null,
): string => {
	switch (sharing._tag) {
		case "Everyone":
			return `Everyone in this workspace can chat with ${name}.`
		case "People": {
			if (members === null) {
				return `Only you and the people you chose can chat with ${name}.`
			}
			const able = sharing.people.filter(
				(email) => !members.some((each) => each.email === email && each.viewer === true),
			)
			return `Only ${listed(["you", ...able.map((each) => nameIn(members, each))])} can chat with ${name}.`
		}
		case "Mine":
			return `Only you can chat with ${name}.`
	}
}

/** What a bot goes without when others' words start it, said to its person. */
export const namedByOthersWords = (name: string): string =>
	`When someone else names ${name} in chat or gives it an issue, it works without your notes, your chats with it, the files it keeps and your own apps.`

const draftOf = (sharing: Sharing): Draft => ({
	to: sharing._tag,
	chosen: sharing._tag === "People" ? sharing.people : [],
})

/** Whether saving this would change nothing. */
const same = (one: Draft, other: Draft): boolean =>
	one.to === other.to &&
	(one.to !== "People" ||
		(one.chosen.length === other.chosen.length &&
			one.chosen.every((each) => other.chosen.includes(each))))

/** Who can chat with it now and could not once this is saved; null when nobody. */
const losing = (saved: Sharing, draft: Draft, members: ReadonlyArray<Member>): string | null => {
	if (saved._tag === "Mine" || draft.to === "Everyone") {
		return null
	}
	if (saved._tag === "Everyone") {
		return draft.to === "Mine" ? "Everyone else loses" : "Everyone you leave out loses"
	}
	const off = saved.people.filter((each) => draft.to === "Mine" || !draft.chosen.includes(each))
	return off.length === 0
		? null
		: `${listed(off.map((each) => nameIn(members, each)))} ${off.length === 1 ? "loses" : "lose"}`
}

export const BotSharing = Html.component({
	name: "BotSharing",
	props: Schema.Struct({
		bot: Schema.String,
		name: Schema.String,
		shared: Schema.Boolean,
		/** it runs on its person's own computer, where the board lets it be shared with nobody */
		onComputer: Schema.optional(Schema.Boolean),
		/** it has a folder on their computer where it may change files */
		writesFiles: Schema.optional(Schema.Boolean),
		/** a program of theirs has no tool until they confirm them */
		programsWait: Schema.optional(Schema.Boolean),
		people: Schema.Array(Schema.String),
		/** the members it may be shared with, and any it is shared with already */
		members: Schema.Array(Member),
		/** why `members` is empty, where they are not read */
		unread: Schema.optional(Schema.Literals(["Loading", "Failed"])),
	}),
	model: Schema.Struct({
		draft: Schema.NullOr(Draft),
		asked: Asked,
		/** its person stopped sharing it here: what that leaves is said until they share it again */
		stopped: Schema.Boolean,
	}),
	message: SharingMessage,
	restore: (model) => ({ ...model, asked: askedAtRest(model.asked) }),
}).make({
	init: () => ({ draft: null, asked: IDLE, stopped: false }),
	update: ($, message) => {
		const draft = $.model.draft ?? draftOf(sharingOf($.props))
		return SharingMessage.match(message, {
			Picked: ({ to }) => $.evolve({ draft: { ...draft, to }, asked: IDLE }),
			Ticked: ({ person, on }) => {
				const others = draft.chosen.filter((each) => each !== person)
				return $.evolve({
					draft: { ...draft, chosen: on ? [...others, person] : others },
					asked: IDLE,
				})
			},
			ClickedSave: () =>
				isBusy($.model.asked) || (draft.to === "People" && draft.chosen.length === 0)
					? $.model
					: $.evolve({ asked: BUSY }).run(
							EditHostedBot.make({
								id: $.props.bot,
								edit: {
									sharing:
										draft.to === "People"
											? { _tag: "People", people: draft.chosen }
											: { _tag: draft.to },
								},
							}).pipe(settledAs((reason) => SharingMessage.Settled({ reason }))),
						),
			ClickedCancel: () => $.evolve({ draft: null, asked: IDLE }),
			Settled: ({ reason }) =>
				reason === null
					? $.evolve({ draft: null, asked: IDLE, stopped: draft.to === "Mine" })
					: $.evolve({ asked: ended(reason) }),
		})
	},
	view: (h, model) => {
		const { name, members, unread, onComputer } = h.props
		const saved = sharingOf(h.props)
		const draft = model.draft ?? draftOf(saved)
		const busy = isBusy(model.asked)
		const failed = failureOf(model.asked)
		const lost = losing(saved, draft, members)
		const nobody = draft.to === "People" && draft.chosen.length === 0
		const again = asksAgain(h.props.writesFiles === true, h.props.programsWait === true)
		return h.div.attrs(sx(styles.root)).children(
			SegmentedControl(h, {
				label: `Who can chat with ${name}`,
				size: "sm",
				disabled: busy || onComputer === true,
				value: draft.to,
				options: Choice.literals.map((value) => ({ value, label: CHOICES[value] })),
				onChange: (value) =>
					SharingMessage.Picked({ to: Schema.is(Choice)(value) ? value : draft.to }),
			}),
			onComputer === true &&
				h.p
					.attrs(sx(part.hint))
					.children(
						"It runs on your own computer, where no teammate's words go. Run it on the agent service to share it.",
					),
			draft.to === "People" &&
				h.div
					.attrs({
						role: "group",
						"aria-label": `People who can chat with ${name}`,
						...sx(styles.people),
					})
					.children(
						members.length === 0
							? h.p.attrs(sx(part.hint)).children(NOBODY[unread ?? "None"])
							: members.map((each) =>
									Checkbox(h, {
										key: `share:${each.email}`,
										checked: draft.chosen.includes(each.email),
										disabled: busy,
										// two of one name are told apart by their address
										label: `${
											members.some(
												(other) => other.email !== each.email && other.name === each.name,
											)
												? `${each.name} (${each.email})`
												: each.name
										}${each.viewer === true ? ", a viewer: can't chat" : ""}`,
										onToggle: (on) => SharingMessage.Ticked({ person: each.email, on }),
									}),
								),
					),
			lost !== null &&
				!nobody &&
				h.p
					.attrs(sx(part.hint))
					.children(
						`${lost} ${name} at once. Their conversations with it are kept, and come back if you share it with them again.`,
					),
			!same(draftOf(saved), draft) &&
				h.div.attrs(sx(styles.buttons)).children(
					Button(h, { size: "sm" })
						.attrs({ disabled: busy || nobody ? "" : undefined })
						.on("click", SharingMessage.ClickedSave())
						.children("Save"),
					Button(h, { size: "sm", emphasis: "ghost" })
						.attrs({ disabled: busy ? "" : undefined })
						.on("click", SharingMessage.ClickedCancel())
						.children("Cancel"),
				),
			model.stopped &&
				saved._tag === "Mine" &&
				h.p.attrs({ role: "status", ...sx(part.hint) }).children(
					`${again === null ? "" : `${again} `}While ${name} was shared, others could change what it is told: `,
					h.a
						.attrs({
							href: `${hostedBotHref(h.props.bot)}#${TOLD_AT}`,
							...sx(settings.inlineLink),
						})
						.children("see its earlier versions"),
					".",
				),
			failed !== null && InlineNotice(h, { tone: "danger", text: failed }),
		)
	},
})
