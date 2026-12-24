import { CANVAS_OPS } from "@kira/board/Designs"
import type { CanvasOp } from "@kira/board/Designs"
import { kindOfBytes } from "@kira/board/FromWeb"
import { Effect, Queue, Ref, Schema, Stream } from "effect"
import { UiRpc, UiSchema } from "effect/ui"
import { AppCommand } from "../AppCommand.ts"
import { fontChanges } from "../design/Fonts.ts"
import { FileSummary, reportOf, withPictures } from "../design/OpenedAs.ts"
import type { FileAnswer, FileAsk, MadeDesign } from "../design/OpenedAs.ts"
import { untilAnswered, withClient } from "./Client.ts"
import { FontsFrom, makeFontKeeper, makeGoogleFamilies } from "./DesignFonts.ts"
import { Docs } from "./Docs.ts"
import { bytesOf, makeUpload } from "./Messages.ts"
import { failureText } from "./Selectors.ts"

// A design file saved from another app, opened as new designs. It is read in a worker
// (design/OpenFileWorker.ts), and what it comes to is drawn with the calls any edit makes: the
// server never sees the file. A design half made, by a failure or its person stopping, is archived.

const UNREAD = "What reads that file couldn't start. Reload the page and try again."

/** Asks a worker of its own, ended with its answer or when the asking is stopped. */
const asked = (file: globalThis.File, pages: ReadonlyArray<string> | null) =>
	bytesOf(file).pipe(
		Effect.mapError(failureText),
		Effect.flatMap((bytes) =>
			Effect.callback<FileAnswer, string>((resume) => {
				const worker = new Worker(new URL("../design/OpenFileWorker.ts", import.meta.url), {
					type: "module",
				})
				worker.addEventListener("message", ({ data }: MessageEvent<FileAnswer>) => {
					worker.terminate()
					resume(Effect.succeed(data))
				})
				worker.addEventListener("error", () => {
					worker.terminate()
					resume(Effect.fail(UNREAD))
				})
				const ask: FileAsk = { bytes, pages }
				worker.postMessage(ask, [bytes])
				return Effect.sync(() => worker.terminate())
			}),
		),
		Effect.filterOrFail(
			(answer) => answer._tag !== "Unread",
			(answer) => (answer._tag === "Unread" ? answer.reason : UNREAD),
		),
	)

const Picked = Schema.instanceOf(globalThis.File)

/** What a saved design file holds, before anything is made of it. */
export class ReadDesignFile extends AppCommand.Service<ReadDesignFile>()("kira/ReadDesignFile", {
	args: { file: Picked },
	success: FileSummary,
	error: Schema.String,
}) {
	static readonly layer = this.toLayer(
		Effect.succeed(({ file }) =>
			Effect.flatMap(asked(file, null), (answer) =>
				answer._tag === "Summary" ? Effect.succeed(answer.summary) : Effect.fail(UNREAD),
			),
		),
	)
}

export const Opening = UiSchema.TaggedEnum({
	/** what is being done, and how far it is, of 1 */
	Going: { said: Schema.String, part: Schema.Finite },
	/** the designs made, in the file's order */
	Opened: { ids: Schema.Array(Schema.String) },
})
export type Opening = typeof Opening.Type

/** The most fonts brought with a file: the rest are named in its report. */
const FONTS_MOST = 12

/** A title for each design a file comes to. */
const titleOf = (name: string, at: number, of: number) => {
	const ending = of === 1 ? "" : ` (${at + 1} of ${of})`
	return `${name.slice(0, 256 - ending.length)}${ending}`
}

interface OpenAsked {
	readonly file: globalThis.File
	readonly title: string
	readonly pages: ReadonlyArray<string>
}

export class OpenDesignFile extends AppCommand.Service<OpenDesignFile>()("kira/OpenDesignFile", {
	args: { file: Picked, title: Schema.String, pages: Schema.Array(Schema.String) },
	success: Opening,
	error: Schema.String,
	stream: true,
	invalidates: () => [Docs],
}) {
	static readonly layer = this.toLayer(
		Effect.gen(function* () {
			const upload = yield* makeUpload
			const keepFonts = yield* makeFontKeeper
			const families = yield* makeGoogleFamilies
			/** The fonts it is set in that anyone may use, brought to it; and those that were not. */
			const fonted = (id: string, named: ReadonlyArray<string>) =>
				Effect.gen(function* () {
					const offered = yield* families.pipe(Effect.orElseSucceed(() => []))
					const known = new Set(offered)
					const wanted = named.filter((family) => known.has(family)).slice(0, FONTS_MOST)
					const brought = yield* Effect.forEach(
						wanted,
						(family) => keepFonts({ id, from: FontsFrom.Google({ family }) }),
						{ concurrency: 2 },
					)
					const changes = fontChanges([], brought.flat())
					const carried = new Set(
						changes.flatMap((change) => (change._tag === "SetFont" ? [change.family] : [])),
					)
					return { changes, missing: named.filter((family) => !carried.has(family)) }
				})
			return yield* withClient((client, keyed, newId) => {
				const attached = (id: string, name: string, bytes: Uint8Array) =>
					upload(name, kindOfBytes(bytes, "picture") ?? "", new Uint8Array(bytes).buffer).pipe(
						Effect.tap((file) =>
							keyed((key) =>
								untilAnswered(
									UiRpc.wrap(client.FileAttach({ id: file, homeType: "doc", home: id, key })),
								),
							),
						),
						Effect.map((file) => `/api/files/${file}`),
					)
				const drawn = (id: string, ops: ReadonlyArray<typeof CanvasOp.Type>) =>
					Effect.map(
						untilAnswered(
							UiRpc.wrap(client.DesignEdit({ id, since: Number.MAX_SAFE_INTEGER, ops })),
						),
						({ outcomes }) =>
							outcomes.filter((outcome) => outcome !== "applied" && outcome !== "nothing").length,
					)

				const made = (
					file: string,
					title: string,
					design: MadeDesign,
					pictures: ReadonlyMap<string, Uint8Array>,
					begun: (id: string) => Effect.Effect<void>,
					went: (part: number) => Effect.Effect<void>,
				) =>
					Effect.gen(function* () {
						const id = yield* newId("doc")
						yield* begun(id)
						yield* keyed((key) =>
							untilAnswered(
								UiRpc.wrap(client.DocCreate({ doc: { id, kind: "design", title }, key })),
							),
						)
						const steps = design.pictures.length + design.calls.length + 1
						const done = yield* Ref.make(0)
						const step = Effect.flatMap(
							Ref.updateAndGet(done, (count) => count + 1),
							(count) => went(count / steps),
						)
						const kept = yield* Effect.forEach(
							design.pictures,
							(hash) => {
								const bytes = pictures.get(hash)
								return bytes === undefined
									? Effect.succeed([])
									: attached(id, `Picture ${hash.slice(0, 8)}`, bytes).pipe(
											Effect.map((address) => [[hash, address] as const]),
											Effect.orElseSucceed(() => []),
											Effect.tap(() => step),
										)
							},
							{ concurrency: 4 },
						)
						const at = new Map(kept.flat())
						const { changes, missing } = yield* fonted(id, design.fonts)
						let refused = 0
						const fonts = changes.map((change, nth) => ({ ...change, id: `font:${nth}` }))
						for (const ops of [fonts.slice(0, CANVAS_OPS), ...design.calls]) {
							refused += ops.length === 0 ? 0 : yield* drawn(id, withPictures(ops, at))
							yield* step
						}
						const body = reportOf(file, design.report, {
							lost: design.pictures.length - at.size,
							fonts: missing,
							refused,
						})
						const message = yield* newId("message")
						yield* keyed((key) =>
							untilAnswered(
								UiRpc.wrap(
									client.MessagePost({
										message: { id: message, homeType: "doc", home: id, body },
										key,
									}),
								),
							),
						)
						return id
					})

				return ({ file, title, pages }: OpenAsked) =>
					Stream.callback<Opening, string>((queue) =>
						Effect.gen(function* () {
							const begun = yield* Ref.make<ReadonlyArray<string>>([])
							const say = (said: string, part: number) =>
								Effect.asVoid(Queue.offer(queue, Opening.Going({ said, part })))
							const all = Effect.gen(function* () {
								yield* say("Reading the file", 0)
								const answer = yield* asked(file, pages)
								if (answer._tag !== "Designs") {
									return yield* Effect.fail(UNREAD)
								}
								const { designs, pictures } = answer
								const ids: Array<string> = []
								for (const [at, design] of designs.entries()) {
									const called = titleOf(title, at, designs.length)
									const went = (part: number) =>
										say(`Making ${called}`, (at + part) / designs.length)
									yield* went(0)
									ids.push(
										yield* made(
											file.name,
											called,
											design,
											pictures,
											(id) => Ref.update(begun, (list) => [...list, id]),
											went,
										).pipe(Effect.mapError(failureText)),
									)
								}
								return ids
							})
							const ids = yield* all.pipe(
								Effect.onError(() =>
									Effect.flatMap(Ref.get(begun), (halfMade) =>
										Effect.forEach(
											halfMade,
											(id) =>
												keyed((key) =>
													client.DocEdit({ id, field: "archived", was: false, to: true, key }),
												).pipe(Effect.ignore),
											{ discard: true },
										),
									),
								),
							)
							yield* Queue.offer(queue, Opening.Opened({ ids }))
							yield* Queue.end(queue)
						}),
					)
			})
		}),
	)
}
