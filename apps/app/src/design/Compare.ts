import { ComparisonTarget, SavedPair } from "@kira/board/Designs"
import { readVersion } from "@kira/board/CanvasStore"
import * as stylex from "@stylexjs/stylex"
import { Schema } from "effect"
import { Command, UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import { CompareCanvas } from "../kira/Designs.ts"
import { DrawComparison, PairImages } from "../kira/DesignExport.ts"
import { failureText } from "../kira/Selectors.ts"
import { Dialog, DialogBody } from "../ui/uicontext/components/Dialog.ts"
import { Button } from "../ui/uicontext/components/Button.ts"
import { sx } from "../ui/uicontext/components/Sx.ts"
import { ChangeList, frameChanges } from "./FrameChanges.ts"

const styles = stylex.create({
	sides: {
		display: "grid",
		gridTemplateColumns: "repeat(2,minmax(0,1fr))",
		gap: 12,
		overflow: "auto",
	},
	image: { maxWidth: "100%", height: "auto" },
})
const Events = UiSchema.TaggedEnum({ Closed: {} })
const Message = UiSchema.TaggedEnum({
	Close: {},
	Loaded: { pair: SavedPair },
	Failed: { reason: Schema.String },
	Move: { by: Schema.Int },
	Drawn: { images: Schema.NullOr(PairImages) },
})
const draw = (pair: typeof SavedPair.Type, id: string) =>
	DrawComparison.make({ before: pair.before, after: pair.after, id }).pipe(
		Command.map((images) => Message.Drawn({ images })),
	)

export const Compare = Html.component({
	name: "CompareDesign",
	props: Schema.Struct({ id: Schema.String, target: ComparisonTarget }),
	model: Schema.Struct({
		pair: Schema.NullOr(SavedPair),
		list: Schema.NullOr(ChangeList),
		index: Schema.Int,
		loading: Schema.Boolean,
		images: Schema.NullOr(PairImages),
		reason: Schema.NullOr(Schema.String),
	}),
	events: Events,
	message: Message,
}).make({
	init: ($) =>
		$.set({ pair: null, list: null, index: 0, loading: true, images: null, reason: null }).run(
			CompareCanvas.make($.props).pipe(
				Command.match({
					onSuccess: (pair) => Message.Loaded({ pair }),
					onFailure: (error) => Message.Failed({ reason: failureText(error) }),
				}),
			),
		),
	update: ($, message) =>
		Message.match(message, {
			Close: () => $.set($.model).emit(Events.Closed()),
			Failed: ({ reason }) => $.evolve({ loading: false, reason }),
			Loaded: ({ pair }) => {
				const list = frameChanges(readVersion(pair.before), readVersion(pair.after))
				const first = list.frames[0]
				const loaded = $.evolve({ pair, list, loading: first !== undefined })
				return first === undefined ? loaded : loaded.run(draw(pair, first.id))
			},
			Move: ({ by }) => {
				const { pair, list, index, loading } = $.model
				const frame = list?.frames[index + by]
				return loading || !frame || pair === null
					? $.model
					: $.evolve({ index: index + by, images: null, loading: true }).run(draw(pair, frame.id))
			},
			Drawn: ({ images }) => $.evolve({ images, loading: false }),
		}),
	view: (h, { pair, list, index, loading, images, reason }) => {
		const frame = list?.frames[index]
		const count = list?.frames.length ?? 0
		const side = (label: string, name: string, src: string | null) =>
			h.div.children(
				h.h3.children(label),
				src === null
					? "No frame"
					: h.img.attrs({ src, alt: label + " · " + name, ...sx(styles.image) }),
			)
		return Dialog(h, {
			key: "comparison",
			open: true,
			title: "Compare saved versions",
			size: "lg",
			onOpenChange: (open) => (open ? undefined : Message.Close()),
			children: DialogBody(
				h,
				h.div.children(
					pair !== null &&
						h.p.children(
							"Version " + pair.from + " → " + pair.to + " · Unsaved changes are excluded.",
						),
					list !== null &&
						list.tokens.length > 0 &&
						h.p.children("Changed tokens · " + list.tokens.join(", ")),
					reason !== null
						? h.p.attrs({ role: "alert" }).children(reason)
						: frame === undefined
							? h.p.children(loading ? "Reading saved versions…" : "No frame changes found.")
							: h.div.children(
									h.h3
										.attrs({ "aria-live": "polite" })
										.children(
											index + 1 + " of " + count + " · ",
											frame.renamedFrom !== null && frame.renamedFrom + " → ",
											frame.name + " · " + frame.change,
										),
									loading
										? "Drawing frames…"
										: images === null
											? "Incomplete comparison. A frame, image or font couldn’t be rendered."
											: h.div
													.attrs(sx(styles.sides))
													.children(
														side("Before", frame.renamedFrom ?? frame.name, images.before),
														side("After", frame.name, images.after),
													),
								),
				),
			),
			footer: [
				Button(h, { size: "sm" })
					.disabled(loading || index === 0)
					.on("click", Message.Move({ by: -1 }))
					.children("Previous"),
				Button(h, { size: "sm" })
					.disabled(loading || index + 1 >= count)
					.on("click", Message.Move({ by: 1 }))
					.children("Next"),
				Button(h, { size: "sm", tone: "primary" }).on("click", Message.Close()).children("Close"),
			],
		})
	},
})
