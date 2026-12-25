import * as stylex from "@stylexjs/stylex"
import { Option, Schema } from "effect"
import { AsyncResult } from "effect/reactivity"
import { UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import { Menu } from "effect/ui/kit"
import { PullsToStart } from "./Kira.ts"
import { MachineBranches } from "./MachineBranches.ts"
import { nowOf, nowSource } from "./Now.ts"
import { DEFAULT_BASE, startChoices } from "./StartFromChoices.ts"
import { startFromOf } from "./StartFromText.ts"
import { FrameIcon } from "./ui/uicontext/components/AppFrame.ts"
import { ChoicePicker, choicePickerStyle } from "./ui/uicontext/components/ChoicePicker.ts"
import { only } from "./ui/uicontext/components/Emit.ts"
import { sx } from "./ui/uicontext/components/Sx.ts"
import { color, corner, density, font, space } from "./ui/uicontext/components/tokens.stylex.ts"
import { stillOpen } from "./StillOpen.ts"

const styles = stylex.create({
	trigger: {
		display: "inline-flex",
		alignItems: "center",
		gap: space.xs,
		minWidth: 0,
		maxWidth: "14rem",
		height: density.control,
		paddingInline: space.sm,
		borderWidth: 0,
		borderRadius: corner.control,
		backgroundColor: { default: "transparent", ":is(:hover, [aria-expanded=true])": color.hover },
		color: color.muted,
		fontFamily: "inherit",
		fontSize: font.sm,
		cursor: "pointer",
	},
	words: { overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" },
	positioner: {
		zIndex: 60,
		margin: 0,
		padding: 0,
		borderWidth: 0,
		backgroundColor: "transparent",
		overflow: "visible",
		color: "inherit",
	},
	popup: { width: "min(24rem, calc(100vw - 16px))" },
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

const StartFromMessage = UiSchema.TaggedEnum({
	Opened: {},
	Closed: {},
	Typed: { query: Schema.String },
	Picked: { place: Schema.String },
})

const StartFromEvents = UiSchema.TaggedEnum({
	/** a branch's name, `#12`, or nothing for the project's base: as a person would type it */
	Picked: {
		place: Schema.String,
		/** a pull request's head is in another repository, or may be; null where kira has not heard of it */
		fork: Schema.NullOr(Schema.Boolean),
	},
})

/** Where a session starts from: a branch or a pull request found by a search, or one typed whole. */
export const StartFromPicker = Html.component({
	name: "StartFromPicker",
	props: Schema.Struct({
		project: Schema.String,
		/** the machine it runs on; null on the agent service, whose branches kira can't list */
		machine: Schema.NullOr(Schema.String),
		place: Schema.String,
	}),
	reads: { now: nowSource },
	model: Schema.Struct({ open: Schema.Boolean, query: Schema.String }),
	message: StartFromMessage,
	events: StartFromEvents,
	restore: () => ({ open: false, query: "" }),
	queries: {
		pulls: {
			query: PullsToStart,
			args: ({ props, model }) => (model.open ? { project: props.project } : undefined),
		},
		branches: {
			query: MachineBranches,
			args: ({ props, model }) =>
				model.open && props.machine !== null
					? { project: props.project, machine: props.machine }
					: undefined,
		},
	},
}).make({
	init: () => ({ open: false, query: "" }),
	update: {
		Opened: ($) => $.evolve({ open: true, query: "" }),
		Closed: ($) => $.evolve({ open: false }),
		Typed: ($, { query }) => $.evolve({ query }),
		Picked: ($, { place }) => {
			const pulls = Option.getOrElse(stillOpen($.queries.pulls), () => [])
			const pull = pulls.find(({ number }) => place === `#${number}`)
			return $.set({ open: false, query: "" }).emit(
				StartFromEvents.Picked({ place, fork: pull?.fork ?? null }),
			)
		},
	},
	view: (h, model) => {
		const { machine, place } = h.props
		const { pulls, branches } = h.queries
		const told = Option.getOrUndefined(stillOpen(branches))
		const items = startChoices(
			{
				pulls: Option.getOrElse(stillOpen(pulls), () => []),
				branches: told?._tag === "Listed" ? told.branches : [],
			},
			place,
			model.query,
			nowOf(h),
		)
		const typed = startFromOf(model.query)
		// said, so a name typed before they come is not taken for one that is not there
		const reading =
			!AsyncResult.isSuccess(pulls) && pulls.waiting
				? "Reading pull requests…"
				: machine !== null && !AsyncResult.isSuccess(branches) && branches.waiting
					? "Reading this machine's branches…"
					: undefined
		// what the list leaves out, and why: the search takes any name all the same
		const note =
			reading ??
			(AsyncResult.isFailure(pulls)
				? "The pull requests couldn't be read. Type #12 for one."
				: machine === null
					? "Type the name of any branch."
					: AsyncResult.isFailure(branches)
						? "This machine's branches couldn't be read. Type the name of any branch."
						: told?._tag === "NoFolder"
							? "Branches are listed once the repository is on this machine. Type the name of any."
							: told?._tag === "Listed" && !told.fresh
								? "The repository's host didn't answer: these are the branches this machine last heard of."
								: undefined)
		const words = place === DEFAULT_BASE ? "Default branch" : place
		const id = h.id("start-from")
		return Menu(h, {
			key: "start-from",
			props: {
				open: model.open,
				triggerId: id,
				items,
				query: model.query,
				// matched here, on more than the words a row shows
				filter: null,
				autoHighlight: "always",
				side: "bottom",
				align: "start",
				sideOffset: 4,
			},
			onEmit: only({
				RequestedOpen: () => StartFromMessage.Opened(),
				RequestedClose: () => StartFromMessage.Closed(),
				RequestedQuery: ({ query }) => StartFromMessage.Typed({ query }),
				Picked: ({ value }) => StartFromMessage.Picked({ place: value }),
			}),
			view: (menu) =>
				h.span.children(
					menu
						// the menu finds its button by the id it had before it was the trigger
						.trigger({ element: h.button.attrs({ id }) })
						.attrs({
							type: "button",
							"aria-label": `Start from: ${words}`,
							title: "The branch or pull request it starts from",
							...sx(styles.trigger),
						})
						.children(FrameIcon(h, "branch", 14), h.span.attrs(sx(styles.words)).children(words)),
					menu
						.positioner(h.div)
						.attrs(sx(styles.positioner))
						.children(
							menu
								.popup(h.div)
								.attrs(sx(choicePickerStyle.popup, styles.popup))
								.children(
									...ChoicePicker(h, menu, {
										label: "Start from",
										placeholder: "Find a branch or a pull request…",
										items,
										none: DEFAULT_BASE,
										// a number typed is a pull request's
										digits: false,
										empty: typed._tag === "Refused" ? typed.why : "No matches",
									}),
									note !== undefined &&
										h.p.attrs({ role: "note", ...sx(styles.note) }).children(note),
								),
						),
				),
		})
	},
})
