import { CANVAS_OPS, HTML_LIMIT } from "@kira/board/Designs"
import { Effect, Schema } from "effect"
import { UiSchema } from "effect/ui"
import { AppCommand } from "../AppCommand.ts"

// A paste of layers copied in another design app. They are a binary archive in a comment of the
// HTML on the clipboard, and what reads it is loaded only then (LayersPaste.ts).

/** What came with the layers, and what could not. */
export const Came = Schema.Struct({
	components: Schema.Finite,
	tokens: Schema.Finite,
	/** pictures whose files did not come with them */
	pictures: Schema.Finite,
	/** instances that are the layers they show, not one of a component */
	copies: Schema.Finite,
	/** the masks left out, by name */
	masks: Schema.Array(Schema.String),
	/** hidden layers left out, as there were too many layers with them */
	hidden: Schema.Finite,
	/** variables that came as the values they gave */
	plain: Schema.Finite,
})
export type Came = typeof Came.Type

/** What those layers came to. */
export const ReadAs = UiSchema.TaggedEnum({
	/** as the HTML that draws them */
	Layers: { html: Schema.String, came: Came },
	/** there were none after all: the HTML is what it says */
	Plain: {},
	/** there were, and they can't be drawn here; why, as its person is told */
	Unread: { reason: Schema.String },
})
export type ReadAs = typeof ReadAs.Type

/** Whether pasted HTML may hold such layers: worth loading what reads them. */
export const mayHoldLayers = (html: string): boolean => html.includes("<!--(")

const counted = (count: number, one: string) => `${count} ${one}${count === 1 ? "" : "s"}`

/** What is said of a paste of layers; undefined when they are all that there is to say. */
export const whatCame = (came: Came): string | undefined => {
	const [first, second, ...more] = came.masks
	const said = [
		...(came.components + came.tokens === 0
			? []
			: [
					`${[
						...(came.components === 0 ? [] : [counted(came.components, "component")]),
						...(came.tokens === 0 ? [] : [counted(came.tokens, "token")]),
					].join(" and ")} came too.`,
				]),
		...(came.pictures === 0
			? []
			: [
					came.pictures === 1
						? "A picture is a placeholder: its file isn't on the clipboard."
						: `${came.pictures} pictures are placeholders: their files aren't on the clipboard.`,
				]),
		...(came.copies === 0
			? []
			: [
					came.copies === 1
						? "An instance is a plain copy: its component wasn't copied, or can't draw it."
						: `${came.copies} instances are plain copies: their components weren't copied, or can't draw them.`,
				]),
		...(first === undefined
			? []
			: [
					second === undefined
						? `The mask ${first} was left out.`
						: `The masks ${[first, second].join(", ")}${more.length === 0 ? "" : ` and ${more.length} more`} were left out.`,
				]),
		...(came.hidden === 0
			? []
			: [
					came.hidden === 1
						? "A hidden layer was left out, as there are too many."
						: `${came.hidden} hidden layers were left out, as there are too many.`,
				]),
		...(came.plain === 0
			? []
			: [
					came.plain === 1
						? "A variable came as its plain value."
						: `${came.plain} variables came as their plain values.`,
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
						? ReadAs.Layers({ html: layers.html, came: layers.came })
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
