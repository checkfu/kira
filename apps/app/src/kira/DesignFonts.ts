import { FontRead, readFont } from "@kira/board/FontFile"
import { kindOfBytes } from "@kira/board/FromWeb"
import { GOOGLE_FONTS_PATH, GoogleFamilies, GoogleFiles } from "@kira/board/GoogleFonts"
import { Id } from "@kira/board/Values"
import { Effect, Schedule, Schema } from "effect"
import { SecureRandom } from "effect/crypto"
import { HttpClient, HttpClientResponse } from "effect/http"
import { Query, UiRpc, UiSchema } from "effect/ui"
import { AppCommand } from "../AppCommand.ts"
import { KiraClient } from "./Client.ts"
import { filesOfFamily } from "./ComputerFonts.ts"
import { bytesOf, FilesOf, makeUpload, uploadRefused } from "./Messages.ts"
import { failureText } from "./Selectors.ts"

// Fonts brought to a design and kept with it, so everyone who opens it has them, and so has what
// is saved from it. They come as files, from Google through kira's server, or off this computer.

/** Where fonts are brought from. */
export const FontsFrom = UiSchema.TaggedEnum({
	Files: { files: Schema.Array(Schema.instanceOf(globalThis.File)) },
	Google: { family: Schema.String },
	Computer: { family: Schema.String },
})
export type FontsFrom = typeof FontsFrom.Type

/** How a font file went. */
export const BroughtFont = UiSchema.TaggedEnum({
	/** kept, under this file's id; `read` is what the file says of itself, where it could be read */
	Stored: { name: Schema.String, file: Schema.String, read: Schema.NullOr(FontRead) },
	/** not kept, and why, in words for the person */
	Missed: { name: Schema.String, reason: Schema.String },
})
export type BroughtFont = typeof BroughtFont.Type

/** The families Google gives away, the most used first, as kira's server reads them. */
export const makeGoogleFamilies = Effect.map(HttpClient.HttpClient, (http) =>
	HttpClient.filterStatusOk(http)
		.get(GOOGLE_FONTS_PATH)
		.pipe(
			Effect.flatMap(HttpClientResponse.schemaBodyJson(GoogleFamilies)),
			Effect.retry({ times: 2, schedule: Schedule.exponential("300 millis") }),
			Effect.mapError(() => "unread" as const),
		),
)

/** Those families. Read when a font menu is first opened. */
export class GoogleFonts extends Query.Service<GoogleFonts>()("kira/GoogleFonts", {
	success: GoogleFamilies,
	error: Schema.Literal("unread"),
	staleTime: "1 day",
}) {
	static readonly layer = this.toLayer(Effect.map(makeGoogleFamilies, (read) => () => read))
}

/** A font that could not be read or kept, said in its place. */
const missed = (name: string) =>
	Effect.catch((error: Parameters<typeof failureText>[0]) =>
		Effect.succeed(BroughtFont.Missed({ name, reason: failureText(error) })),
	)

/**
 * Finds the font files, reads what each says of itself, and keeps it with the design. Never
 * fails: one that could not be read or kept is said so, in its place, and the rest are kept.
 */
export const makeFontKeeper = Effect.gen(function* () {
	const random = yield* SecureRandom.SecureRandom
	const client = yield* KiraClient
	const http = (yield* HttpClient.HttpClient).pipe(HttpClient.filterStatusOk)
	const upload = yield* makeUpload
	const at = (name: string, uri: string) => ({
		name,
		bytes: http.get(uri).pipe(
			Effect.flatMap((got) => got.arrayBuffer),
			Effect.mapError(() => uploadRefused("It couldn't be read.")),
		),
	})
	const found = (from: FontsFrom) =>
		FontsFrom.match(from, {
			Files: ({ files }) =>
				Effect.succeed(files.map((file) => ({ name: file.name, bytes: bytesOf(file) }))),
			Google: ({ family }) =>
				http.get(`${GOOGLE_FONTS_PATH}/${encodeURIComponent(family)}`).pipe(
					Effect.flatMap(HttpClientResponse.schemaBodyJson(GoogleFiles)),
					Effect.mapBoth({
						onSuccess: (files) => files.map(({ name, uri }) => at(name, uri)),
						onFailure: () => uploadRefused("It couldn't be read from Google just now."),
					}),
				),
			Computer: ({ family }) =>
				filesOfFamily(family).pipe(
					Effect.mapBoth({
						onSuccess: (files) =>
							files.map(({ name, bytes }) => ({
								name,
								bytes: Effect.mapError(bytes, () => uploadRefused("It couldn't be read.")),
							})),
						onFailure: () => uploadRefused("The browser didn't hand it over."),
					}),
				),
		})
	const keep = (id: string, name: string, bytes: ArrayBuffer) =>
		Effect.gen(function* () {
			const held = new Uint8Array(bytes)
			const kind = kindOfBytes(held, "font")
			if (kind === undefined) {
				return yield* uploadRefused("It isn't a WOFF2, WOFF, TTF or OTF font on its own.")
			}
			const read = yield* readFont(held)
			const file = yield* upload(name, kind, bytes)
			const key = yield* random.uuidV4()
			yield* UiRpc.wrap(client.FileAttach({ id: file, homeType: "doc", home: id, key }))
			return BroughtFont.Stored({ name, file, read: read ?? null })
		})
	return ({ id, from }: { readonly id: string; readonly from: FontsFrom }) =>
		found(from).pipe(
			Effect.flatMap(
				Effect.forEach(
					({ name, bytes }) =>
						bytes.pipe(
							Effect.flatMap((held) => keep(id, name, held)),
							missed(name),
						),
					{ concurrency: 4 },
				),
			),
			Effect.catch((error) =>
				Effect.succeed([
					BroughtFont.Missed({
						name: from._tag === "Files" ? "The font" : from.family,
						reason: failureText(error),
					}),
				]),
			),
		)
})

/** Brings a design fonts, each kept with it. */
export class BringFonts extends AppCommand.Service<BringFonts>()("kira/BringFonts", {
	args: { id: Id, from: FontsFrom },
	success: Schema.Array(BroughtFont),
	error: Schema.Never,
	invalidates: ({ id }) => [FilesOf.entry({ homeType: "doc", home: id })],
}) {
	static readonly layer = this.toLayer(makeFontKeeper)
}
