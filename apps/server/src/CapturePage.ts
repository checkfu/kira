import { fromHtml } from "@kira/board/CanvasHtml"
import type { Refused } from "@kira/board/Refused"
import { resolveGiven } from "@kira/board/ResolveGiven"
import { picturesIn } from "@kira/board/FromWeb"
import { imagesNamed } from "@kira/board/WebPage"
import { layPage } from "@kira/board/WebPageLay"
import { SecureRandom } from "effect/crypto"
import { Base64 } from "effect/encoding"
import * as Effect from "effect/Effect"
import * as Option from "effect/Option"
import * as Result from "effect/Result"
import * as Schema from "effect/Schema"
import type { LookBrowser } from "./LookBrowser.ts"
import type { WebPages } from "./WebPageRoutes.ts"

/**
 * A page of another site laid out for an agent, with nobody there. The server reads the page, its
 * sheets and its pictures, each checked as any address is (WebPageRoutes.ts), and its own browser
 * is given all of it as one page that may ask the network for nothing. So the browser never goes to
 * an address a site chose, and none of the site's scripts run in it.
 */

/** A page laid out: its layers as HTML, and its pictures by the addresses that HTML says. */
export interface LaidOut {
	readonly html: string
	readonly base: string
	readonly left: ReadonlyArray<string>
	readonly pictures: ReadonlyMap<string, Uint8Array>
	/** those that are drawings, as their markup */
	readonly drawings: ReadonlyMap<string, string>
}

/** Why a page was not brought in, in words for the agent. */
class NotLaidOut extends Schema.TaggedError<NotLaidOut, { readonly brand: unique symbol }>()(
	"NotLaidOut",
	{ why: Schema.String },
) {}

/** The most pictures read before a page is laid out, the most bytes of them, and how long it waits. */
const PICTURES_FIRST = 40
const PICTURES_BYTES = 8 * 1024 * 1024
const PICTURES_WITHIN = "12 seconds"
/** How long an agent's call waits for all of it: less than what calls it waits for an answer. */
const LAID_WITHIN = "50 seconds"

const readSaid = Schema.decodeUnknownOption(
	Schema.fromJsonString(
		Schema.Union([
			Schema.TaggedStruct("Laid", { html: Schema.String, left: Schema.Array(Schema.String) }),
			Schema.TaggedStruct("Bare", {}),
			Schema.TaggedStruct("Unread", {}),
		]),
	),
)

/** A drawing's markup as the board reads one: what could run in it, and what is around it, left out. */
const drawingIn = (bytes: Uint8Array): string | undefined => {
	const read = fromHtml(new TextDecoder().decode(bytes))
	return typeof read === "string"
		? undefined
		: read.layers.find((layer) => layer.kind === "vector")?.content
}

/** The markup of a drawing written into a page as its own address. */
const writtenDrawing = (address: string): string | undefined => {
	const [, how = "", said = ""] = /^data:([^,]*),([^]*)$/u.exec(address) ?? []
	return Option.getOrUndefined(
		Option.flatMap(
			/;base64$/iu.test(how)
				? Result.getSuccess(Base64.decode(said))
				: Option.map(Option.liftThrowable(decodeURIComponent)(said), (text) =>
						new TextEncoder().encode(text),
					),
			(bytes) => Option.fromUndefinedOr(drawingIn(bytes)),
		),
	)
}

export const makeCapturePage =
	(web: WebPages, browser: Pick<LookBrowser, "told">) => (address: string, width: number) =>
		Effect.gen(function* () {
			const { html, base, unread } = yield* web.page(address)
			const pictures = new Map<string, Uint8Array>()
			const drawings = new Map<string, string>()
			const data: Array<readonly [string, string]> = []
			let room = PICTURES_BYTES
			const keep = (each: string, bytes: Uint8Array, kind: string) => {
				room -= bytes.length
				if (room < 0) {
					return
				}
				data.push([each, `data:${kind};base64,${Base64.encode(bytes)}`])
				const drawing = kind === "image/svg+xml" ? drawingIn(bytes) : undefined
				if (drawing !== undefined) {
					drawings.set(each, drawing)
				} else if (kind !== "image/svg+xml") {
					pictures.set(each, bytes)
				}
			}
			yield* Effect.forEach(
				imagesNamed(html, base).slice(0, PICTURES_FIRST),
				(each) =>
					web.picture(each).pipe(
						Effect.map(({ bytes, kind }) => keep(each, bytes, kind)),
						// one that can't be read keeps its address, and the answer says so
						Effect.ignore,
					),
				{ concurrency: 6, discard: true },
			).pipe(Effect.timeoutOption(PICTURES_WITHIN))
			const { WEB_PAGE_RUN } = yield* Effect.promise(() => import("./WebPageRun.ts"))
			const nonce = yield* (yield* SecureRandom.SecureRandom).ulid
			const asked = { html, base, width, pictures: data, given: resolveGiven("", true) }
			const said = Option.getOrUndefined(
				readSaid(yield* browser.told(layPage(asked, WEB_PAGE_RUN, nonce), width)),
			)
			if (said?._tag === "Bare") {
				return yield* new NotLaidOut({
					why: "That page draws itself with scripts, which kira doesn't run.",
				})
			}
			if (said?._tag !== "Laid") {
				return yield* new NotLaidOut({
					why: "kira's own browser couldn't lay that page out just now. Try again in a moment.",
				})
			}
			// a drawing only a sheet names is known once the page is laid out: as markup, like the others
			yield* Effect.forEach(
				picturesIn(said.html)
					.filter((each) => each.startsWith("https:") && /\.svg(?:[?#]|$)/iu.test(each))
					.filter((each) => !drawings.has(each))
					.slice(0, PICTURES_FIRST),
				(each) =>
					web.picture(each).pipe(
						Effect.map(({ bytes, kind }) => keep(each, bytes, kind)),
						Effect.ignore,
					),
				{ concurrency: 6, discard: true },
			).pipe(Effect.timeoutOption(PICTURES_WITHIN))
			for (const each of picturesIn(said.html)) {
				const drawing = /^data:image\/svg/iu.test(each) ? writtenDrawing(each) : undefined
				if (drawing !== undefined) {
					drawings.set(each, drawing)
				}
			}
			const sheets =
				unread === 0
					? []
					: [
							unread === 1
								? "a style sheet that couldn't be read"
								: `${unread} style sheets that couldn't be read`,
						]
			return {
				html: said.html,
				base,
				left: [...said.left, ...sheets],
				pictures,
				drawings,
			} satisfies LaidOut
		}).pipe(
			Effect.provide(SecureRandom.layerWebCrypto),
			Effect.mapError((error: NotLaidOut | Refused | { readonly message: string }) =>
				"why" in error ? error : new NotLaidOut({ why: error.message }),
			),
			Effect.timeoutOrElse({
				duration: LAID_WITHIN,
				orElse: () => Effect.fail(new NotLaidOut({ why: "That page took too long to lay out." })),
			}),
		)
export type CapturePage = ReturnType<typeof makeCapturePage>
