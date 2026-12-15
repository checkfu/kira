import type { Board } from "@kira/board/Board"
import {
	familiesIn,
	filesIn,
	GOOGLE_FILE_PATH,
	GOOGLE_FONTS_PATH,
	GOOGLE_LIST,
	googleFamilyAt,
	googleFileAt,
} from "@kira/board/GoogleFonts"
import { kindOfBytes } from "@kira/board/FromWeb"
import { ACTOR_HEADER } from "@kira/board/Handlers"
import * as Clock from "effect/Clock"
import * as Duration from "effect/Duration"
import * as Effect from "effect/Effect"
import * as Headers from "effect/http/Headers"
import { HttpServerRequest } from "effect/http/HttpServerRequest"
import * as HttpServerResponse from "effect/http/HttpServerResponse"
import * as Option from "effect/Option"
import { Answered, askBoard } from "./Answered.ts"
import { bytesAt } from "./FromWeb.ts"
import { answeringFault } from "./Recover.ts"

/** Google's fonts, read for a page by the server (@kira/board/GoogleFonts says why and where). */

/** How long the list read once is used; new families are rare. */
const LIST_KEPT = Duration.toMillis("1 day")

const AWAY = new Answered({ status: 502, message: "Google's fonts couldn't be read just now." })
const NONE = new Answered({ status: 404, message: "Google has no font by that name." })

const read = (address: string) =>
	Effect.mapBoth(bytesAt(address), {
		onSuccess: ({ bytes }) => bytes,
		onFailure: () => AWAY,
	})
const textAt = (address: string) =>
	Effect.map(read(address), (bytes) => new TextDecoder().decode(bytes))

export const makeFontRoutes = (board: Pick<Board, "bots">) => {
	let kept: { readonly at: number; readonly families: ReadonlyArray<string> } | undefined

	/** Only a member's page is answered: this is no way to the web for anyone else. */
	const member = Effect.gen(function* () {
		const request = yield* HttpServerRequest
		const email = yield* Effect.mapError(
			Effect.fromOption(Headers.get(request.headers, ACTOR_HEADER)),
			() => new Answered({ status: 401, message: "Signed out" }),
		)
		const at = yield* Clock.currentTimeMillis
		yield* askBoard(() => board.bots.admit(email, null, "screen", at))
	})

	const families = Effect.gen(function* () {
		const now = yield* Clock.currentTimeMillis
		if (kept !== undefined && now - kept.at < LIST_KEPT) {
			return kept.families
		}
		const found = familiesIn(yield* textAt(GOOGLE_LIST))
		if (found === undefined || found.length === 0) {
			return yield* AWAY
		}
		kept = { at: now, families: found }
		return found
	})

	const list = Effect.gen(function* () {
		yield* member
		return HttpServerResponse.jsonUnsafe(yield* families, {
			headers: { "cache-control": "private, max-age=86400" },
		})
	})

	const files = (family: string) =>
		Effect.gen(function* () {
			yield* member
			// only a name Google gave is asked of it again
			if (!(yield* families).includes(family)) {
				return yield* NONE
			}
			const found = filesIn(yield* textAt(googleFamilyAt(family)))
			return found === undefined || found.length === 0
				? yield* AWAY
				: HttpServerResponse.jsonUnsafe(found)
		})

	const file = (path: string) =>
		Effect.gen(function* () {
			yield* member
			const address = googleFileAt(path)
			if (address === undefined) {
				return yield* NONE
			}
			const bytes = yield* read(address)
			const kind = kindOfBytes(bytes, "font")
			return kind === undefined
				? yield* AWAY
				: HttpServerResponse.uint8Array(bytes, {
						contentType: kind,
						headers: { "x-content-type-options": "nosniff" },
					})
		})

	return {
		/** Answers a font's route, or None when the path is not one. */
		route: (path: string, method: string) => {
			const after = (start: string) =>
				path.startsWith(`${start}/`) ? path.slice(start.length + 1) : undefined
			const asked = after(GOOGLE_FILE_PATH)
			const family = after(GOOGLE_FONTS_PATH)
			const answer =
				method !== "GET"
					? undefined
					: path === GOOGLE_FONTS_PATH
						? list
						: asked !== undefined
							? file(asked)
							: family !== undefined
								? files(nameIn(family))
								: undefined
			return Option.map(Option.fromUndefinedOr(answer), (found) =>
				found.pipe(
					Effect.catchTag("Answered", (refused) =>
						Effect.succeed(
							HttpServerResponse.jsonUnsafe({ error: refused.message }, { status: refused.status }),
						),
					),
					answeringFault("fonts: a read failed", "Kira couldn't read Google's fonts."),
				),
			)
		},
	}
}

/** A name as an address has it: one written wrong is no font's. */
const nameIn = (part: string): string => {
	try {
		return decodeURIComponent(part)
	} catch {
		return ""
	}
}
