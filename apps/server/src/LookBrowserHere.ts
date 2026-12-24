import type { Board } from "@kira/board/Board"
import { asking } from "@kira/board/Refused"
import type * as Cloudflare from "@alchemy.run/cloudflare"
import type { RuntimeContext } from "alchemy/RuntimeContext"
import type * as Context from "effect/Context"
import * as Effect from "effect/Effect"
import { Base64 } from "effect/encoding"
import * as Stream from "effect/Stream"
import { BrowserSilent, makeLookBrowser } from "./LookBrowser.ts"

// What LookBrowser.ts draws with in a deployment: Cloudflare's browser, the workspace's own files,
// and the app's letters.

const STORED = "/api/files/"
/** The letters INTER_LATIN has: `unicode-range` as apps/app/src/inter.css gives that file. */
const LATIN =
	"U+0000-00FF, U+0131, U+0152-0153, U+02BB-02BC, U+02C6, U+02DA, U+02DC, U+0304, U+0308, U+0329, U+2000-206F, U+20AC, U+2122, U+2191, U+2193, U+2212, U+2215, U+FEFF, U+FFFD"

/** Read in when a design is first drawn here: few objects ever draw one. */
const INTER = Effect.promise(() => import("./InterLatin.ts")).pipe(
	Effect.flatMap(({ INTER_LATIN }) => Effect.fromResult(Base64.decode(INTER_LATIN))),
	Effect.orDie,
)

const silent = ({ message }: { readonly message: string }) => new BrowserSilent({ message })

export const makeLookBrowserHere = (
	browser: Pick<Cloudflare.Workers.BrowserClient, "content" | "screenshot" | "pdf">,
	board: Pick<Board, "files">,
	bucket: Pick<Cloudflare.R2.ReadWriteBucketClient, "get">,
	runtime: Context.Context<RuntimeContext>,
) =>
	makeLookBrowser(
		{
			content: (asked) =>
				browser
					.content(asked)
					.pipe(
						Effect.mapBoth({ onSuccess: ({ result }) => result, onFailure: silent }),
						Effect.provideContext(runtime),
					),
			screenshot: (asked) =>
				Stream.mkUint8Array(browser.screenshot(asked)).pipe(
					Effect.mapError(silent),
					Effect.provideContext(runtime),
				),
			pdf: (asked) =>
				Stream.mkUint8Array(browser.pdf(asked)).pipe(
					Effect.mapError(silent),
					Effect.provideContext(runtime),
				),
		},
		(address, by) =>
			Effect.gen(function* () {
				if (!address.startsWith(STORED)) {
					return undefined
				}
				const { file, blob } = yield* asking(() =>
					board.files.bytesOf(address.slice(STORED.length), by),
				)
				const found = yield* bucket.get(blob)
				return found === null
					? undefined
					: { bytes: yield* Stream.mkUint8Array(found.body), kind: file.kind }
			}).pipe(
				// one that can't be read is left out of the picture
				Effect.orElseSucceed(() => undefined),
				Effect.provideContext(runtime),
			),
		[{ family: "Inter", weight: "100 900", range: LATIN, data: INTER }],
	)
