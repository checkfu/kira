import type { Session } from "@kira/board/Sessions"
import type { Faced } from "./Face.ts"
import type { Html } from "effect/ui/html"
import * as stylex from "@stylexjs/stylex"
import { Option } from "effect"
import { AsyncResult } from "effect/reactivity"
import { modelChoices, modelLabel } from "../Code.ts"
import { HOST_UNREACHED } from "../CodeStart.ts"
import { CODE_STARTS } from "@kira/board/DoorSchemas"
import type { Actor } from "../Issue.ts"
import { nameOf } from "../Kira.ts"
import { NotLoaded } from "../NotLoaded.ts"
import { FormField, Select } from "../ui/uicontext/components/FormControls.ts"
import { text } from "../text.stylex.ts"
import { sx } from "../ui/uicontext/components/Sx.ts"
import { color, density, font, weight } from "../ui/uicontext/components/tokens.stylex.ts"

// What the Bots app's screens share: their look, and how they name a session.

/** What the bots' pages say when the agents' host is set up and did not answer: Code's words, and what it stops here. */
export const HOST_UNREACHABLE_BOTS = `${HOST_UNREACHED}, so your bots' chats and tasks will not start until it can. Reload to try again.`

export const part = stylex.create({
	body: { paddingBlock: 16, paddingInline: 16 },
	lede: { margin: 0, marginBlockEnd: 16, fontSize: text.base, color: color.muted, lineHeight: 1.5 },
	list: { display: "flex", flexDirection: "column", margin: 0, padding: 0, listStyle: "none" },
	row: {
		display: "flex",
		alignItems: "center",
		gap: 12,
		paddingBlock: 10,
		paddingInline: 12,
		borderRadius: 8,
		color: color.fg,
		textDecoration: "none",
		backgroundColor: { default: "transparent", ":hover": color.hover },
		outline: { default: "none", ":focus-visible": `2px solid ${color.focusRing}` },
	},
	rowText: { display: "flex", flexDirection: "column", gap: 2, minWidth: 0, flexGrow: 1 },
	/**
	 * A row as an issue list's is (the kit's RecordList): one line, the theme's list-row height,
	 * its name, then a quiet note that takes only the room the name leaves and ends in an ellipsis.
	 */
	listRow: { minHeight: density.listRow, paddingBlock: 0, boxSizing: "border-box" },
	listName: {
		minWidth: 0,
		overflow: "hidden",
		textOverflow: "ellipsis",
		whiteSpace: "nowrap",
		fontSize: font.sm,
		fontWeight: weight.medium,
		color: color.fg,
	},
	listNote: {
		flexGrow: 1,
		flexShrink: 1,
		flexBasis: 0,
		minWidth: 0,
		overflow: "hidden",
		textOverflow: "ellipsis",
		whiteSpace: "nowrap",
		fontSize: font.sm,
		color: color.faint,
	},
	label: { fontSize: text.base, fontWeight: 500, color: color.fg },
	hint: { fontSize: text.base, color: color.muted },
	empty: {
		margin: 0,
		paddingBlock: 24,
		textAlign: "center",
		fontSize: text.base,
		color: color.muted,
	},
	head: { display: "flex", alignItems: "center", gap: 12, marginBlockEnd: 16 },
	group: { marginBlockEnd: 20 },
	home: {
		display: "inline-block",
		marginBlockEnd: 6,
		fontSize: text.base,
		fontWeight: 500,
		color: color.fg,
		textDecoration: { default: "none", ":hover": "underline" },
	},
	line: {
		display: "flex",
		alignItems: "center",
		gap: 8,
		minHeight: 32,
		paddingInlineStart: 12,
		borderInlineStartWidth: 1,
		borderInlineStartStyle: "solid",
		borderInlineStartColor: color.line,
		fontSize: text.base,
		color: color.muted,
	},
	lineText: { flexGrow: 1, minWidth: 0 },
	undone: { textDecoration: "line-through" },
	unreviewed: {
		width: 7,
		height: 7,
		borderRadius: 999,
		flexShrink: 0,
		backgroundColor: color.accent,
	},
})

/** A read that has not answered yet, or could not. */
export const loading = <M>(h: Html.H<M>, result: AsyncResult.AsyncResult<unknown, unknown>) =>
	AsyncResult.isFailure(result)
		? NotLoaded(h, { key: "bots-failed", props: { what: "this", page: true } })
		: h.p.attrs(sx(part.empty)).children("Loading…")

/**
 * A list's words while its read has not answered, or could not: null once it has, and only then
 * may the list say it is empty. "Nothing yet" beside a list still being read is not so.
 */
export const notRead = <M>(h: Html.H<M>, result: AsyncResult.AsyncResult<unknown, unknown>) =>
	Option.isSome(AsyncResult.value(result))
		? null
		: h.p
				.attrs(sx(part.hint))
				.children(
					AsyncResult.isFailure(result)
						? "This couldn't be read. Reload to try again."
						: "Reading…",
				)

interface ModelPickerOptions<M> {
	readonly id: string
	/** the model picked: "" is the host's first, the usual one */
	readonly picked: string
	/** the host's models, as it lists them */
	readonly models: ReadonlyArray<string>
	readonly disabled?: boolean
	readonly onPick: (value: string) => M
}

/**
 * The model a bot runs on, from the host's: where a bot is made, and on its page. The first is
 * the usual one, and is not listed a second time under its own name. One the host no longer
 * lists stays shown, by its name, while it is the one picked. Null where there would be one
 * choice only: nothing to pick.
 */
export const ModelPicker = <M>(h: Html.H<M>, options: ModelPickerOptions<M>) => {
	const choices = modelChoices(options.models)
	const picked = options.picked === choices[0]?.id ? "" : options.picked
	const gone = picked !== "" && !choices.some((choice) => choice.id === picked)
	if (choices.length + (gone ? 1 : 0) < 2) {
		return null
	}
	return FormField(h, { id: options.id, label: "Model" }, (attrs) =>
		Select(h, { size: "sm" })
			.attrs({ ...attrs, disabled: options.disabled === true ? "" : undefined })
			// the value, not only `selected`: once a person has picked, a browser shows what they
			// picked over the attribute, so a pick refused or undone would not show the true model
			.value(picked)
			.on("change", ({ value }) => options.onPick(value))
			.children(
				h.option
					.key("first")
					.attrs({ value: "", selected: picked === "" ? "" : undefined })
					.children(`${choices[0]?.name ?? ""} (the usual)`),
				choices.slice(1).map((choice) =>
					h.option
						.key(choice.id)
						.attrs({ value: choice.id, selected: picked === choice.id ? "" : undefined })
						.children(choice.name),
				),
				gone &&
					h.option.key(picked).attrs({ value: picked, selected: "" }).children(modelLabel(picked)),
			),
	)
}

/**
 * What each of a bot's switches does, said steadily under its label, as a row in Settings says
 * what it is: what the board does with it (the door refuses a paused bot's calls, the gate a
 * read-only one's changes; an untrusted one's writing is marked outside and its issues filed in
 * triage; a coding start waits for a yes unless allowed, trusted, and under the day's count).
 */
export const CHOICE_HINTS = {
	/** a bot made here: it answers chats and runs tasks itself */
	pausedHere: "Paused, it answers no chat, and its tasks and automations wait.",
	/** a connected app: it calls Kira */
	pausedConnected: "Paused, its calls are refused until you resume it. It stays signed in.",
	mayWrite: "Off, it only reads and posts messages, and runs no automation.",
	trusted: "Off, what it writes is marked as from outside, and its new issues go to triage.",
	mayStartCode: `On, it starts coding sessions on your machine without your approval while it is trusted, up to ${CODE_STARTS} a day.`,
} as const

/** A moment, as the page names it: "Dec 11, 9:00 AM". */
export const sinceText = (at: number) =>
	new Date(at).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" })

/** "Claude for Ada": the bot's app, and the person it acted for. */
export const sessionName = (
	session: Pick<Session, "client" | "for">,
	actors: ReadonlyArray<Actor>,
) => `${session.client ?? "A bot"} for ${nameOf(actors, session.for)}`

/**
 * How many changes, said: "86 changes: 84 kept, 2 undone", or "86 changes, all kept". Undone is
 * every one that no longer stands: put back, or itself an undo.
 */
export const countsOf = (session: Pick<Session, "changes" | "standing">) => {
	const undone = session.changes - session.standing
	return session.changes === 1
		? undone === 0
			? "1 change, kept"
			: "1 change, undone"
		: undone === 0
			? `${session.changes} changes, all kept`
			: session.standing === 0
				? `${session.changes} changes, all undone`
				: `${session.changes} changes: ${session.standing} kept, ${undone} undone`
}

/**
 * What a bot of yours may do, said under where Kira first says it works as you: what the board
 * lets a bot do (a person's own commands are refused it, and Let it change things keeps it to
 * reading), and how its changes are recorded (its session, "<bot> for <you>").
 */
export const AS_YOU_MEANS =
	"It can do what you can in Kira, as far as its switches allow, except what only a person does: invite or remove people, change bots, delete for good, or undo. Each change it makes is recorded as made by it for you, and listed under Sessions, where you can undo it."

export const changes = (n: number) => `${n} ${n === 1 ? "change" : "changes"}`

/**
 * A bot by its id, with what its face is drawn from: one of the reader's own or shared bots, with
 * the face its person chose; any other bot has the face fixed by its id.
 */
export const facedBot = (id: string, known: ReadonlyArray<Faced>): Faced =>
	known.find((each) => each.id === id) ?? { id, emoji: "" }
