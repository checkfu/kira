import { Schema } from "effect"
import { UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import * as stylex from "@stylexjs/stylex"
import type { Turn } from "./CodeRun.ts"
import { Button } from "./ui/uicontext/components/Button.ts"
import { CopyButton } from "./ui/uicontext/components/CopyButton.ts"
import { formatElapsed } from "./ui/uicontext/components/domain/Time.ts"
import { EmptyState } from "./ui/uicontext/components/EmptyState.ts"
import { Input } from "./ui/uicontext/components/FormControls.ts"
import { sx } from "./ui/uicontext/components/Sx.ts"
import { color, family, font, space } from "./ui/uicontext/components/tokens.stylex.ts"

// Every command a hosted session's agent ran, in the order it ran them: the command, how long it
// took, whether it failed, and its output folded under it. A record to read: a hosted session has
// no terminal to type in. Built from the same turns the conversation draws, so the two agree.

/** One command the agent ran. */
export const ShellEntry = Schema.Struct({
	/** the turn it ran in: the conversation scrolls to it */
	turn: Schema.String,
	id: Schema.String,
	command: Schema.String,
	failed: Schema.Boolean,
	/** it has not finished */
	running: Schema.Boolean,
	/** it has not started: its person has not said yes or no */
	waiting: Schema.Boolean,
	/** in milliseconds, when the host said */
	duration: Schema.NullOr(Schema.Finite),
	/** it never ran: its person said no, or it is held for their yes */
	notRun: Schema.Boolean,
	/** what it printed, "" when nothing; null when that was never received */
	output: Schema.NullOr(Schema.String),
})
export type ShellEntry = typeof ShellEntry.Type

/** The most of one command's output the panel draws: past it, the end is cut and says so. */
const OUTPUT_SHOWN = 20_000

/** Each command of the session's turns, in order. */
export const shellOf = (turns: ReadonlyArray<Turn>): ReadonlyArray<ShellEntry> =>
	turns.flatMap((turn) =>
		turn.items.flatMap((item) =>
			item._tag === "Tools"
				? item.calls
						.flatMap((call) => [call, ...(call.steps ?? [])])
						.flatMap((call) =>
							call.kind === "run"
								? [
										{
											turn: turn.id,
											id: call.id,
											command: call.target,
											failed: call.status === "failed",
											running: call.status === "running" || call.status === "queued",
											waiting: call.status === "waiting",
											duration: call.duration ?? null,
											notRun:
												call.status === "refused" ||
												call.status === "held" ||
												call.status === "skipped",
											output: call.output ?? null,
										},
									]
								: [],
						)
				: [],
		),
	)

/** The entries whose command or output holds the text (case does not matter), the failed ones alone if asked. */
export const shellFiltered = (
	entries: ReadonlyArray<ShellEntry>,
	text: string,
	failedOnly: boolean,
): ReadonlyArray<ShellEntry> => {
	const needle = text.trim().toLowerCase()
	return entries.filter(
		(entry) =>
			(!failedOnly || entry.failed) &&
			(needle === "" ||
				entry.command.toLowerCase().includes(needle) ||
				(entry.output ?? "").toLowerCase().includes(needle)),
	)
}

/** What the panel says over its list: what it is, and that nothing can be typed in it. */
const SHELL_NOTE =
	"Every command its agent ran, in order, with what each printed. This is a record: a session on the agents' host has no terminal to type in."

/** The same of a bot's conversation. */
const BOT_SHELL_NOTE =
	"Every command the bot ran in this conversation, in order, with what each printed. This is a record: a person can't type commands here."

/** Said in place of what a command printed, where nothing was received. */
const noOutputWords = (entry: Pick<ShellEntry, "notRun" | "running" | "waiting">): string =>
	entry.waiting
		? "It waits for a yes. What it prints is shown here once it runs."
		: entry.notRun
			? "It did not run, so it printed nothing."
			: entry.running
				? "It has not finished. What it prints is shown here when it does."
				: "What it printed was not received, so it can't be shown."

const styles = stylex.create({
	panel: { display: "flex", flexDirection: "column", gap: space.md, minWidth: 0 },
	note: { margin: 0, fontSize: font.sm, color: color.muted, lineHeight: 1.5 },
	tools: { display: "flex", gap: space.sm, alignItems: "center", flexWrap: "wrap" },
	grow: { flex: 1, minWidth: 140 },
	list: { listStyle: "none", margin: 0, padding: 0, display: "flex", flexDirection: "column" },
	entry: {
		display: "flex",
		flexDirection: "column",
		gap: space.xs,
		paddingBlock: space.sm,
		borderBlockEndWidth: 1,
		borderBlockEndStyle: "solid",
		borderBlockEndColor: color.line,
		minWidth: 0,
	},
	head: { display: "flex", alignItems: "baseline", gap: space.md, minWidth: 0 },
	command: {
		// each its own: a button's own "never shrinks" outranks the short form
		flexGrow: 1,
		flexShrink: 1,
		flexBasis: "auto",
		minWidth: 0,
		justifyContent: "flex-start",
		height: "auto",
		minHeight: 0,
		paddingInline: 0,
		paddingBlock: space.xs,
		textAlign: "start",
		whiteSpace: "pre-wrap",
		overflowWrap: "anywhere",
		fontFamily: family.mono,
		fontSize: font.sm,
		fontWeight: "inherit",
	},
	commandText: {
		minWidth: 0,
		whiteSpace: "pre-wrap",
		overflowWrap: "anywhere",
	},
	meta: { flexShrink: 0, fontSize: font.xs, color: color.muted },
	failed: { color: color.danger, fontWeight: 600 },
	actions: { display: "flex", gap: space.sm, alignItems: "center", flexWrap: "wrap" },
	output: {
		margin: 0,
		padding: space.md,
		overflow: "auto",
		fontFamily: family.mono,
		fontSize: font.sm,
		lineHeight: 1.5,
		whiteSpace: "pre-wrap",
		overflowWrap: "anywhere",
		borderWidth: 1,
		borderStyle: "solid",
		borderColor: color.line,
		borderRadius: 8,
		maxHeight: "40vh",
	},
})

/** What the panel tells the page: which turn to bring into view. */
const ShellEvents = UiSchema.TaggedEnum({ Jumped: { turn: Schema.String } })

const ShellMessage = UiSchema.TaggedEnum({
	TypedText: { text: Schema.String },
	ToggledFailed: {},
	ToggledOutput: { id: Schema.String },
	ClickedJump: { turn: Schema.String },
})

/** The Shell panel: the commands, a filter by text, Failed only, each command's output folded. */
export const ShellPanel = Html.component({
	name: "ShellPanel",
	props: Schema.Struct({
		entries: Schema.Array(ShellEntry),
		/** a bot's conversation rather than a coding session: only the words differ */
		bot: Schema.optionalKey(Schema.Boolean),
		/** the feed they are read from is not coming through: no entries then is not "none ran" */
		unread: Schema.optionalKey(Schema.Boolean),
	}),
	model: Schema.Struct({
		text: Schema.String,
		failedOnly: Schema.Boolean,
		/** the commands whose output is open, by id */
		open: Schema.Array(Schema.String),
	}),
	message: ShellMessage,
	events: ShellEvents,
}).make({
	init: () => ({ text: "", failedOnly: false, open: [] }),
	update: ($, message) =>
		ShellMessage.match(message, {
			TypedText: ({ text }) => $.evolve({ text }),
			ToggledFailed: () => $.evolve({ failedOnly: (on) => !on }),
			ToggledOutput: ({ id }) =>
				$.evolve({
					open: (open) => (open.includes(id) ? open.filter((each) => each !== id) : [...open, id]),
				}),
			ClickedJump: ({ turn }) => $.set($.model).emit(ShellEvents.Jumped({ turn })),
		}),
	view: (h, model) => {
		const shown = shellFiltered(h.props.entries, model.text, model.failedOnly)
		return h.section.attrs({ "aria-label": "Commands", ...sx(styles.panel) }).children(
			h.p.attrs(sx(styles.note)).children(h.props.bot === true ? BOT_SHELL_NOTE : SHELL_NOTE),
			h.props.unread === true &&
				h.props.entries.length > 0 &&
				h.p
					.attrs({ role: "status", ...sx(styles.note) })
					.children("The feed is not coming through just now, so newer commands may be missing."),
			h.div.attrs(sx(styles.tools)).children(
				Input(h, { size: "sm", style: styles.grow })
					.attrs({
						type: "search",
						"aria-label": "Filter the commands",
						placeholder: "Filter by command or output",
						autocomplete: "off",
						spellcheck: "false",
					})
					.value(model.text)
					.on("input", ({ value }) => ShellMessage.TypedText({ text: value })),
				Button(h, { size: "sm", emphasis: model.failedOnly ? "outline" : "ghost" })
					.attrs({ "aria-pressed": model.failedOnly ? "true" : "false" })
					.on("click", ShellMessage.ToggledFailed())
					.children("Failed only"),
			),
			h.props.entries.length === 0 && h.props.unread === true
				? EmptyState(h, {
						title: "Couldn't read what it ran",
						hint: "The feed is not coming through just now, so its commands can't be listed. They come back when it does.",
						density: "compact",
					})
				: h.props.entries.length === 0
					? EmptyState(h, {
							title: "No commands yet",
							hint:
								h.props.bot === true
									? "When the bot runs a command, it is listed here with what it printed."
									: "When its agent runs a command, it is listed here with what it printed.",
							density: "compact",
						})
					: shown.length === 0
						? EmptyState(h, {
								title: "No commands like that",
								hint: model.failedOnly
									? "None of the failed ones match: turn off Failed only, or change the filter."
									: "Change the filter to see the rest.",
								density: "compact",
							})
						: h.ol.attrs({ "aria-label": "Commands", ...sx(styles.list) }).children(
								shown.map((entry) => {
									const open = model.open.includes(entry.id)
									return h.li
										.key(entry.id)
										.attrs(sx(styles.entry))
										.children(
											h.div.attrs(sx(styles.head)).children(
												Button(h, { size: "sm", emphasis: "ghost", style: styles.command })
													.attrs({
														"aria-expanded": open ? "true" : "false",
														"aria-label": `${entry.command}${entry.failed ? ", failed" : ""}`,
													})
													.on("click", ShellMessage.ToggledOutput({ id: entry.id }))
													// its own words, whole: a button's plain text would be cut to one line
													.children(h.span.attrs(sx(styles.commandText)).children(entry.command)),
												entry.failed &&
													h.span.attrs(sx(styles.meta, styles.failed)).children("failed"),
												entry.running && h.span.attrs(sx(styles.meta)).children("running"),
												entry.waiting &&
													h.span.attrs(sx(styles.meta)).children("waits for approval"),
												entry.notRun && h.span.attrs(sx(styles.meta)).children("did not run"),
												entry.duration !== null &&
													h.span.attrs(sx(styles.meta)).children(formatElapsed(entry.duration)),
											),
											h.div.attrs(sx(styles.actions)).children(
												Button(h, { size: "sm", emphasis: "ghost" })
													.attrs({ "aria-label": `Show where it ran: ${entry.command}` })
													.on("click", ShellMessage.ClickedJump({ turn: entry.turn }))
													.children("Show in the conversation"),
												CopyButton(h, {
													key: `copy:${entry.id}`,
													props: {
														value: entry.command,
														label: "Copy the command",
														accessibleName: `Copy the command: ${entry.command}`,
														emphasis: "quiet",
													},
												}),
											),
											open &&
												(entry.output === null || entry.output === ""
													? h.p
															.attrs(sx(styles.note))
															.children(
																entry.output === null
																	? noOutputWords(entry)
																	: "It printed nothing.",
															)
													: h.div.attrs(sx(styles.panel)).children(
															h.pre
																.attrs({
																	tabindex: "0",
																	"aria-label": `What it printed: ${entry.command}`,
																	...sx(styles.output),
																})
																.children(
																	entry.output.length > OUTPUT_SHOWN
																		? `${entry.output.slice(0, OUTPUT_SHOWN)}\n… ${entry.output.length - OUTPUT_SHOWN} more characters are cut`
																		: entry.output,
																),
															CopyButton(h, {
																key: `copy-out:${entry.id}`,
																props: {
																	value: entry.output,
																	label: "Copy the output",
																	accessibleName: `Copy what it printed: ${entry.command}`,
																	emphasis: "quiet",
																},
															}),
														)),
										)
								}),
							),
		)
	},
})
