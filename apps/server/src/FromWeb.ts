import type { Board } from "@kira/board/Board"
import type { DoorCall } from "@kira/board/Door"
import {
	BROUGHT,
	BROUGHT_BYTES,
	kindOfBytes,
	nameOf,
	picturesIn,
	webAddress,
	withFiles,
} from "@kira/board/FromWeb"
import type { Unread, Wanted } from "@kira/board/FromWeb"
import { asking } from "@kira/board/Refused"
import { SecureRandom } from "effect/crypto"
import * as Data from "effect/Data"
import * as Effect from "effect/Effect"
import * as FetchHttpClient from "effect/http/FetchHttpClient"
import * as Headers from "effect/http/Headers"
import * as HttpClient from "effect/http/HttpClient"
import * as Option from "effect/Option"
import * as Stream from "effect/Stream"
import * as Schema from "effect/Schema"

/**
 * Reads the pictures and fonts an agent names by a web address, and keeps each as a file of the
 * design's, before the board runs the command (@kira/board/FromWeb has the rules).
 *
 * Only an address on the public web is read: by its name here, and by the Worker's own flag
 * (global_fetch_strictly_public) whatever the name leads to. Nothing of the caller's goes with
 * the request, every redirect is checked as the first address was, and what a file is comes
 * from its bytes, never from what the site says.
 */

/** How long a site has to send a whole file, and how many times it may send us on. */
const READ_WITHIN = "10 seconds"
const REDIRECTS = 3

/** Why an address was not brought in, in words for the agent. */
class NotBrought extends Data.TaggedError("NotBrought")<{ readonly why: string }> {}

const MB = 1024 * 1024
const TOO_BIG = new NotBrought({ why: `it is more than ${BROUGHT_BYTES / MB} MB` })
const NOT_PUBLIC = new NotBrought({ why: "only an https address on the public web is read" })
const UNREAD = new NotBrought({ why: "the site couldn't be read" })
const WRONG_KIND: Readonly<Record<Wanted, NotBrought>> = {
	picture: new NotBrought({ why: "it isn't a PNG, JPEG, GIF, WebP or AVIF picture" }),
	font: new NotBrought({ why: "it isn't a WOFF2, WOFF, TTF or OTF font file" }),
}

/** A file's bytes and headers from its address, redirects followed here so each is checked. */
export const bytesAt = (address: string) =>
	Effect.gen(function* () {
		const http = yield* HttpClient.HttpClient
		let url = webAddress(address)
		for (let sent = 0; sent <= REDIRECTS; sent += 1) {
			if (url === undefined) {
				return yield* NOT_PUBLIC
			}
			const response = yield* http.get(url)
			const next = Headers.get(response.headers, "location")
			if (response.status >= 300 && response.status < 400 && Option.isSome(next)) {
				url = URL.canParse(next.value, url.href)
					? webAddress(new URL(next.value, url.href).href)
					: undefined
				continue
			}
			if (response.status !== 200) {
				return yield* new NotBrought({ why: `the site answered ${response.status}` })
			}
			const parts: Array<Uint8Array> = []
			let size = 0
			// counted as it comes: a site may say nothing of its size, or say it wrong
			yield* Stream.runForEach(response.stream, (part) => {
				size += part.length
				parts.push(part)
				return size > BROUGHT_BYTES ? Effect.fail(TOO_BIG) : Effect.void
			})
			const bytes = new Uint8Array(size)
			let at = 0
			for (const part of parts) {
				bytes.set(part, at)
				at += part.length
			}
			return { bytes, url, headers: response.headers }
		}
		return yield* new NotBrought({ why: "the site sends on too many times" })
	}).pipe(
		Effect.provide(FetchHttpClient.layer),
		// a redirect comes back as its own answer, to be checked before it is followed
		Effect.provideService(FetchHttpClient.RequestInit, { redirect: "manual" }),
		Effect.timeoutOrElse({
			duration: READ_WITHIN,
			orElse: () => Effect.fail(new NotBrought({ why: "the site didn't answer in time" })),
		}),
		// an error's own text is the site's: what is said of it is fixed words
		Effect.mapError((error) => (error._tag === "NotBrought" ? error : UNREAD)),
	)

const hexOf = (bytes: ArrayBuffer): string =>
	[...new Uint8Array(bytes)].map((byte) => byte.toString(16).padStart(2, "0")).join("")

/** One command as the door takes it. */
interface Asked {
	readonly command: string
	readonly input: unknown
	readonly key?: string | undefined
}

/** A file kept on a design for this call. */
interface Brought {
	readonly id: string
	readonly design: string
}

/** What came of reading the commands' addresses: what the board runs, and what it needs to say. */
export interface BroughtIn {
	/** each command's input, in the order they were given */
	readonly inputs: ReadonlyArray<unknown>
	readonly unread: Unread
	readonly files: ReadonlyArray<Brought>
}

/** Keeps a file's bytes in the bucket under a key; false when they could not be kept. */
export type Keep = (key: string, bytes: Uint8Array, kind: string) => Effect.Effect<boolean>

const refused = <A>(work: () => A) =>
	Effect.mapError(asking(work), (why) => new NotBrought({ why: why.message }))

const readDrawing = Schema.decodeUnknownOption(Schema.Struct({ html: Schema.String }))
const readFont = Schema.decodeUnknownOption(Schema.Struct({ from: Schema.String }))

/** The HTML a command draws, when its input has it. */
const drawnIn = (input: unknown) => Option.getOrUndefined(readDrawing(input))?.html

/** Where a command's font is, when its input says. */
const fontIn = (input: unknown) => Option.getOrUndefined(readFont(input))?.from

/** A command's input with one of its fields written anew, and all else as it was sent. */
const written = (input: unknown, field: { readonly html: string } | { readonly from: string }) =>
	typeof input === "object" && input !== null ? { ...input, ...field } : field

export const makeFromWeb = (
	board: Pick<Board, "files" | "designs">,
	keep: Keep,
	/** the design a command may bring files into: none when the board would refuse it, or ran it */
	into: (asked: Asked, call: DoorCall) => string | undefined,
) => {
	/** An address read and kept as a file attached to the design: the file's id. */
	const bring = (address: string, wanted: Wanted, design: string, id: string, call: DoorCall) =>
		Effect.gen(function* () {
			const { bytes, url } = yield* bytesAt(address)
			const kind = kindOfBytes(bytes, wanted)
			if (kind === undefined) {
				return yield* WRONG_KIND[wanted]
			}
			const digest = hexOf(
				yield* Effect.promise(() => crypto.subtle.digest("SHA-256", new Uint8Array(bytes))),
			)
			const blob = (yield* (yield* SecureRandom.SecureRandom).ulid).toLowerCase()
			const key = yield* refused(() =>
				board.files.begin(
					{ id, name: nameOf(url, kind), kind, size: bytes.length, digest },
					`files/${blob}`,
					call.actor,
				),
			)
			if (!(yield* keep(key, bytes, kind))) {
				board.files.abandon(id)
				return yield* new NotBrought({ why: "its bytes couldn't be kept just now" })
			}
			yield* refused(() => board.files.attach(id, "doc", design, call.actor, `${id}:attach`))
			return id
		}).pipe(Effect.provide(SecureRandom.layerWebCrypto))

	return {
		/** Reads every address these commands name, one after another, and puts the files in their place. */
		bringIn: (commands: ReadonlyArray<Asked>, call: DoorCall): Effect.Effect<BroughtIn> =>
			Effect.gen(function* () {
				const unread = new Map<string, string>()
				const files: Array<Brought> = []
				let asked = 0
				const inputs: Array<unknown> = []
				for (const one of commands) {
					const design = into(one, call)
					const html = one.command === "DesignDraw" ? drawnIn(one.input) : undefined
					const from = one.command === "DesignSetFont" ? fontIn(one.input) : undefined
					const wanted: ReadonlyArray<string> =
						html !== undefined
							? picturesIn(html)
							: from !== undefined && !from.startsWith("/")
								? [from]
								: []
					if (design === undefined || wanted.length === 0) {
						inputs.push(one.input)
						continue
					}
					const found = new Map<string, string>()
					for (const address of wanted) {
						asked += 1
						const id = `${call.newId("attachment")}_${asked}`
						const brought =
							asked > BROUGHT
								? Effect.fail(new NotBrought({ why: `one call brings in ${BROUGHT} at most` }))
								: bring(address, html === undefined ? "font" : "picture", design, id, call)
						yield* Effect.match(brought, {
							onSuccess: (file) => {
								files.push({ id: file, design })
								found.set(address, `/api/files/${file}`)
							},
							onFailure: ({ why }) => {
								unread.set(address, why)
							},
						})
					}
					inputs.push(
						html !== undefined
							? written(one.input, { html: withFiles(html, found) })
							: from !== undefined
								? written(one.input, { from: found.get(from) ?? from })
								: one.input,
					)
				}
				return { inputs, unread, files }
			}),

		/** Puts away what was brought in for a command that then didn't use it: it was refused. */
		putAway: (files: ReadonlyArray<Brought>, call: DoorCall) =>
			Effect.forEach(
				files.filter(({ id, design }) => !board.designs.shows(design, `/api/files/${id}`)),
				({ id }) =>
					Effect.ignore(asking(() => board.files.edit(id, false, true, call.actor, `${id}:away`))),
				{ discard: true },
			),
	}
}
export type FromWeb = ReturnType<typeof makeFromWeb>
