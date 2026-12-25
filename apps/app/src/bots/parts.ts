import type { Html } from "effect/ui/html"
import * as stylex from "@stylexjs/stylex"
import { Option } from "effect"
import { AsyncResult } from "effect/reactivity"
import { modelChoices, modelLabel } from "../Code.ts"
import { HOST_UNREACHED } from "../CodeStart.ts"
import { CODE_STARTS } from "@kira/board/CodeStarts"
import { NotLoaded } from "../NotLoaded.ts"
import { FormField, Select } from "../ui/uicontext/components/FormControls.ts"
import { sx } from "../ui/uicontext/components/Sx.ts"
import { color, density, font, weight } from "../ui/uicontext/components/tokens.stylex.ts"
import { fullMoment } from "../Dates.ts"
import { plural } from "../Plural.ts"
import { stillOpen } from "../StillOpen.ts"

// What the Bots app's screens share: their look, and how they name a session.

/** What the bots' pages say when the agents' host is set up and did not answer: Code's words, and what it stops here. */
export const HOST_UNREACHABLE_BOTS = `${HOST_UNREACHED}, so your bots' chats and automations will not start until it can. Reload to try again.`

/**
 * What is true of a bot in a teammate's conversation, whatever its owner set: the code gives a
 * teammate's key no trust (Bots.ts, `admit`), so what the bot writes there is marked as from
 * outside.
 */
export const TEAMMATE_TRUST =
	"In a teammate's conversation the bot acts for that teammate, and what it writes is marked as from outside, whatever its owner set."

/** The name of a bot's person, as a teammate reads it. */
export const personOf = (
	people: ReadonlyArray<{ readonly email: string; readonly name: string }>,
	owner: string,
): string => people.find((one) => one.email === owner)?.name ?? "A teammate"

export const part = stylex.create({
	body: { paddingBlock: 16, paddingInline: 16 },
	lede: { margin: 0, marginBlockEnd: 16, fontSize: font.base, color: color.muted, lineHeight: 1.5 },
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
		fontSize: font.base,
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
		fontSize: font.base,
		color: color.faint,
	},
	label: { fontSize: font.base, fontWeight: 500, color: color.fg },
	hint: { fontSize: font.base, color: color.muted },
	empty: {
		margin: 0,
		paddingBlock: 24,
		textAlign: "center",
		fontSize: font.base,
		color: color.muted,
	},
	head: { display: "flex", alignItems: "center", gap: 12, marginBlockEnd: 16 },
	group: { marginBlockEnd: 20 },
	home: {
		display: "inline-block",
		marginBlockEnd: 6,
		fontSize: font.sm,
		fontWeight: 500,
		color: color.fg,
		textDecoration: { default: "none", ":hover": "underline" },
	},
	line: {
		display: "flex",
		alignItems: "center",
		gap: 8,
		minHeight: density.field,
		paddingInlineStart: 12,
		borderInlineStartWidth: 1,
		borderInlineStartStyle: "solid",
		borderInlineStartColor: color.line,
		fontSize: font.sm,
		color: color.muted,
	},
	lineText: { flexGrow: 1, minWidth: 0 },
	lineLink: { color: "inherit", textDecoration: { default: "none", ":hover": "underline" } },
	undone: { textDecoration: "line-through" },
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
	Option.isSome(stillOpen(result))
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
	/** a bot made here: it answers chats and runs automations itself */
	pausedHere:
		"Paused, it stops in the middle of a chat or a task, answers no chat, in kira or a chat app, and its automations wait. Once resumed, it goes on with what was stopped only when it is told to.",
	/** a connected app: it calls kira */
	pausedConnected: "Paused, its calls are refused until you resume it. It stays signed in.",
	mayWrite: "Off, it only reads and posts messages, and runs no automation.",
	trusted: "Off, what it writes is marked as from outside.",
	mayStartCode: `On, it starts coding sessions on your machine, and says more to those, without your approval while it is trusted, up to ${CODE_STARTS} a day.`,
} as const

/** A moment, as the page names it: "Dec 11, 9:00 AM". */
export const sinceText = fullMoment

/**
 * What a bot of yours may do, said under where kira first says it works as you: what the board
 * lets a bot do (a person's own commands are refused it, and Let it change things keeps it to
 * reading), and how its changes are recorded (its session, "<bot> for <you>").
 */
export const AS_YOU_MEANS =
	"It can do what you can in kira, as far as its switches allow, except what only a person does: invite or remove people, change bots, delete for good, or undo. Each change it makes is recorded as made by it for you, and can be undone."

export const changes = (n: number) => plural(n, "change")
