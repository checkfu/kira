import type { Fixed, Standing } from "@kira/board/Standing"
import { Asked, askedAtRest, BUSY, ended, failureOf, IDLE, isBusy } from "../Asked.ts"
import { STANDING_USES_MOST } from "@kira/board/Standing"
import { Command, UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import * as stylex from "@stylexjs/stylex"
import { Effect, Option, Schema } from "effect"
import { fullDay } from "../Dates.ts"
import { failureText, GrantStanding, RevokeStanding, StandingsOf } from "../Kira.ts"
import type { Failure } from "../kira/Client.ts"
import { Button } from "../ui/uicontext/components/Button.ts"
import { FormField, Input, Select, Textarea } from "../ui/uicontext/components/FormControls.ts"
import { InlineNotice } from "../ui/uicontext/components/InlineNotice.ts"
import { sx } from "../ui/uicontext/components/Sx.ts"
import { color, font } from "../ui/uicontext/components/tokens.stylex.ts"
import { touch } from "../ui/uicontext/components/Touch.ts"
import { stillOpen } from "../StillOpen.ts"

// A connection's standing approvals: a bot may use one tool without a person's yes each time, only
// with the fields a person fixed, for so many uses, up to thirty days. Each shows what it covers,
// the uses left and when it ends, and a person takes it back. Only on a tool set to ask, and never
// for a call whose words may be from outside.

const StandingMessage = UiSchema.TaggedEnum({
	PickedTaker: { value: Schema.String },
	PickedTool: { value: Schema.String },
	TypedFixed: { value: Schema.String },
	TypedUses: { value: Schema.String },
	TypedDays: { value: Schema.String },
	ClickedGrant: { tool: Schema.String },
	ClickedRevoke: { id: Schema.String },
	Granted: { error: Schema.NullOr(Schema.String) },
	Revoked: { error: Schema.NullOr(Schema.String) },
})

const styles = stylex.create({
	root: { display: "flex", flexDirection: "column", gap: 8, paddingBlockStart: 8 },
	title: { margin: 0, fontSize: font.base, fontWeight: 600, color: color.fg },
	list: {
		display: "flex",
		flexDirection: "column",
		gap: 6,
		margin: 0,
		padding: 0,
		listStyle: "none",
	},
	row: { display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12 },
	words: { fontSize: font.base, color: color.fg, overflowWrap: "anywhere" },
	note: { fontSize: font.base, color: color.muted },
	form: { display: "flex", flexDirection: "column", gap: 8, paddingBlockStart: 8 },
	fold: {
		inlineSize: "fit-content",
		fontSize: font.sm,
		color: { default: color.muted, ":hover": color.fg },
		cursor: "pointer",
	},
	fields: { display: "flex", gap: 8 },
	actions: { display: "flex", justifyContent: "flex-end" },
})

/** What a person writes for the fields to fix, a line each: "channel = #ops". */
export const fixedOf = (written: string): Fixed | string => {
	const fixed: Record<string, string> = {}
	for (const line of written.split("\n").map((each) => each.trim())) {
		if (line === "") {
			continue
		}
		const at = line.indexOf("=")
		const field = at < 0 ? "" : line.slice(0, at).trim()
		if (!/^[A-Za-z0-9_.-]{1,64}$/u.test(field)) {
			return `Write each field as name = value: "${line}" isn't.`
		}
		fixed[field] = line.slice(at + 1).trim()
	}
	return fixed
}

/** A standing approval in words: its tool, what it fixes, and its uses and time. */
const wordsOf = (standing: Standing) => {
	const fixed = Object.entries(standing.fixed)
		.map(([field, value]) => `${field} = ${String(value)}`)
		.join(", ")
	return `${standing.tool}${fixed === "" ? ", any input" : ` where ${fixed}`}`
}
const stateOf = (standing: Standing) =>
	standing.state === "active"
		? `${standing.remaining} of ${standing.uses} uses left · until ${fullDay(standing.expiresAt)}`
		: standing.state === "spent"
			? "Used up"
			: standing.state === "expired"
				? "Ended"
				: "Revoked"

export const StandingList = Html.component({
	name: "StandingList",
	props: Schema.Struct({
		connection: Schema.String,
		bot: Schema.String,
		/** the listed tools a person could let run without asking: those set to ask */
		tools: Schema.Array(Schema.String),
		/** the workspace connection's takers, when the standing is one bot's of many: picked here */
		takers: Schema.optional(
			Schema.Array(Schema.Struct({ id: Schema.String, name: Schema.String })),
		),
	}),
	model: Schema.Struct({
		tool: Schema.String,
		/** the bot the standing is for, when the connection is the workspace's; none picked yet, null */
		taker: Schema.NullOr(Schema.String).pipe(Schema.withDecodingDefaultKey(Effect.succeed(null))),
		fixed: Schema.String,
		uses: Schema.String,
		days: Schema.String,
		asked: Asked,
	}),
	message: StandingMessage,
	restore: (model) => ({ ...model, asked: askedAtRest(model.asked) }),
	queries: {
		standings: { query: StandingsOf, args: ({ props }) => ({ connection: props.connection }) },
	},
}).make({
	init: () => ({ tool: "", taker: null, fixed: "", uses: "10", days: "7", asked: IDLE }),
	update: ($, message) =>
		StandingMessage.match(message, {
			PickedTaker: ({ value }) => $.evolve({ taker: value }),
			PickedTool: ({ value }) => $.evolve({ tool: value }),
			TypedFixed: ({ value }) => $.evolve({ fixed: value }),
			TypedUses: ({ value }) => $.evolve({ uses: value }),
			TypedDays: ({ value }) => $.evolve({ days: value }),
			ClickedGrant: ({ tool }) => {
				const fixed = fixedOf($.model.fixed)
				const uses = Number($.model.uses)
				const days = Number($.model.days)
				if (typeof fixed === "string") {
					return $.evolve({ asked: ended(fixed) })
				}
				if (!Number.isInteger(uses) || uses < 1 || uses > STANDING_USES_MOST) {
					return $.evolve({
						asked: ended(`Uses are a whole number from 1 to ${STANDING_USES_MOST}.`),
					})
				}
				if (!Number.isInteger(days) || days < 1 || days > 30) {
					return $.evolve({ asked: ended("It lasts 1 to 30 days.") })
				}
				return tool === "" || isBusy($.model.asked)
					? $.model
					: $.evolve({ asked: BUSY }).run(
							GrantStanding.make({
								connection: $.props.connection,
								// a workspace connection's standing names the bot picked for it
								bot:
									$.props.takers === undefined
										? $.props.bot
										: ($.model.taker ?? $.props.takers[0]?.id ?? ""),
								tool,
								fixed,
								uses,
								days,
							}).pipe(
								Command.match({
									onSuccess: () => StandingMessage.Granted({ error: null }),
									onFailure: (failure: typeof Failure.Type) =>
										StandingMessage.Granted({ error: failureText(failure) }),
								}),
							),
						)
			},
			ClickedRevoke: ({ id }) =>
				$.evolve({ asked: BUSY }).run(
					RevokeStanding.make({ connection: $.props.connection, id }).pipe(
						Command.match({
							onSuccess: () => StandingMessage.Revoked({ error: null }),
							onFailure: (failure: typeof Failure.Type) =>
								StandingMessage.Revoked({ error: failureText(failure) }),
						}),
					),
				),
			// one granted clears what it was fixed to, for the next
			Granted: ({ error }) =>
				error === null ? $.evolve({ asked: IDLE, fixed: "" }) : $.evolve({ asked: ended(error) }),
			Revoked: ({ error }) => $.evolve({ asked: ended(error) }),
		}),
	view: (h, model) => {
		const standings = Option.getOrElse(stillOpen(h.queries.standings), () => [])
		const tool = model.tool === "" ? (h.props.tools[0] ?? "") : model.tool
		const takers = h.props.takers
		const taker = model.taker ?? takers?.[0]?.id ?? ""
		return h.div.attrs({ "aria-label": "Standing approvals", ...sx(styles.root) }).children(
			h.h3.attrs(sx(styles.title)).children("Without asking"),
			standings.length === 0
				? h.p.attrs(sx(styles.note)).children("Nothing yet: each tool goes by its rule above.")
				: h.ul.attrs(sx(styles.list)).children(
						standings.map((standing) =>
							h.li
								.key(standing.id)
								.attrs(sx(styles.row))
								.children(
									h.div.children(
										h.div.attrs(sx(styles.words)).children(wordsOf(standing)),
										h.div.attrs(sx(styles.note)).children(stateOf(standing)),
									),
									standing.state === "active"
										? Button(h, { size: "sm", emphasis: "ghost" })
												.attrs({
													"aria-label": `Revoke ${wordsOf(standing)}`,
													disabled: isBusy(model.asked) ? "" : undefined,
												})
												.on("click", StandingMessage.ClickedRevoke({ id: standing.id }))
												.children("Revoke")
										: h.span.attrs({ hidden: "" }),
								),
						),
					),
			h.props.tools.length === 0 || (takers !== undefined && takers.length === 0)
				? h.div.attrs({ hidden: "" })
				: h.details.children(
						h.summary
							.attrs(sx(touch.target, styles.fold))
							.children("Let a tool run without asking"),
						h.form
							.attrs({ "aria-label": "Let it run without asking", ...sx(styles.form) })
							.on("submit", StandingMessage.ClickedGrant({ tool }))
							.children(
								takers !== undefined &&
									(takers.length === 0
										? h.p
												.attrs(sx(styles.note))
												.children(
													"No bot of yours takes this connection: take it on a bot's page first.",
												)
										: FormField(
												h,
												{ id: `standing-bot-${h.props.connection}`, label: "Bot" },
												(attrs) =>
													Select(h, { size: "sm" })
														.attrs(attrs)
														.value(taker)
														.on("change", ({ value }) => StandingMessage.PickedTaker({ value }))
														.children(
															takers.map((each) =>
																h.option
																	.key(each.id)
																	.attrs({
																		value: each.id,
																		selected: each.id === taker ? "" : undefined,
																	})
																	.children(each.name),
															),
														),
											)),
								FormField(
									h,
									{ id: `standing-tool-${h.props.connection}`, label: "Tool" },
									(attrs) =>
										Select(h, { size: "sm" })
											.attrs(attrs)
											.value(tool)
											.on("change", ({ value }) => StandingMessage.PickedTool({ value }))
											.children(
												h.props.tools.map((name) =>
													h.option
														.key(name)
														.attrs({ value: name, selected: name === tool ? "" : undefined })
														.children(name),
												),
											),
								),
								FormField(
									h,
									{
										id: `standing-fixed-${h.props.connection}`,
										label: "Only when",
										description: "A line each, as name = value. Left empty, any input.",
									},
									(attrs) =>
										Textarea(h, { size: "sm" })
											.attrs({ ...attrs, rows: "2", placeholder: "channel = #ops" })
											.value(model.fixed)
											.on("input", ({ value }) => StandingMessage.TypedFixed({ value })),
								),
								h.div.attrs(sx(styles.fields)).children(
									FormField(
										h,
										{ id: `standing-uses-${h.props.connection}`, label: "Uses" },
										(attrs) =>
											Input(h, { size: "sm" })
												.attrs({ ...attrs, inputMode: "numeric" })
												.value(model.uses)
												.on("input", ({ value }) => StandingMessage.TypedUses({ value })),
									),
									FormField(
										h,
										{ id: `standing-days-${h.props.connection}`, label: "Days" },
										(attrs) =>
											Input(h, { size: "sm" })
												.attrs({ ...attrs, inputMode: "numeric" })
												.value(model.days)
												.on("input", ({ value }) => StandingMessage.TypedDays({ value })),
									),
								),
								failureOf(model.asked) === null
									? h.div.attrs({ hidden: "" })
									: InlineNotice(h, { tone: "danger", text: failureOf(model.asked) ?? "" }),
								h.div.attrs(sx(styles.actions)).children(
									Button(h, { size: "sm" })
										.attrs({ type: "submit", disabled: isBusy(model.asked) ? "" : undefined })
										.children("Always allow this"),
								),
							),
					),
		)
	},
})
