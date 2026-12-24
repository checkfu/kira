import type { Board } from "@kira/board/Board"
import type { DoorCall } from "@kira/board/Door"
import { LayerDrawnAsked } from "@kira/board/DoorSchemasActs"
import {
	ATTACHED_BYTES,
	attachedName,
	BROUGHT,
	BROUGHT_BYTES,
	kindOfAttached,
	kindOfBytes,
	nameOf,
	picturesIn,
	webAddress,
	withDrawings,
	withFiles,
} from "@kira/board/FromWeb"
import type { Unread, Wanted } from "@kira/board/FromWeb"
import { asking } from "@kira/board/Refused"
import { captureKey, WIDTH } from "@kira/board/WebPage"
import type { Captured } from "@kira/board/WebPage"
import type { Refused } from "@kira/board/Refused"
import { SecureRandom } from "effect/crypto"
import { Base64 } from "effect/encoding"
import type * as Duration from "effect/Duration"
import * as Effect from "effect/Effect"
import * as Headers from "effect/http/Headers"
import * as Option from "effect/Option"
import * as Result from "effect/Result"
import * as Stream from "effect/Stream"
import * as Schema from "effect/Schema"
import type { CapturePage } from "./CapturePage.ts"
import { outside } from "./Outside.ts"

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
class NotBrought extends Schema.TaggedError<NotBrought, { readonly brand: unique symbol }>()(
	"NotBrought",
	{ why: Schema.String },
) {}

const MB = 1024 * 1024
const tooBig = (most: number) => new NotBrought({ why: `it is more than ${most / MB} MB` })
const NOT_PUBLIC = new NotBrought({ why: "only an https address on the public web is read" })
const UNREAD = new NotBrought({ why: "the site couldn't be read" })
const WRONG_KIND: Readonly<Record<Wanted, NotBrought>> = {
	picture: new NotBrought({ why: "it isn't a PNG, JPEG, GIF, WebP or AVIF picture" }),
	font: new NotBrought({ why: "it isn't a WOFF2, WOFF, TTF or OTF font file" }),
}

/**
 * What a site sends, or undefined once it is more than `most`, and no more of it is read. Counted as
 * it comes: a site may say nothing of its size, or say it wrong.
 */
export const readUpTo = <E, R>(sent: Stream.Stream<Uint8Array, E, R>, most: number) => {
	let size = 0
	return sent.pipe(
		Stream.takeUntil((part) => (size += part.length) > most),
		Stream.mkUint8Array,
		Effect.map((bytes) => (size > most ? undefined : bytes)),
	)
}

const readAt = Effect.fn("FromWeb.bytesAt")(function* (address: string, most: number) {
	const http = yield* outside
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
		const bytes = yield* readUpTo(response.stream, most)
		if (bytes === undefined) {
			return yield* tooBig(most)
		}
		return { bytes, url, headers: response.headers }
	}
	return yield* new NotBrought({ why: "the site sends on too many times" })
})

/** A file's bytes and headers from its address, redirects followed here so each is checked. */
export const bytesAt = (
	address: string,
	most: number = BROUGHT_BYTES,
	within: Duration.Input = READ_WITHIN,
) =>
	readAt(address, most).pipe(
		Effect.timeoutOrElse({
			duration: within,
			orElse: () => Effect.fail(new NotBrought({ why: "the site didn't answer in time" })),
		}),
		// an error's own text is the site's: what is said of it is fixed words
		Effect.mapError((error) => (error._tag === "NotBrought" ? error : UNREAD)),
	)

const readAttached = Schema.decodeUnknownOption(
	Schema.Struct({
		issue: Schema.optional(Schema.String),
		project: Schema.optional(Schema.String),
		doc: Schema.optional(Schema.String),
		message: Schema.optional(Schema.String),
		address: Schema.optional(Schema.String),
		data: Schema.optional(Schema.String),
		drawn: Schema.optional(LayerDrawnAsked),
		name: Schema.optional(Schema.String),
		file: Schema.optional(Schema.String),
	}),
)

const NOT_ATTACHED_KIND = new NotBrought({
	why: "it isn't a PNG, JPEG, GIF or WebP picture, a PDF, or plain text",
})

/** The bytes of base64 data an agent sent, which may carry a data address's start. */
const decoded = (data: string) =>
	Effect.gen(function* () {
		// the text is a third longer than its bytes: refused before anything is decoded
		if (data.length > Math.ceil((ATTACHED_BYTES * 4) / 3) + 4) {
			return yield* tooBig(ATTACHED_BYTES)
		}
		const text = data.replace(/^data:[^,]*;base64,/u, "")
		const bytes = Base64.decode(text.trim())
		if (Result.isFailure(bytes)) {
			return yield* new NotBrought({ why: "data isn't valid base64" })
		}
		if (bytes.success.length > ATTACHED_BYTES) {
			return yield* tooBig(ATTACHED_BYTES)
		}
		return { bytes: bytes.success, fallback: "" }
	})

/** The bytes of a picture written into a page. */
const inData = (address: string) =>
	Effect.mapError(
		Effect.fromResult(Base64.decode(address.replace(/^data:[^,]*;base64,/u, ""))),
		() => UNREAD,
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
interface BroughtIn {
	/** each command's input, in the order they were given */
	readonly inputs: ReadonlyArray<unknown>
	readonly unread: Unread
	/** the page a DesignCapture names, by `captureKey`; undefined where nothing here lays one out */
	readonly captured: ReadonlyMap<string, Captured> | undefined
	readonly files: ReadonlyArray<Brought>
}

/** Keeps a file's bytes in the bucket under a key; false when they could not be kept. */
export type Keep = (key: string, bytes: Uint8Array, kind: string) => Effect.Effect<boolean>

const refused = <A>(work: () => A) =>
	Effect.mapError(asking(work), (why) => new NotBrought({ why: why.message }))

const readDrawing = Schema.decodeUnknownOption(Schema.Struct({ html: Schema.String }))
const readFont = Schema.decodeUnknownOption(Schema.Struct({ from: Schema.String }))

const readCapture = Schema.decodeUnknownOption(
	Schema.Struct({ address: Schema.String, width: Schema.optional(Schema.Int) }),
)

/** How many pictures one page brings in, and how long those not read yet may take. */
const CAPTURED_PICTURES = 60
const CAPTURED_WITHIN = "15 seconds"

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
	/** whether the command is an AttachFile to read the bytes of: not refused at the gate, not run before */
	attaches: (asked: Asked, call: DoorCall) => boolean,
	/** a design's layer as a file, and its name */
	draw: (
		asked: LayerDrawnAsked,
		call: DoorCall,
	) => Effect.Effect<{ readonly bytes: Uint8Array; readonly name: string }, Refused>,
	/** a page of another site laid out; undefined where the deployment has no browser */
	capture?: CapturePage,
) => {
	/** An address read and kept as a file attached to the design: the file's id. */
	const bring = (address: string, wanted: Wanted, design: string, id: string, call: DoorCall) =>
		Effect.flatMap(bytesAt(address), ({ bytes, url }) => hold(bytes, url, wanted, design, id, call))
	/** Bytes read from an address, kept as a file attached to the design: the file's id. */
	const hold = (
		bytes: Uint8Array,
		url: URL,
		wanted: Wanted,
		design: string,
		id: string,
		call: DoorCall,
	) =>
		Effect.gen(function* () {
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

	/** A page of another site as the board draws it: laid out, its pictures files of the design's. */
	const captured = (
		lay: CapturePage,
		address: string,
		width: number,
		design: string,
		call: DoorCall,
	) =>
		Effect.gen(function* () {
			const page = yield* lay(address, width)
			const html = withDrawings(page.html, page.drawings)
			const kept = new Map<string, string>()
			const files: Array<Brought> = []
			const wanted = picturesIn(html)
			yield* Effect.forEach(
				wanted.slice(0, CAPTURED_PICTURES),
				(each, at) => {
					const id = `${call.newId("attachment")}_page_${at}`
					const written = each.startsWith("data:")
					const held = page.pictures.get(each)
					return Effect.match(
						written || held !== undefined
							? Effect.flatMap(held === undefined ? inData(each) : Effect.succeed(held), (bytes) =>
									// one written into the page has no name of its own
									hold(
										bytes,
										new URL(written ? "/" : each, page.base),
										"picture",
										design,
										id,
										call,
									),
								)
							: bring(each, "picture", design, id, call),
						{
							onSuccess: (file) => {
								files.push({ id: file, design })
								kept.set(each, `/api/files/${file}`)
							},
							onFailure: () => undefined,
						},
					)
				},
				{ concurrency: 6, discard: true },
			).pipe(Effect.timeoutOption(CAPTURED_WITHIN))
			const missed = wanted.length - kept.size
			return {
				files,
				page: {
					_tag: "Laid" as const,
					html: withFiles(html, kept),
					base: page.base,
					left: [
						...page.left,
						...(missed === 0
							? []
							: [
									missed === 1
										? "a picture that couldn't be read"
										: `${missed} pictures that couldn't be read`,
								]),
					],
				},
			}
		})

	const drawnFile = (asked: LayerDrawnAsked, call: DoorCall) =>
		draw(asked, call).pipe(
			Effect.mapError(({ message }) => new NotBrought({ why: message.replace(/\.$/u, "") })),
			Effect.filterOrFail(
				({ bytes }) => bytes.length <= ATTACHED_BYTES,
				() => tooBig(ATTACHED_BYTES),
			),
			Effect.map(({ bytes, name }) => ({ bytes, fallback: name })),
		)

	/**
	 * The bytes of an AttachFile, read from its address, decoded from its data or drawn from a design, kept as an upload
	 * of the caller's own (the board attaches it, as the same caller, within the hour): the input with
	 * the file's id in place of the bytes. What was not brought in says why, and keeps the input.
	 */
	const attachment = (input: unknown, call: DoorCall) =>
		Effect.gen(function* () {
			const given = Option.getOrUndefined(readAttached(input))
			// the board says what is wrong with an input that names no bytes, both, or a file already
			if (
				given === undefined ||
				given.file !== undefined ||
				[given.address, given.data, given.drawn].filter((source) => source !== undefined).length !==
					1
			) {
				return input
			}
			const read: { readonly bytes: Uint8Array; readonly fallback: string } =
				given.drawn !== undefined
					? yield* drawnFile(given.drawn, call)
					: given.address === undefined
						? yield* decoded(given.data ?? "")
						: yield* bytesAt(given.address, ATTACHED_BYTES).pipe(
								Effect.map(({ bytes, url }) => ({ bytes, fallback: nameOf(url, "") })),
							)
			const kind = kindOfAttached(read.bytes)
			if (kind === undefined) {
				return yield* NOT_ATTACHED_KIND
			}
			const digest = hexOf(
				yield* Effect.promise(() => crypto.subtle.digest("SHA-256", new Uint8Array(read.bytes))),
			)
			const blob = (yield* (yield* SecureRandom.SecureRandom).ulid).toLowerCase()
			const id = call.newId("attachment")
			const key = yield* refused(() =>
				board.files.begin(
					{
						id,
						name: attachedName(
							given.name,
							read.fallback === "" ? kind.replace("/", ".") : read.fallback,
						),
						kind,
						size: read.bytes.length,
						digest,
					},
					`files/${blob}`,
					call.actor,
				),
			)
			if (!(yield* keep(key, read.bytes, kind))) {
				board.files.abandon(id)
				return yield* new NotBrought({ why: "its bytes couldn't be kept just now" })
			}
			const { address: _address, data: _data, drawn: _drawn, ...rest } = given
			return { ...rest, file: id }
		}).pipe(Effect.provide(SecureRandom.layerWebCrypto))

	return {
		/** Reads every address these commands name, one after another, and puts the files in their place. */
		bringIn: (commands: ReadonlyArray<Asked>, call: DoorCall): Effect.Effect<BroughtIn> =>
			Effect.gen(function* () {
				const unread = new Map<string, string>()
				const files: Array<Brought> = []
				let asked = 0
				const inputs: Array<unknown> = []
				const pages = new Map<string, Captured>()
				for (const one of commands) {
					if (one.command === "DesignCapture") {
						inputs.push(one.input)
						const design = into(one, call)
						const given = Option.getOrUndefined(readCapture(one.input))
						if (capture === undefined || design === undefined || given === undefined) {
							continue
						}
						const width = Math.min(WIDTH.most, Math.max(WIDTH.least, given.width ?? WIDTH.usual))
						const key = captureKey(given.address, given.width)
						if (pages.size > 0) {
							if (!pages.has(key)) {
								pages.set(key, {
									_tag: "Not",
									why: "One call brings in one page: send the next in another.",
								})
							}
							continue
						}
						pages.set(
							key,
							yield* Effect.match(captured(capture, given.address, width, design, call), {
								onSuccess: (done): Captured => {
									files.push(...done.files)
									return done.page
								},
								onFailure: ({ why }): Captured => ({ _tag: "Not", why }),
							}),
						)
						continue
					}
					if (attaches(one, call)) {
						asked += 1
						const brought =
							asked > BROUGHT
								? Effect.fail(new NotBrought({ why: `one call brings in ${BROUGHT} at most` }))
								: attachment(one.input, call)
						const given = Option.getOrUndefined(readAttached(one.input))
						inputs.push(
							yield* Effect.match(brought, {
								onSuccess: (done) => done,
								onFailure: ({ why }) => {
									unread.set(given?.address ?? (given?.drawn === undefined ? "data" : "drawn"), why)
									return one.input
								},
							}),
						)
						continue
					}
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
				return { inputs, unread, captured: capture === undefined ? undefined : pages, files }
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
