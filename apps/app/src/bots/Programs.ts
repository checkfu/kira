import type { BotProgram } from "@kira/board/BotPrograms"
import { isSameTool, ServerTools } from "@kira/board/ToolServers"
import type { ServerTool } from "@kira/board/ToolServers"
import * as stylex from "@stylexjs/stylex"
import { Option, Record, Schema } from "effect"
import { UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import {
	AddBotProgram,
	BotProgramsOf,
	CheckBotProgram,
	ConfirmBotProgram,
	Machines,
	RemoveBotProgram,
	settledAs,
} from "../Kira.ts"
import { programFields, programFrom, TypedProgram } from "../ProgramFields.ts"
import { stillOpen } from "../StillOpen.ts"
import { Button } from "../ui/uicontext/components/Button.ts"
import { Checkbox } from "../ui/uicontext/components/Checkbox.ts"
import { InlineNotice } from "../ui/uicontext/components/InlineNotice.ts"
import { sx } from "../ui/uicontext/components/Sx.ts"
import { color, family, font, space } from "../ui/uicontext/components/tokens.stylex.ts"
import { part } from "./parts.ts"

// The programs a person gives a bot of theirs that runs on their machine (Engine.ts), for its tools:
// on its page beside the apps it takes (BotConnections.ts).
// One is added here and allowed there, at that machine; then it is checked, which starts it and lists
// its tools, and its person says which of them the bot has.

const EMPTY: TypedProgram = { name: "", command: "", args: "", values: "" }
const Draft = Schema.Struct({ machine: Schema.String, fields: TypedProgram })

const styles = stylex.create({
	box: { display: "flex", flexDirection: "column", gap: space.md, minWidth: 0 },
	title: { margin: 0, fontSize: font.base, fontWeight: 500, color: color.fg },
	list: { listStyle: "none", margin: 0, padding: 0, display: "grid", gap: space.lg },
	row: { display: "flex", flexDirection: "column", gap: space.xs, minWidth: 0 },
	line: { display: "flex", alignItems: "center", flexWrap: "wrap", gap: space.sm, minWidth: 0 },
	name: { flexGrow: 1, fontSize: font.base, color: color.fg, overflowWrap: "anywhere" },
	code: {
		fontFamily: family.mono,
		fontSize: font.sm,
		color: color.muted,
		overflowWrap: "anywhere",
	},
	words: { margin: 0, overflowWrap: "anywhere" },
	form: { display: "flex", flexDirection: "column", gap: space.md },
})

/** How a program stands, for its person: what to do next, or what the bot has of it. */
const standsOf = ({ why, found, tools }: BotProgram, machine: string, online: boolean): string => {
	if (!online) {
		return `${machine} is away, so it can't be used or checked now.`
	}
	if (why !== null) {
		return tools.length === 0 ? why : `${why} The bot may have to go without it until then.`
	}
	if (found !== null) {
		return tools.length === 0
			? "It lists these tools. Read them and tick the ones the bot may have."
			: "It lists these tools now. The ones you confirmed are ticked. A tool whose words changed since is not, and the bot goes without it until you tick it."
	}
	return tools.length === 0
		? `Run \`bun connector setup\` on ${machine}, read what it would run, and type yes. Then check it here.`
		: `The bot has ${tools.map(({ name }) => name).join(", ")}. Check it again to see all its tools or to change this.`
}

/** A tool its program lists, as its person reads it: and that they confirmed it in other words, if they did. */
const labelOf = (
	{ name, description }: ServerTool,
	confirmed: ReadonlyArray<ServerTool>,
): string => {
	const changed = confirmed.some((had) => had.name === name && had.description !== description)
	return `${name}${changed ? " (changed since you confirmed it)" : ""}${description === "" ? "" : `: ${description}`}`
}

const keyOf = (tool: ServerTool) => JSON.stringify([tool.name, tool.description])

const Message = UiSchema.TaggedEnum({
	ClickedAdd: {},
	Typed: { draft: Draft },
	Submitted: {},
	Canceled: {},
	Added: { reason: Schema.NullOr(Schema.String) },
	ClickedCheck: { id: Schema.String },
	ClickedRemove: { id: Schema.String },
	Chose: { id: Schema.String, tool: Schema.String, on: Schema.Boolean },
	ClickedConfirm: { id: Schema.String, tools: ServerTools },
	Settled: { reason: Schema.NullOr(Schema.String) },
})

export const BotPrograms = Html.component({
	name: "BotPrograms",
	props: Schema.Struct({
		bot: Schema.String,
		/** the machine it runs on */
		machine: Schema.String,
	}),
	model: Schema.Struct({
		draft: Schema.NullOr(Draft),
		/** the program something is being done to, or "" for one being added */
		busy: Schema.NullOr(Schema.String),
		/**
		 * the tools their person ticked or unticked here, by program, name and words. Before that only
		 * one they confirmed in these very words is ticked
		 */
		chosen: Schema.Record(Schema.String, Schema.Record(Schema.String, Schema.Boolean)),
		error: Schema.NullOr(Schema.String),
	}),
	message: Message,
	restore: (model) => ({ ...model, busy: null, chosen: {} }),
	queries: {
		programs: { query: BotProgramsOf, args: ({ props }) => ({ bot: props.bot }) },
		machines: { query: Machines, args: () => ({}) },
	},
}).make({
	init: () => ({ draft: null, busy: null, chosen: {}, error: null }),
	update: ($, message) =>
		Message.match(message, {
			ClickedAdd: () =>
				$.evolve({ draft: { machine: $.props.machine, fields: EMPTY }, error: null }),
			Typed: ({ draft }) => $.evolve({ draft }),
			Canceled: () => $.evolve({ draft: null, error: null }),
			Submitted: () => {
				const { draft, busy } = $.model
				if (draft === null || draft.machine !== $.props.machine || busy !== null) {
					return $.model
				}
				const program = programFrom(draft.fields)
				if (typeof program === "string") {
					return $.evolve({ error: program })
				}
				if (program.name.startsWith("kira")) {
					return $.evolve({ error: "A name can't begin with “kira”: its own tools do." })
				}
				return $.evolve({ busy: "", error: null }).run(
					AddBotProgram.make({ bot: $.props.bot, machine: draft.machine, ...program }).pipe(
						settledAs((reason) => Message.Added({ reason })),
					),
				)
			},
			// refused, what was written stays to send again
			Added: ({ reason }) =>
				reason === null
					? $.evolve({ busy: null, draft: null })
					: $.evolve({ busy: null, error: reason }),
			ClickedCheck: ({ id }) =>
				$.model.busy === null
					? $.evolve({ busy: id, error: null }).run(
							CheckBotProgram.make({ id }).pipe(settledAs((reason) => Message.Settled({ reason }))),
						)
					: $.model,
			ClickedRemove: ({ id }) =>
				$.model.busy === null
					? $.evolve({ busy: id, error: null }).run(
							RemoveBotProgram.make({ bot: $.props.bot, id }).pipe(
								settledAs((reason) => Message.Settled({ reason })),
							),
						)
					: $.model,
			Chose: ({ id, tool, on }) =>
				$.evolve({ chosen: { ...$.model.chosen, [id]: { ...$.model.chosen[id], [tool]: on } } }),
			ClickedConfirm: ({ id, tools }) =>
				$.model.busy === null
					? $.evolve({ busy: id, error: null }).run(
							ConfirmBotProgram.make({ id, tools }).pipe(
								settledAs((reason) => Message.Settled({ reason })),
							),
						)
					: $.model,
			Settled: ({ reason }) => {
				const { busy, chosen } = $.model
				return $.evolve({
					busy: null,
					error: reason,
					chosen: reason === null && busy !== null ? Record.remove(chosen, busy) : chosen,
				})
			},
		}),
	view: (h, { draft, busy, chosen, error }) => {
		const programs = Option.getOrUndefined(stillOpen(h.queries.programs))?.filter(
			(program) => program.machine === h.props.machine,
		)
		const moved = draft !== null && draft.machine !== h.props.machine
		const on = Option.getOrUndefined(stillOpen(h.queries.machines))?.find(
			(each) => each.id === h.props.machine && each.revokedAt === null,
		)
		// none stands on a machine that is no longer connected: where it runs says so (Engine.ts)
		if (programs === undefined || on === undefined) {
			return h.div.attrs({ hidden: "" })
		}
		const { name: machine, online } = on
		return h.section.attrs({ "aria-label": "Programs", ...sx(styles.box) }).children(
			h.h3.attrs(sx(styles.title)).children(`Programs on ${machine}`),
			h.p
				.attrs(sx(part.hint, styles.words))
				.children(
					`Tool servers it may use there. Each runs on ${machine} as you, and nowhere else, once you allow that very command at that machine. You are asked before each use, unless its coding tool there is set up to allow it. What they answer counts as words from outside.`,
				),
			programs.length > 0 &&
				h.ul.attrs(sx(styles.list)).children(
					programs.map((program) => {
						const { id, name, command, args, values, found, tools } = program
						const isTicked = (tool: ServerTool) =>
							chosen[id]?.[keyOf(tool)] ?? tools.some((had) => isSameTool(had, tool))
						const picked = (found ?? []).filter(isTicked)
						const withdraw = tools.length > 0 && picked.length === 0
						return h.li
							.key(id)
							.attrs({ "aria-label": name, ...sx(styles.row) })
							.children(
								h.div.attrs(sx(styles.line)).children(
									h.span.attrs(sx(styles.name)).children(name),
									Button(h, { size: "sm", emphasis: "ghost" })
										.attr("aria-label", `Check ${name}`)
										.disabled(busy !== null || !online)
										.on("click", Message.ClickedCheck({ id }))
										.children(busy === id ? "Working…" : "Check"),
									Button(h, { size: "sm", emphasis: "ghost" })
										.attr("aria-label", `Remove ${name}`)
										.disabled(busy !== null)
										.on("click", Message.ClickedRemove({ id }))
										.children("Remove"),
								),
								h.span.attrs(sx(styles.code)).children([command, ...args].join(" ")),
								values.length > 0 &&
									h.p
										.attrs(sx(part.hint, styles.words))
										.children(
											`Read from ${machine}: ${values
												.map((value) =>
													value.name === value.from
														? value.name
														: `${value.name} from ${value.from}`,
												)
												.join(", ")}.`,
										),
								h.p
									.attrs({ role: "status", ...sx(part.hint, styles.words) })
									.children(standsOf(program, machine, online)),
								found !== null && [
									...found.map((tool, at) =>
										Checkbox(h, {
											key: `${at}:${tool.name}`,
											checked: isTicked(tool),
											disabled: busy === id,
											label: labelOf(tool, tools),
											onToggle: (on) => Message.Chose({ id, tool: keyOf(tool), on }),
										}),
									),
									h.div
										.key("confirm")
										.attrs(sx(styles.line))
										.children(
											Button(h, { size: "sm" })
												.disabled(busy !== null || (!withdraw && picked.length === 0))
												.on("click", Message.ClickedConfirm({ id, tools: picked }))
												.children(withdraw ? "Remove all tools" : "Let the bot have these"),
										),
								],
							)
					}),
				),
			draft !== null &&
				h.form
					.attrs({ "aria-label": "Program", ...sx(styles.form) })
					.on("submit", Message.Submitted(), { preventDefault: true })
					.children(
						moved &&
							InlineNotice(h, {
								tone: "warning",
								text: "This draft is for another computer. Switch back to finish it, or cancel to start a new one here.",
							}),
						programFields(
							h,
							draft.fields,
							(fields) => Message.Typed({ draft: { ...draft, fields } }),
							busy === "" || moved,
						),
						h.div.attrs(sx(styles.line)).children(
							Button(h, { size: "sm", tone: "accent", type: "submit" })
								.disabled(busy !== null || moved)
								.children("Add"),
							Button(h, { size: "sm", emphasis: "ghost" })
								.disabled(busy === "")
								.on("click", Message.Canceled())
								.children("Cancel"),
						),
					),
			error !== null && InlineNotice(h, { tone: "danger", text: error }),
			draft === null &&
				h.div
					.attrs(sx(styles.line))
					.children(
						Button(h, { size: "sm", emphasis: "ghost" })
							.on("click", Message.ClickedAdd())
							.children("Add a program"),
					),
		)
	},
})
