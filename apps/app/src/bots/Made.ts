import { lookingOf, lookingSource } from "../Looking.ts"
import { Made, receiptsOf, madeIn } from "@kira/board/ChatMade"
import type { MadeAsked } from "@kira/board/ChatMade"
import type { CodeEvent } from "@kira/board/CodeFeed"
import * as stylex from "@stylexjs/stylex"
import { Schema } from "effect"
import { Command, UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import { lifeWords } from "../CodeRows.ts"
import { statusGlyph } from "../fields.ts"
import { statusLabel } from "../Issue.ts"
import { ahead } from "../Dates.ts"
import { nowOf, nowSource } from "../Now.ts"
import { failureText, GetMe, nameOf, People, peopleOf, prefixShown } from "../Kira.ts"
import {
	AppRoute,
	automationHref,
	codeSessionHref,
	designHref,
	docHref,
	botSettingsHref,
	hostedBotHref,
	issueHref,
	projectHref,
	whiteboardHref,
} from "../routes.ts"
import { UndoMade } from "../kira/ChatMade.ts"
import { capitalized, cronWords } from "../ScheduleWords.ts"
import { FrameIcon } from "../ui/uicontext/components/AppFrame.ts"
import type { FrameIconName } from "../ui/uicontext/components/AppFrame.ts"
import { Button } from "../ui/uicontext/components/Button.ts"
import { GlyphView } from "../ui/uicontext/components/Glyph.ts"
import { sx } from "../ui/uicontext/components/Sx.ts"
import { color, corner, font, space } from "../ui/uicontext/components/tokens.stylex.ts"
import { InlineNotice } from "../ui/uicontext/components/InlineNotice.ts"
import { CODE_TOOL, doorTool } from "./CallWords.ts"
import { localeSource } from "../ui/uicontext/components/Locale.ts"

// What a bot made or changed in kira, as cards under the calls that did it: the issue, the doc,
// the task, each as it is now, a link to it, and Undo where the change can be put back. The calls
// are known by what the door answered them; what is shown is the board's word, not the bot's.

/** Whether a call may change things: the door's tools that do, and the tool that runs a bot's code, which may call them. */
const mayChange = (tool: string): boolean => {
	const door = doorTool(tool)
	return door === "act" || door === "act_many" || CODE_TOOL.test(tool)
}
/** How many cards stand under one group of calls before the rest are asked for. */
export const CARDS_SHOWN = 5

const styles = stylex.create({
	list: {
		display: "flex",
		flexDirection: "column",
		gap: space.xs,
		margin: 0,
		padding: 0,
		listStyle: "none",
		minWidth: 0,
	},
	card: {
		display: "flex",
		alignItems: "center",
		gap: space.sm,
		minWidth: 0,
		minHeight: 40,
		paddingInline: space.md,
		paddingBlock: space.xs,
		boxSizing: "border-box",
		borderRadius: corner.card,
		borderWidth: 1,
		borderStyle: "solid",
		borderColor: color.line,
		backgroundColor: color.panel,
		fontSize: font.sm,
		color: color.muted,
	},
	link: {
		display: "flex",
		alignItems: "center",
		gap: space.sm,
		flexGrow: 1,
		minWidth: 0,
		color: "inherit",
		textDecoration: "none",
	},
	key: { flexShrink: 0, fontVariantNumeric: "tabular-nums" },
	title: {
		minWidth: 0,
		overflow: "hidden",
		textOverflow: "ellipsis",
		whiteSpace: "nowrap",
		color: color.fg,
		fontWeight: 500,
		textDecoration: { default: "none", ":hover": "underline" },
	},
	// on a narrow screen the title keeps the room, and what is beside it gives way
	detail: {
		flexShrink: 100,
		minWidth: 0,
		marginInlineStart: "auto",
		overflow: "hidden",
		textOverflow: "ellipsis",
		whiteSpace: "nowrap",
	},
	end: { flexShrink: 0 },
})

/**
 * What the door answered each call that may have changed something, by the call's own id. A result
 * names its call by the call's `toolId`, or by its id where the host gave none.
 */
export const doorAnswers = (events: ReadonlyArray<CodeEvent>): ReadonlyMap<string, string> => {
	const acts = new Map(
		events.flatMap((event) =>
			event.tool !== null && !event.type.endsWith("tool_result") && mayChange(event.tool)
				? [[event.toolId ?? event.id, event.id] as const]
				: [],
		),
	)
	return new Map(
		events.flatMap((event) => {
			const call =
				event.type.endsWith("tool_result") && !event.isError && event.toolId !== null
					? acts.get(event.toolId)
					: undefined
			return call === undefined ? [] : [[call, event.text] as const]
		}),
	)
}

/** What to ask the board of a chat's calls; undefined while they made nothing. */
export const askedOf = (answers: ReadonlyMap<string, string>): MadeAsked | undefined => {
	const asked = madeIn([...answers.values()])
	return asked.receipts.length +
		asked.automations.length +
		asked.tasks.length +
		asked.watches.length ===
		0
		? undefined
		: asked
}

/** Of all a chat made, what these calls did: each record once, with the lines they wrote on it. */
export const madeBy = (
	all: ReadonlyArray<Made>,
	answers: ReadonlyMap<string, string>,
	calls: ReadonlyArray<{ readonly id: string }>,
): ReadonlyArray<Made> => {
	const said = calls.flatMap((call) => answers.get(call.id) ?? [])
	if (said.length === 0) {
		return []
	}
	const receipts = said.flatMap(receiptsOf)
	const within = ({ seq }: { readonly seq: number }) =>
		receipts.some(({ from, to }) => seq >= from && seq <= to)
	const { automations, tasks, watches } = madeIn(said)
	return all.flatMap((made): ReadonlyArray<Made> => {
		if (made._tag === "Automation") {
			return automations.includes(made.glance.id) ? [made] : []
		}
		if (made._tag === "Task") {
			return tasks.includes(made.task.id) ? [made] : []
		}
		if (made._tag === "Watch") {
			return watches.includes(made.watch.id) ? [made] : []
		}
		if (made._tag === "Bot") {
			const lines = made.lines.filter(within)
			return lines.length === 0 ? [] : [{ ...made, lines }]
		}
		const lines = made.lines.filter(within)
		return lines.length === 0 ? [] : [{ ...made, lines }]
	})
}

/**
 * What can be done about a card's change: put back (the lines to undo, the newest first; a record
 * made here is archived by undoing its making alone), already put back, or neither.
 */
type PuttingBack =
	| { readonly _tag: "Can"; readonly seqs: ReadonlyArray<number> }
	| { readonly _tag: "Done" }
	| { readonly _tag: "Cannot" }

const puttingBack = (made: Made): PuttingBack => {
	// a coding session has run by now, and an automation, a task, or a watch keeps no history: each
	// is stopped on its own page
	if (
		made._tag === "Code" ||
		made._tag === "Automation" ||
		made._tag === "Task" ||
		made._tag === "Watch"
	) {
		return { _tag: "Cannot" }
	}
	const creation = made.lines.find((line) => line.created)
	if (creation !== undefined) {
		return creation.undone ? { _tag: "Done" } : { _tag: "Can", seqs: [creation.seq] }
	}
	const standing = made.lines.filter((line) => !line.undone).map((line) => line.seq)
	return standing.length === 0 ? { _tag: "Done" } : { _tag: "Can", seqs: standing.toReversed() }
}

const idOf = (made: Made): string =>
	made._tag === "Task"
		? made.task.id
		: made._tag === "Watch"
			? made.watch.id
			: made._tag === "Automation"
				? made.glance.id
				: made.id

/** What a card says of its record. */
interface Card {
	readonly icon: FrameIconName
	/** KIR-12, of an issue */
	readonly key: string | null
	readonly title: string
	readonly detail: string
	readonly href: string
}

/** What of a bot a line of its history changed, as its page says it. */
const BOT_FIELDS: ReadonlyMap<string, string> = new Map([
	["name", "name"],
	["emoji", "look"],
	["model", "model"],
	["effort", "thinking"],
	["backups", "backup models"],
	["mode", "what it asks before"],
	["engine", "where it runs"],
	["machine_folders", "folders on your computer"],
	["tools_off", "tools"],
	["sites", "websites"],
	["pictures", "making pictures"],
	["may_manage", "whether it sets up your other bots"],
	["instructions", "instructions"],
])

/** Those a bot's page itself shows; the rest are in its settings. */
const ON_ITS_PAGE: ReadonlySet<string> = new Set(["name", "emoji", "instructions"])

const listed = (words: ReadonlyArray<string>): string => {
	const each = [...new Set(words)]
	return each.length < 2
		? each.join("")
		: `${each.slice(0, -1).join(", ")} and ${each.at(-1) ?? ""}`
}

const archivedOr = (archived: boolean, words: string) => (archived ? "Archived" : words)

export const cardOf = (
	made: Made,
	known: {
		readonly prefix: string
		readonly nameOf: (email: string) => string
		readonly now: number | null
	},
): Card => {
	switch (made._tag) {
		case "Issue":
			return {
				icon: "check",
				key: `${known.prefix}-${made.number}`,
				title: made.title,
				detail: archivedOr(
					made.archived,
					`${statusLabel[made.status]}${made.assignee === null ? "" : ` · ${known.nameOf(made.assignee)}`}`,
				),
				href: issueHref(known.prefix, made),
			}
		case "Project":
			return {
				icon: "folder",
				key: null,
				title: made.title,
				detail: archivedOr(made.archived, "Project"),
				href: projectHref(made.id),
			}
		case "Doc":
			return {
				icon: "doc",
				key: null,
				title: made.title,
				detail: archivedOr(
					made.archived,
					made.kind === "design" ? "Design" : made.kind === "whiteboard" ? "Whiteboard" : "Doc",
				),
				href:
					made.kind === "design"
						? designHref(made.id)
						: made.kind === "whiteboard"
							? whiteboardHref(made.id)
							: docHref(made.id),
			}
		case "Code":
			return {
				icon: "terminal",
				key: null,
				title: made.title || "Session",
				detail: capitalized(lifeWords(made.life)),
				href: codeSessionHref(made.id),
			}
		case "Task":
			return {
				icon: "clock",
				key: null,
				title: made.task.prompt,
				detail: made.task.paused ? "Paused" : capitalized(cronWords(made.task.cron)),
				href: hostedBotHref(made.task.bot),
			}
		case "Automation":
			return {
				icon: "flow",
				key: null,
				title: made.title,
				detail: made.on
					? made.glance.trigger === "schedule"
						? // nothing said where the time has not been read yet: "· next" alone is broken
							made.glance.nextRunAt === null || known.now === null
							? "On a schedule"
							: `On a schedule · next ${ahead(made.glance.nextRunAt, known.now)}`
						: "On"
					: "Paused",
				href: automationHref(made.glance.id),
			}
		case "Bot":
			return {
				icon: "bot",
				key: null,
				title: made.name,
				detail: `Changed its ${listed(made.lines.map(({ field }) => BOT_FIELDS.get(field) ?? "settings"))}`,
				href: made.lines.every(({ field }) => ON_ITS_PAGE.has(field))
					? hostedBotHref(made.id)
					: botSettingsHref(made.id),
			}
		case "Skill":
			return {
				icon: "doc",
				key: null,
				title: made.name,
				detail: archivedOr(made.archived, made.saved ? "Skill" : "Skill, a draft to read"),
				href: AppRoute.BotsSkills.href(),
			}
		case "Watch":
			return {
				icon: "bell",
				key: null,
				title: made.watch.prompt,
				detail: made.watch.paused
					? "Paused"
					: made.watch.kind === "phrase"
						? `When someone says “${made.watch.phrase}”`
						: `When ${made.watch.phrase}`,
				href: hostedBotHref(made.watch.bot),
			}
	}
}

const MadeMessage = UiSchema.TaggedEnum({
	ClickedUndo: { id: Schema.String, seqs: Schema.Array(Schema.Int) },
	Settled: { reason: Schema.NullOr(Schema.String) },
	ClickedMore: {},
})

/** Putting a card's change back: not asked, on its way, or refused and why. */
const Undoing = Schema.Union([
	Schema.TaggedStruct("Idle", {}),
	Schema.TaggedStruct("Pending", { id: Schema.String }),
	Schema.TaggedStruct("Refused", { id: Schema.String, reason: Schema.String }),
])

/** The cards under one group of a bot's calls. */
export const MadeCards = Html.component({
	name: "BotMadeCards",
	props: Schema.Struct({ made: Schema.Array(Made) }),
	model: Schema.Struct({ undoing: Undoing, all: Schema.Boolean }),
	message: MadeMessage,
	reads: { looking: lookingSource, locale: localeSource, now: nowSource },
	queries: {
		me: { query: GetMe, args: () => ({}) },
		people: { query: People, args: () => ({}) },
	},
}).make({
	init: () => ({ undoing: { _tag: "Idle" }, all: false }),
	update: ($, message) =>
		MadeMessage.match(message, {
			ClickedUndo: ({ id, seqs }) =>
				// one at a time: a second press while one is on its way does nothing
				$.model.undoing._tag === "Pending"
					? $.model
					: $.evolve({ undoing: { _tag: "Pending", id } }).run(
							UndoMade.make({ seqs }).pipe(
								Command.match({
									onSuccess: () => MadeMessage.Settled({ reason: null }),
									onFailure: (failure) => MadeMessage.Settled({ reason: failureText(failure) }),
								}),
							),
						),
			Settled: ({ reason }) =>
				$.evolve({
					undoing:
						reason === null || $.model.undoing._tag !== "Pending"
							? { _tag: "Idle" }
							: { _tag: "Refused", id: $.model.undoing.id, reason },
				}),
			ClickedMore: () => $.evolve({ all: true }),
		}),
	view: (h, { undoing, all }) => {
		const people = peopleOf(h.queries.people)
		const known = {
			prefix: prefixShown(h.queries.me),
			nameOf: (email: string) => nameOf(people, email),
			now: nowOf(h),
		}
		const shown = all ? h.props.made : h.props.made.slice(0, CARDS_SHOWN)
		const more = h.props.made.length - shown.length
		return h.ul.attrs({ "aria-label": "Made in kira", ...sx(styles.list) }).children(
			shown.map((made) => {
				const id = idOf(made)
				const card = cardOf(made, known)
				const back = puttingBack(made)
				const glyph = made._tag === "Issue" ? statusGlyph(made.status) : undefined
				const name = card.key ?? card.title
				return h.li.key(id).children(
					h.div.attrs(sx(styles.card)).children(
						h.a
							.attrs({ href: card.href, ...sx(styles.link) })
							.children(
								glyph === undefined ? FrameIcon(h, card.icon) : GlyphView(h, glyph, 14),
								card.key !== null && h.span.attrs(sx(styles.key)).children(card.key),
								h.span.attrs(sx(styles.title)).children(card.title),
								h.span.attrs(sx(styles.detail)).children(card.detail),
							),
						back._tag === "Done" && h.span.attrs(sx(styles.end)).children("Undone"),
						back._tag === "Can" &&
							!lookingOf(h) &&
							Button(h, { size: "sm", emphasis: "ghost" })
								.disabled(undoing._tag === "Pending")
								.attrs({ "aria-label": `Undo what was done to ${name}` })
								.on("click", MadeMessage.ClickedUndo({ id, seqs: back.seqs }))
								.children("Undo"),
					),
					undoing._tag === "Refused" &&
						undoing.id === id &&
						InlineNotice(h, { tone: "danger", text: undoing.reason }),
				)
			}),
			more > 0 &&
				h.li
					.key(":more")
					.children(
						Button(h, { size: "sm", emphasis: "ghost" })
							.on("click", MadeMessage.ClickedMore())
							.children(`Show ${more} more`),
					),
		)
	},
})
