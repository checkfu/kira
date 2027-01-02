import * as stylex from "@stylexjs/stylex"
import { Effect, Queue, Schema, Stream } from "effect"
import { Mount, UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import { openedBy } from "./KiraSaid.ts"
import { sx } from "./ui/uicontext/components/Sx.ts"
import { color, corner, elevation, font, space } from "./ui/uicontext/components/tokens.stylex.ts"

// What a person asked in a long conversation with an agent, as a line each down its edge: under the
// pointer, or with the keyboard in it, the lines become the words, and pressing one goes there. It is
// drawn over the conversation it is in, and left out on a touch screen, where there is no edge to
// point at.

/** Fewer messages than this are seen at a glance, or with one scroll. */
const LEAST = 3

const Prompt = Schema.Struct({
	turn: Schema.String,
	/** the id its turn has on the page */
	row: Schema.String,
	words: Schema.String,
})

/** The turns their person began, in order; none where there are too few to need a way between them. */
export const railOf = <Turn extends { readonly id: string } & Parameters<typeof openedBy>[0]>(
	turns: ReadonlyArray<Turn>,
	rowOf: (turn: Turn) => string,
): ReadonlyArray<typeof Prompt.Type> => {
	const prompts = turns.flatMap((turn) => {
		const opened = openedBy(turn)
		const words = opened._tag === "Person" ? opened.words.trim().replaceAll(/\s+/gu, " ") : ""
		return words === "" ? [] : [{ turn: turn.id, row: rowOf(turn), words: words.slice(0, 120) }]
	})
	return prompts.length < LEAST ? [] : prompts
}

const styles = stylex.create({
	rail: {
		position: "absolute",
		insetInlineEnd: 0,
		insetBlockStart: "50%",
		transform: "translateY(-50%)",
		zIndex: 3,
		display: { default: "flex", "@media (pointer: coarse)": "none" },
		flexDirection: "column",
		maxBlockSize: "70%",
		maxInlineSize: "min(320px, 80%)",
		overflowX: "hidden",
		overflowY: "auto",
		scrollbarWidth: "none",
		// clear of the conversation's scrollbar
		marginInlineEnd: space.lg,
		padding: space.xs,
		borderRadius: corner.card,
		backgroundColor: {
			default: null,
			":hover": color.overlay,
			":has(:focus-visible)": color.overlay,
		},
		boxShadow: {
			default: "none",
			":hover": elevation.raised,
			":has(:focus-visible)": elevation.raised,
		},
	},
	row: {
		display: "flex",
		flexShrink: 0,
		alignItems: "center",
		justifyContent: "flex-end",
		gap: space.sm,
		minInlineSize: 0,
		margin: 0,
		paddingInline: 0,
		paddingBlock: {
			default: 3,
			[stylex.when.ancestor(":hover")]: space.xs,
			[stylex.when.ancestor(":has(:focus-visible)")]: space.xs,
		},
		borderWidth: 0,
		borderRadius: corner.control,
		backgroundColor: "transparent",
		color: { default: color.muted, ":hover": color.fg, ":focus-visible": color.fg },
		fontFamily: "inherit",
		fontSize: font.sm,
		textAlign: "start",
		cursor: "pointer",
		outlineColor: color.focusRing,
	},
	here: { color: color.fg },
	words: {
		display: {
			default: "none",
			[stylex.when.ancestor(":hover")]: "block",
			[stylex.when.ancestor(":has(:focus-visible)")]: "block",
		},
		flexGrow: 1,
		minInlineSize: 0,
		paddingInlineStart: space.xs,
		overflow: "hidden",
		textOverflow: "ellipsis",
		whiteSpace: "nowrap",
	},
	line: {
		flexShrink: 0,
		inlineSize: 10,
		blockSize: 2,
		borderRadius: corner.pill,
		backgroundColor: "currentColor",
		opacity: 0.5,
	},
	lineHere: { inlineSize: 16, opacity: 1 },
})

const RailMessage = UiSchema.TaggedEnum({
	/** the message whose turn is being read, by its row; null above the first */
	Reached: { row: Schema.NullOr(Schema.String) },
	Pressed: { turn: Schema.String },
})

/** Says which of the rail's turns is being read, as the conversation scrolls. */
export const FollowReading = Mount.makeStream("PromptRail.FollowReading", {}, (rail: HTMLElement) =>
	Stream.callback<typeof RailMessage.Type>((queue) =>
		Effect.acquireRelease(
			Effect.sync(() => {
				const page = rail.ownerDocument
				let before: string | null | undefined
				let asked = 0
				const say = () => {
					asked = 0
					const view = (rail.parentElement ?? rail).getBoundingClientRect()
					const turns = [...rail.querySelectorAll<HTMLElement>("[data-row]")].flatMap((each) => {
						const turn = page.getElementById(each.dataset["row"] ?? "")
						return turn === null ? [] : [{ row: turn.id, at: turn.getBoundingClientRect() }]
					})
					const last = turns.at(-1)
					// the one that began above the middle of the view is being read; at the end, the last is
					const read =
						last !== undefined && last.at.bottom <= view.bottom
							? last
							: turns.findLast(({ at }) => at.top <= view.top + view.height / 2)
					const row = read?.row ?? null
					if (row !== before) {
						before = row
						Queue.offerUnsafe(queue, RailMessage.Reached({ row }))
					}
				}
				const soon = () => {
					asked ||= requestAnimationFrame(say)
				}
				soon()
				page.addEventListener("scroll", soon, { capture: true, passive: true })
				return () => {
					cancelAnimationFrame(asked)
					page.removeEventListener("scroll", soon, { capture: true })
				}
			}),
			(stop) => Effect.sync(stop),
		),
	),
)

const RailEvents = UiSchema.TaggedEnum({ Asked: { turn: Schema.String } })

export const PromptRail = Html.component({
	name: "PromptRail",
	props: Schema.Struct({ prompts: Schema.Array(Prompt) }),
	model: Schema.Struct({ here: Schema.NullOr(Schema.String) }),
	message: RailMessage,
	events: RailEvents,
}).make({
	init: () => ({ here: null }),
	update: ($, message) =>
		RailMessage.match(message, {
			Reached: ({ row }) => $.evolve({ here: row }),
			Pressed: ({ turn }) => $.emit(RailEvents.Asked({ turn })),
		}),
	view: (h, { here }) =>
		h.nav
			.attrs({ "aria-label": "Your messages", ...sx(styles.rail, stylex.defaultMarker()) })
			.onMount(FollowReading())
			.children(
				...h.props.prompts.map(({ turn, row, words }) =>
					h.button
						.key(turn)
						.attrs({
							type: "button",
							"data-row": row,
							"aria-label": words,
							"aria-current": row === here ? "true" : undefined,
							...sx(styles.row, row === here && styles.here),
						})
						.on("click", RailMessage.Pressed({ turn }))
						.children(
							h.span.attrs(sx(styles.words)).children(words),
							h.span.attrs(sx(styles.line, row === here && styles.lineHere)),
						),
				),
			),
})
