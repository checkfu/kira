import type { FontSource } from "@kira/board/FontFile"
import {
	appFacesIn,
	heldWithin,
	stillPage,
	stillSaid,
	STILL_CUT,
	STILL_READY,
	storedIn,
} from "@kira/board/LookDocument"
import type { HeldFont, Lettered } from "@kira/board/LookDocument"
import { LayerDrawn, LOOK_BYTES } from "@kira/board/Looks"
import type { LayoutLook, PictureLook, ThumbLook } from "@kira/board/Looks"
import { refusal } from "@kira/board/Refused"
import type { Refused } from "@kira/board/Refused"
import type { Actor } from "@kira/board/Values"
import * as Clock from "effect/Clock"
import { SecureRandom } from "effect/crypto"
import * as Config from "effect/Config"
import * as Effect from "effect/Effect"
import { Base64 } from "effect/encoding"
import * as Option from "effect/Option"
import * as Schema from "effect/Schema"
import * as Semaphore from "effect/Semaphore"
import { NOT_DRAWN, pngSizeOf, thumbOf } from "./Looks.ts"
import type { LookAnswer } from "./Looks.ts"

/**
 * A design drawn by a browser of the server's own, for an agent's look with nobody there. The
 * deployment asks for one (KIRA_DESIGN_BROWSER); it is Cloudflare's, and paid for by the hour past a
 * free allowance, so few looks are drawn at once and only so many a minute.
 *
 * The browser is given one page that holds all it draws (LookDocument.ts) and is not let onto the
 * network: the page's own policy fetches nothing, and the browser is told to refuse every request.
 */

/** The browser gave no answer: it is away, over its limits, or found nothing to draw. */
export class BrowserSilent extends Schema.TaggedError<
	BrowserSilent,
	{ readonly brand: unique symbol }
>()("BrowserSilent", {
	message: Schema.String,
}) {}

/** A page to draw, as the browser is asked for it. */
export interface StillAsked {
	readonly html: string
	readonly viewport: {
		readonly width: number
		readonly height: number
		readonly deviceScaleFactor: number
	}
	readonly waitForSelector: { readonly selector: string; readonly timeout: number }
	readonly rejectRequestPattern: Array<string>
	readonly cacheTTL: number
}

/** What a browser is asked for: a page's HTML once it is ready, a picture of a part of it, or its PDF. */
export interface StillBrowser {
	readonly content: (asked: StillAsked) => Effect.Effect<string, BrowserSilent>
	readonly screenshot: (
		asked: StillAsked & {
			readonly selector: string
			readonly screenshotOptions: {
				readonly type: "png" | "jpeg" | "webp"
				readonly omitBackground: boolean
				readonly quality?: number
			}
		},
	) => Effect.Effect<Uint8Array, BrowserSilent>
	/** the page as a PDF, its sheets of the size the page itself names */
	readonly pdf: (
		asked: StillAsked & {
			readonly emulateMediaType: "screen"
			readonly pdfOptions: { readonly preferCSSPageSize: true; readonly printBackground: true }
		},
	) => Effect.Effect<Uint8Array, BrowserSilent>
}

/** Whether the deployment asked for a browser: only `on` does, and by default there is none. */
export const browserAsked = Effect.map(
	Config.option(Config.String("KIRA_DESIGN_BROWSER")),
	(said) => Option.isSome(said) && said.value.trim() === "on",
)

/** A font of the app's own, its bytes read when a look has a letter of it. */
interface OwnFace extends Lettered {
	readonly weight: string
	readonly data: Effect.Effect<Uint8Array>
}

/** What a layer is saved as that an open page isn't asked for. */
export type SavedAs = "png" | "jpg" | "webp" | "pdf"

/** `by`: who looks. A stored file they may not read is left out. */
export interface LookBrowser {
	readonly look: (
		asked: PictureLook | LayoutLook | ThumbLook,
		by: Actor,
	) => Effect.Effect<LookAnswer, Refused>
	/** A layer as a file, at the scale asked and no other; undefined when it couldn't be drawn. */
	readonly save: (
		asked: PictureLook,
		as: SavedAs,
		by: Actor,
	) => Effect.Effect<Uint8Array | undefined, Refused>
	/** A page that says what it found (`data-look`), as wide as asked: that, or undefined if it said nothing. */
	readonly told: (html: string, width: number) => Effect.Effect<string | undefined, Refused>
}

/** How many looks a workspace has drawn for it in a minute, and how many at once. */
const IN_A_MINUTE = 20
const AT_ONCE = 2
const MINUTE = 60_000
/** How long the page has to be ready, and the whole of a look to be answered. */
const READY_WITHIN = 15_000
/** How good a picture that loses detail is, of 100: as one saved from a page is. */
const QUALITY = 92
const ANSWERED_WITHIN = "40 seconds"
/** How much a page holds of its pictures as bytes: its answer carries them back. */
const HELD_MOST = 8 * 1024 * 1024
/** How many times a picture that was too large, or not drawn, is asked for again at half its scale. */
const SMALLER = 2
/** What a layer sized by the window sees as the window. */
const WINDOW = { width: 1440, height: 900 }
/** Everything a page could ask the network for. */
const ANY_SITE = ["^(?:https?|wss?|ftp|file):"]

const readMeasured = Schema.decodeUnknownOption(
	Schema.fromJsonString(Schema.TaggedStruct("Layout", { layers: Schema.Array(LayerDrawn) })),
)

const asData = (kind: string, bytes: Uint8Array) => `data:${kind};base64,${Base64.encode(bytes)}`

/** A page as the browser is given it, drawn at `scale`. */
const givenTo = (html: string, scale: number): StillAsked => ({
	html,
	viewport: { ...WINDOW, deviceScaleFactor: scale },
	waitForSelector: { selector: STILL_READY, timeout: READY_WITHIN },
	rejectRequestPattern: ANY_SITE,
	// a design is its workspace's alone: nothing of it is kept to answer another with
	cacheTTL: 0,
})

export const makeLookBrowser = (
	browser: StillBrowser,
	/** a stored file's bytes and kind, by its address; undefined for one that can't be read */
	stored: (
		address: string,
		by: Actor,
	) => Effect.Effect<{ readonly bytes: Uint8Array; readonly kind: string } | undefined>,
	own: ReadonlyArray<OwnFace>,
): LookBrowser => {
	const turns = Semaphore.makeUnsafe(AT_ONCE)
	let drawn: ReadonlyArray<number> = []

	/** The page a look is, with what it draws read into it. */
	const pageFor = (asked: PictureLook | LayoutLook, by: Actor, paper = false) =>
		Effect.gen(function* () {
			const files = yield* Effect.forEach(storedIn(asked.html), (address) =>
				Effect.map(stored(address, by), (file) =>
					file === undefined ? [] : [[address, asData(file.kind, file.bytes)] as const],
				),
			)
			const named = asked.fonts.filter((font) => asked.html.includes(font.family))
			const carried = yield* Effect.forEach(named, ({ file: address, ...font }: FontSource) =>
				Effect.map(stored(address, by), (file): ReadonlyArray<HeldFont> =>
					file === undefined ? [] : [{ ...font, data: asData(file.kind, file.bytes) }],
				),
			)
			const faces = yield* Effect.forEach(
				appFacesIn(asked.html, own),
				({ family, weight, range, data }) =>
					Effect.map(data, (bytes): HeldFont => ({
						family,
						weight,
						range,
						data: asData("font/woff2", bytes),
					})),
			)
			const nonce = yield* (yield* SecureRandom.SecureRandom).ulid
			return stillPage(
				asked,
				heldWithin(files.flat(), HELD_MOST),
				[...faces, ...carried.flat()],
				nonce,
				paper,
			)
		}).pipe(Effect.provide(SecureRandom.layerWebCrypto))

	const shot = (asked: PictureLook, type: "png" | "jpeg" | "webp", by: Actor) =>
		Effect.flatMap(pageFor(asked, by), (page) =>
			browser.screenshot({
				...givenTo(page, asked.scale),
				selector: STILL_CUT,
				// a JPEG has no see-through: it is drawn on white
				screenshotOptions: {
					type,
					omitBackground: type !== "jpeg",
					...(type !== "png" && { quality: QUALITY }),
				},
			}),
		)

	/** The picture at one scale; undefined when it is too large there, or can't be drawn. */
	const pictureAt = (asked: PictureLook, by: Actor) =>
		Effect.gen(function* () {
			const bytes = yield* shot(asked, "png", by)
			const size = pngSizeOf(bytes)
			return size === undefined || bytes.length > LOOK_BYTES
				? undefined
				: { bytes, ...size, scale: asked.scale }
		}).pipe(
			Effect.catch((error) =>
				Effect.as(Effect.logInfo("looks: the browser drew no picture", error), undefined),
			),
		)

	const pictured = (asked: PictureLook, by: Actor) =>
		Effect.gen(function* () {
			for (let halved = 0; halved <= SMALLER; halved += 1) {
				const picture = yield* pictureAt({ ...asked, scale: asked.scale / 2 ** halved }, by)
				if (picture !== undefined) {
					return { _tag: "Drawn" as const, picture }
				}
			}
			return NOT_DRAWN
		})

	const measured = (asked: LayoutLook, by: Actor) =>
		Effect.gen(function* () {
			const content = yield* browser.content(givenTo(yield* pageFor(asked, by), 1))
			const told = readMeasured(stillSaid(content))
			return Option.isSome(told) ? { _tag: "Told" as const, told: told.value } : NOT_DRAWN
		})

	const saved = (asked: PictureLook, as: SavedAs, by: Actor) =>
		as === "pdf"
			? Effect.flatMap(pageFor(asked, by, true), (page) =>
					browser.pdf({
						...givenTo(page, 1),
						emulateMediaType: "screen",
						pdfOptions: { preferCSSPageSize: true, printBackground: true },
					}),
				)
			: shot(asked, as === "jpg" ? "jpeg" : as, by)

	const answerTo = (
		asked: PictureLook | LayoutLook | ThumbLook,
		by: Actor,
	): Effect.Effect<LookAnswer, BrowserSilent> => {
		switch (asked._tag) {
			case "Picture":
				return pictured(asked, by)
			case "Layout":
				return measured(asked, by)
			case "Thumb":
				return Effect.map(shot({ ...asked, _tag: "Picture" }, "webp", by), thumbOf)
		}
	}

	/** Work in the browser, in its turn and within its bounds; undefined when it came to nothing. */
	const bounded = <A>(
		work: Effect.Effect<A, BrowserSilent>,
		busy = `No open page drew this design, and kira's own browser draws ${IN_A_MINUTE} looks a minute for a workspace. Try again in a minute, or read the design's html.`,
	) =>
		Effect.gen(function* () {
			const now = yield* Clock.currentTimeMillis
			drawn = drawn.filter((at) => at > now - MINUTE)
			if (drawn.length >= IN_A_MINUTE) {
				return yield* refusal("Unavailable", busy)
			}
			drawn = [...drawn, now]
			return yield* turns
				.withPermits(1)(work)
				.pipe(
					Effect.timeoutOption(ANSWERED_WITHIN),
					Effect.map(Option.getOrUndefined),
					Effect.catchCause((cause) =>
						Effect.as(
							Effect.logWarning("looks: the browser couldn't draw a design", cause),
							undefined,
						),
					),
				)
		})

	return {
		look: (asked, by) => Effect.map(bounded(answerTo(asked, by)), (answer) => answer ?? NOT_DRAWN),
		save: (asked, as, by) => bounded(saved(asked, as, by)),
		told: (html, width) => {
			const asked = givenTo(html, 1)
			return bounded(
				Effect.map(
					browser.content({ ...asked, viewport: { ...asked.viewport, width } }),
					stillSaid,
				),
				`kira's own browser draws ${IN_A_MINUTE} pages a minute for a workspace. Try again in a minute.`,
			)
		},
	}
}
