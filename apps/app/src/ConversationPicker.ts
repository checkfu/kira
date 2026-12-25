import * as stylex from "@stylexjs/stylex"
import { Option, Schema } from "effect"
import { AsyncResult } from "effect/reactivity"
import { Command, UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import { Menu } from "effect/ui/kit"
import { StartCode } from "./Code.ts"
import { ConversationsThere } from "./ConversationsThere.ts"
import { ago } from "./Dates.ts"
import { failureText } from "./Kira.ts"
import type { Failure } from "./kira/Client.ts"
import { nowOf, nowSource } from "./Now.ts"
import { ChoicePicker, choicePickerStyle } from "./ui/uicontext/components/ChoicePicker.ts"
import { ConfirmDialog } from "./ui/uicontext/components/Dialog.ts"
import { only } from "./ui/uicontext/components/Emit.ts"
import { InlineNotice } from "./ui/uicontext/components/InlineNotice.ts"
import { sx } from "./ui/uicontext/components/Sx.ts"
import { color, corner, density, font, space } from "./ui/uicontext/components/tokens.stylex.ts"
import { unreadWords } from "./CodeRun.ts"
import { stillOpen } from "./StillOpen.ts"

const styles = stylex.create({
	trigger: {
		maxWidth: "100%",
		height: density.control,
		paddingInline: space.sm,
		borderWidth: 0,
		borderRadius: corner.control,
		backgroundColor: { default: "transparent", ":is(:hover, [aria-expanded=true])": color.hover },
		color: color.muted,
		fontFamily: "inherit",
		fontSize: font.sm,
		overflow: "hidden",
		textOverflow: "ellipsis",
		whiteSpace: "nowrap",
		cursor: "pointer",
	},
	positioner: {
		zIndex: 60,
		margin: 0,
		padding: 0,
		borderWidth: 0,
		backgroundColor: "transparent",
		overflow: "visible",
		color: "inherit",
	},
	popup: { width: "min(28rem, calc(100vw - 16px))" },
	note: {
		margin: 0,
		paddingBlock: space.sm,
		paddingInline: space.md,
		borderBlockStartWidth: 1,
		borderBlockStartStyle: "solid",
		borderBlockStartColor: color.line,
		color: color.muted,
		fontSize: font.xs,
	},
})

const Picked = { id: Schema.String, title: Schema.NullOr(Schema.String), folder: Schema.String }

/** Where it is: closed, being looked through, or one picked, asked about and then on its way. */
const Step = UiSchema.TaggedEnum({
	Closed: {},
	Looking: { query: Schema.String },
	Asking: { ...Picked, refused: Schema.NullOr(Schema.String) },
	Opening: Picked,
})

const ConversationMessage = UiSchema.TaggedEnum({
	Opened: {},
	Closed: {},
	Typed: { query: Schema.String },
	Picked: { id: Schema.String },
	Canceled: {},
	Confirmed: {},
	Made: { id: Schema.String },
	NotMade: { reason: Schema.String },
})

export const ConversationEvents = UiSchema.TaggedEnum({
	/** the session that has it open: made now, or there already */
	Started: { id: Schema.String },
})

const named = (title: string | null) => title ?? "Untitled conversation"

/**
 * Going on in kira from a conversation the person had with an agent on their own machine: found in a
 * list read from that machine, and opened once they have said yes to everyone here reading it.
 */
export const ConversationPicker = Html.component({
	name: "ConversationPicker",
	props: Schema.Struct({
		project: Schema.String,
		machine: Schema.Struct({ id: Schema.String, name: Schema.String }),
		agent: Schema.Struct({ id: Schema.String, name: Schema.String }),
		/** what the form gives the session besides, as it would any other */
		gives: Schema.Struct({
			issue: Schema.optionalKey(Schema.String),
			tools: Schema.optionalKey(Schema.Boolean),
			mayStart: Schema.optionalKey(Schema.Boolean),
			browser: Schema.optionalKey(Schema.Boolean),
			without: Schema.optionalKey(Schema.Array(Schema.String)),
		}),
	}),
	reads: { now: nowSource },
	model: Schema.Struct({ step: Step }),
	message: ConversationMessage,
	events: ConversationEvents,
	restore: () => ({ step: Step.Closed() }),
	queries: {
		there: {
			query: ConversationsThere,
			args: ({ props, model }) =>
				model.step._tag === "Closed"
					? undefined
					: { project: props.project, machine: props.machine.id, agent: props.agent.id },
		},
	},
}).make({
	init: () => ({ step: Step.Closed() }),
	update: ($, message) => {
		const { step } = $.model
		return ConversationMessage.match(message, {
			Opened: () => $.evolve({ step: Step.Looking({ query: "" }) }),
			// a pick closes the menu too, which is not to take back what was picked
			Closed: () => (step._tag === "Looking" ? $.evolve({ step: Step.Closed() }) : $.model),
			Typed: ({ query }) =>
				step._tag === "Looking" ? $.evolve({ step: Step.Looking({ query }) }) : $.model,
			Picked: ({ id }) => {
				const told = Option.getOrUndefined(stillOpen($.queries.there))
				const one =
					told?._tag === "Listed" ? told.conversations.find((each) => each.id === id) : undefined
				return told?._tag !== "Listed" || one === undefined
					? $.model
					: $.evolve({
							step: Step.Asking({ id, title: one.title, folder: told.folder, refused: null }),
						})
			},
			Canceled: () => (step._tag === "Asking" ? $.evolve({ step: Step.Closed() }) : $.model),
			Confirmed: () =>
				step._tag !== "Asking"
					? $.model
					: $.evolve({
							step: Step.Opening({ id: step.id, title: step.title, folder: step.folder }),
						}).run(
							StartCode.make({
								prompt: "",
								project: $.props.project,
								machine: $.props.machine.id,
								agent: $.props.agent.id,
								agentName: $.props.agent.name,
								askedIn: null,
								conversation: step.id,
								title: (step.title ?? `Conversation with ${$.props.agent.name}`)
									.slice(0, 200)
									.trim(),
								...$.props.gives,
							}).pipe(
								Command.match({
									onSuccess: ({ id }: { readonly id: string }) => ConversationMessage.Made({ id }),
									onFailure: (failure: typeof Failure.Type) =>
										ConversationMessage.NotMade({ reason: failureText(failure) }),
								}),
							),
						),
			Made: ({ id }) => $.evolve({ step: Step.Closed() }).emit(ConversationEvents.Started({ id })),
			NotMade: ({ reason }) =>
				step._tag === "Opening"
					? $.evolve({
							step: Step.Asking({
								id: step.id,
								title: step.title,
								folder: step.folder,
								refused: reason,
							}),
						})
					: $.model,
		})
	},
	view: (h, model) => {
		const { machine, agent } = h.props
		const { step } = model
		const { there } = h.queries
		const told = Option.getOrUndefined(stillOpen(there))
		const query = step._tag === "Looking" ? step.query : ""
		const wanted = query.trim().toLowerCase()
		const items =
			told?._tag === "Listed"
				? told.conversations.flatMap(({ id, title, at }) =>
						named(title).toLowerCase().includes(wanted)
							? [
									{
										value: id,
										label: named(title),
										...(at === null ? {} : { hint: ago(at, nowOf(h)) }),
									},
								]
							: [],
					)
				: []
		const note = AsyncResult.isFailure(there)
			? Option.getOrElse(
					Option.map(AsyncResult.error(there), unreadWords),
					() => "Those conversations couldn't be read.",
				)
			: told === undefined
				? `Asking ${agent.name} on ${machine.name}…`
				: told._tag === "Listed"
					? told.conversations.length === 0
						? `${agent.name} has no conversations in ${told.folder} on ${machine.name}.`
						: `Had with ${agent.name} in ${told.folder} on ${machine.name}. Only you see this list.`
					: told._tag === "NoFolder"
						? `This workspace has no folder on ${machine.name} yet.`
						: told._tag === "CantList"
							? `${agent.name} can't list its conversations, or can't open one again.`
							: `${agent.name} didn't answer on ${machine.name}: ${told.why}`
		const picked = step._tag === "Asking" || step._tag === "Opening" ? step : undefined
		const id = h.id("conversations")
		return h.div.children(
			Menu(h, {
				key: "conversations",
				props: {
					open: step._tag === "Looking",
					triggerId: id,
					items,
					query,
					// matched here, so that the row for one with no name is found by what it says
					filter: null,
					autoHighlight: "always",
					side: "bottom",
					align: "start",
					sideOffset: 4,
				},
				onEmit: only({
					RequestedOpen: () => ConversationMessage.Opened(),
					RequestedClose: () => ConversationMessage.Closed(),
					RequestedQuery: ({ query: typed }) => ConversationMessage.Typed({ query: typed }),
					Picked: ({ value }) => ConversationMessage.Picked({ id: value }),
				}),
				view: (menu) =>
					h.span.children(
						menu
							.trigger({ element: h.button.attrs({ id }) })
							.attrs({ type: "button", ...sx(styles.trigger) })
							.children(`Continue a conversation from ${machine.name}…`),
						menu
							.positioner(h.div)
							.attrs(sx(styles.positioner))
							.children(
								menu
									.popup(h.div)
									.attrs(sx(choicePickerStyle.popup, styles.popup))
									.children(
										...ChoicePicker(h, menu, {
											label: "Conversation",
											placeholder: "Find a conversation…",
											items,
											none: "",
											digits: false,
											empty: "No matches",
										}),
										h.p.attrs({ role: "note", ...sx(styles.note) }).children(note),
									),
							),
					),
			}),
			ConfirmDialog(h, {
				key: "open-conversation",
				open: picked !== undefined,
				title: `Continue “${named(picked?.title ?? null)}” in kira?`,
				description: `Everyone in this workspace will be able to read all of it, from its first message. ${agent.name} goes on in ${picked?.folder ?? "its folder"} on ${machine.name}, with your files there as they are and not in a copy. Close it in ${agent.name} itself first, so that it doesn't go on in two places.`,
				confirmLabel: step._tag === "Opening" ? "Opening…" : "Share and continue",
				confirmTone: "accent",
				confirmDisabled: step._tag === "Opening",
				onCancel: ConversationMessage.Canceled(),
				onConfirm: ConversationMessage.Confirmed(),
				body:
					step._tag === "Asking" && step.refused !== null
						? [InlineNotice(h, { tone: "danger", text: step.refused })]
						: [],
			}),
		)
	},
})
