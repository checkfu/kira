import { Effect, Schema } from "effect"
import { HtmlFiles } from "effect/ui/html"
import { AppCommand } from "../AppCommand.ts"
import { BOARD_FILE, boardFile } from "../ui/uicontext/components/canvas/BoardFile.ts"
import { readBoard } from "../ui/uicontext/components/canvas/BoardPaste.ts"
import { downloadText } from "../ui/uicontext/components/canvas/ExportFile.ts"
import { Shape } from "../ui/uicontext/components/canvas/Scene.ts"
import { dataOf } from "./BoardFonts.ts"
import { BoardMessage } from "./BoardMessages.ts"
import { FetchHttpClient, HttpClient } from "effect/http"

// A whiteboard saved as a file and opened from one. What is opened is always added to the board,
// beside what is there, so nothing needs asking and one Undo takes it off again.

/** The addresses of the board's pictures that are not already data, each once. */
const addressesIn = (shapes: ReadonlyArray<Shape>) => [
	...new Set(
		shapes.flatMap(({ kind, src = "" }) =>
			kind !== "image" || src === "" || src.startsWith("data:") ? [] : [src],
		),
	),
]

const things = (count: number, one: string, many: string) => `${count} ${count === 1 ? one : many}`

/** Saves the board with its pictures in it, and says which could not be read. */
export const SaveBoard = AppCommand.make(
	"whiteboard/SaveBoard",
	{ args: { shapes: Schema.Array(Shape), name: Schema.String } },
	({ shapes, name }) =>
		Effect.gen(function* () {
			const addresses = addressesIn(shapes)
			const read = yield* Effect.forEach(
				addresses,
				(src) =>
					dataOf(src).pipe(
						Effect.map((data) => [[src, data] as const]),
						Effect.orElseSucceed(() => []),
					),
				{ concurrency: 4 },
			)
			const pictures = new Map(read.flat())
			const lost = addresses.length - pictures.size
			yield* downloadText(
				boardFile(shapes, pictures),
				`${name}${BOARD_FILE.ending}`,
				"application/json",
			)
			return BoardMessage.Noted({
				ok: lost === 0,
				title:
					lost === 0
						? "Saved as a file"
						: `Saved without ${things(lost, "picture", "pictures")} that couldn't be read`,
			})
		}),
)

/** What a file's text holds for a board: its shapes, and what is said of them. */
export const openedFrom = (text: string) => {
	const read = readBoard(text)
	return read === null
		? null
		: {
				shapes: read.shapes,
				said:
					read.left === 0
						? null
						: `Opened. ${things(read.left, "item was", "items were")} left out or changed, as a board here has no place for ${read.left === 1 ? "it" : "them"}`,
			}
}

/** A file picked, or one dropped (`at`: where, on the canvas's screen), which the canvas holds at an address. */
const Opens = Schema.Union([
	Schema.TaggedStruct("Picked", { file: Schema.instanceOf(globalThis.File) }),
	Schema.TaggedStruct("Dropped", {
		uri: Schema.String,
		at: Schema.Struct({ x: Schema.Finite, y: Schema.Finite }),
	}),
])

/** A file's words; null when the browser no longer has it. */
const textOf = (from: typeof Opens.Type) =>
	from._tag === "Picked"
		? HtmlFiles.readAsText(from.file).pipe(Effect.orElseSucceed(() => null))
		: HttpClient.get(from.uri).pipe(
				Effect.flatMap((answer) => answer.text),
				Effect.provide(FetchHttpClient.layer),
				Effect.orElseSucceed(() => null),
				Effect.ensuring(Effect.sync(() => URL.revokeObjectURL(from.uri))),
			)

/** Reads a file picked or dropped, for the canvas to put down. */
export const OpenFile = AppCommand.make(
	"whiteboard/OpenFile",
	{ args: { from: Opens } },
	({ from }) =>
		textOf(from).pipe(
			Effect.map((text) => (text === null ? null : openedFrom(text))),
			Effect.map((opened) =>
				opened === null
					? BoardMessage.Noted({ ok: false, title: "That file isn't a whiteboard" })
					: BoardMessage.ReadFile({ ...opened, at: from._tag === "Dropped" ? from.at : null }),
			),
		),
)
