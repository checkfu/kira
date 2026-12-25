import type { BotProgram } from "@kira/board/BotPrograms"
import { ServerTools } from "@kira/board/ToolServers"
import type { ServerTool } from "@kira/board/ToolServers"
import * as stylex from "@stylexjs/stylex"
import { Option, Schema } from "effect"
import { AsyncResult } from "effect/reactivity"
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
	const has = tools.length === 0 ? "" : `The bot has ${tools.map(({ name }) => name).join(", ")}.`
	if (!online) {
		return `${machine} is away, so it can't be used now. ${has}`.trim()
	}
	if (why !== null) {
		return `${why} ${has}`.trim()
	}
	if (found !== null) {
		return tools.length === 0
			? "It has these tools. Read them and pick the ones the bot may have."
			: `These are not the tools you confirmed. The bot keeps those that are the same until you pick again. ${has}`
	}
	return tools.length === 0
		? `Run \`bun connector setup\` on ${machine}, read what it would run, and type yes. Then check it here.`
		: has
}

const Message = UiSchema.TaggedEnum({
	ClickedAdd: {},
	Typed: { draft: TypedProgram },
	Submitted: {},
	Canceled: {},
	Added: { reason: Schema.NullOr(Schema.String) },
	ClickedCheck: { id: Schema.String },
	ClickedRemove: { id: Schema.String },
	Ticked: { tool: Schema.String, on: Schema.Boolean },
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
		draft: Schema.NullOr(TypedProgram),
		/** the program something is being done to, or "" for one being added */
		busy: Schema.NullOr(Schema.String),
		/** the tools ticked, by program, name and words: none is until its person ticks it, as it reads then */
		ticked: Schema.Array(Schema.String),
		error: Schema.NullOr(Schema.String),
	}),
	message: Message,
	restore: (model) => ({ ...model, busy: null }),
	queries: {
		programs: { query: BotProgramsOf, args: ({ props }) => ({ bot: props.bot }) },
		machines: { query: Machines, args: () => ({}) },
	},
}).make({
	init: () => ({ draft: null, busy: null, ticked: [], error: null }),
	update: ($, message) =>
		Message.match(message, {
			ClickedAdd: () => $.evolve({ draft: EMPTY, error: null }),
			Typed: ({ draft }) => $.evolve({ draft }),
			Canceled: () => $.evolve({ draft: null, error: null }),
			Submitted: () => {
				const { draft, busy } = $.model
				if (draft === null || busy !== null) {
					return $.model
				}
				const program = programFrom(draft)
				if (typeof program === "string") {
					return $.evolve({ error: program })
				}
				if (program.name.startsWith("kira")) {
					return $.evolve({ error: "A name can't begin with “kira”: its own tools do." })
				}
				return $.evolve({ busy: "", error: null }).run(
					AddBotProgram.make({ bot: $.props.bot, ...program }).pipe(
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
					? $.evolve({ busy: id, ticked: [], error: null }).run(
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
			Ticked: ({ tool, on }) => {
				const others = $.model.ticked.filter((each) => each !== tool)
				return $.evolve({ ticked: on ? [...others, tool] : others })
			},
			ClickedConfirm: ({ id, tools }) =>
				$.model.busy === null
					? $.evolve({ busy: id, error: null }).run(
							ConfirmBotProgram.make({ id, tools }).pipe(
								settledAs((reason) => Message.Settled({ reason })),
							),
						)
					: $.model,
			Settled: ({ reason }) => $.evolve({ busy: null, error: reason }),
		}),
	view: (h, { draft, busy, ticked, error }) => {
		const programs = Option.getOrUndefined(AsyncResult.value(h.queries.programs))
		const on = Option.getOrUndefined(AsyncResult.value(h.queries.machines))?.find(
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
						const { id, name, command, args, values, found } = program
						const keyOf = (tool: ServerTool) => JSON.stringify([id, tool.name, tool.description])
						const picked = (found ?? []).filter((tool) => ticked.includes(keyOf(tool)))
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
											checked: ticked.includes(keyOf(tool)),
											label:
												tool.description === "" ? tool.name : `${tool.name}: ${tool.description}`,
											onToggle: (on) => Message.Ticked({ tool: keyOf(tool), on }),
										}),
									),
									h.div
										.key("confirm")
										.attrs(sx(styles.line))
										.children(
											Button(h, { size: "sm" })
												.disabled(busy !== null || picked.length === 0)
												.on("click", Message.ClickedConfirm({ id, tools: picked }))
												.children("Let the bot have these"),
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
						programFields(h, draft, (typed) => Message.Typed({ draft: typed })),
						h.div.attrs(sx(styles.line)).children(
							Button(h, { size: "sm", tone: "accent", type: "submit" })
								.disabled(busy !== null)
								.children("Add"),
							Button(h, { size: "sm", emphasis: "ghost" })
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
