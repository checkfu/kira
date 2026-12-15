import { CANVAS_OPS, HTML_LIMIT } from "@kira/board/Designs"
import { Effect, Schema } from "effect"
import { UiSchema } from "effect/ui"
import { AppCommand } from "../AppCommand.ts"

// A paste of layers copied in another design app. They are a binary archive in a comment of the
// HTML on the clipboard, and what reads it is loaded only then (LayersPaste.ts).

/** What those layers came to. */
export const ReadAs = UiSchema.TaggedEnum({
	/** as the HTML that draws them, and what could not come with them */
	Layers: { html: Schema.String, pictures: Schema.Finite, left: Schema.Finite },
	/** there were none after all: the HTML is what it says */
	Plain: {},
	/** there were, and they can't be drawn here; why, as its person is told */
	Unread: { reason: Schema.String },
})
export type ReadAs = typeof ReadAs.Type

/** Whether pasted HTML may hold such layers: worth loading what reads them. */
export const mayHoldLayers = (html: string): boolean => html.includes("<!--(")

/** What is said of a paste that left something behind; undefined when all of it came. */
export const cameWithout = (read: {
	readonly pictures: number
	readonly left: number
}): string | undefined => {
	const said = [
		...(read.pictures === 0
			? []
			: [
					read.pictures === 1
						? "A picture is a placeholder: its file isn't on the clipboard."
						: `${read.pictures} pictures are placeholders: their files aren't on the clipboard.`,
				]),
		...(read.left === 0
			? []
			: [
					read.left === 1
						? "A hidden layer or mask was left out."
						: `${read.left} hidden layers and masks were left out.`,
				]),
	]
	return said.length === 0 ? undefined : said.join(" ")
}

/** Why layers are too many for one paste; undefined when they are not. */
export const tooMany = (layers: {
	readonly html: string
	readonly count: number
}): string | undefined =>
	layers.count > CANVAS_OPS
		? `That is ${layers.count} layers, and a design takes ${CANVAS_OPS} at a time. Copy part of it.`
		: layers.html.length > HTML_LIMIT
			? "Those layers are too large to paste at once. Copy part of them."
			: undefined

/** Where on the page they go; null for into a frame. `middle` is null before the stage has a size. */
export const OnPage = Schema.Struct({
	middle: Schema.NullOr(Schema.Struct({ x: Schema.Finite, y: Schema.Finite })),
})

export const ReadLayers = AppCommand.make(
	"design/ReadLayers",
	{ args: { html: Schema.String, page: Schema.NullOr(OnPage) } },
	({ html, page }) =>
		Effect.gen(function* () {
			const { designArchive } = yield* Effect.tryPromise({
				try: () => import("../ui/uicontext/components/canvas/Clipboard.ts"),
				catch: () => "unloaded" as const,
			})
			const archive = designArchive(html)
			if (archive === null) {
				return ReadAs.Plain()
			}
			const { copiedLayers } = yield* Effect.tryPromise({
				try: () => import("./LayersPaste.ts"),
				catch: () => "unloaded" as const,
			})
			return yield* Effect.try({
				try: () =>
					copiedLayers(
						archive,
						page === null ? { _tag: "Into" } : { _tag: "OnPage", middle: page.middle },
					),
				// it throws in words
				catch: (thrown) =>
					thrown instanceof Error ? thrown.message : "That paste couldn't be read.",
			}).pipe(
				Effect.map((layers) => {
					const reason = tooMany(layers)
					return reason === undefined
						? ReadAs.Layers({ html: layers.html, pictures: layers.pictures, left: layers.left })
						: ReadAs.Unread({ reason })
				}),
				Effect.catch((error) => Effect.succeed(ReadAs.Unread({ reason: error }))),
			)
		}).pipe(
			Effect.orElseSucceed(() =>
				ReadAs.Unread({ reason: "What reads those layers couldn't load. Try the paste again." }),
			),
		),
)
