import { PDF } from "@kira/board/Files"
import * as Effect from "effect/Effect"
import { HttpServerRequest } from "effect/http/HttpServerRequest"
import * as HttpServerResponse from "effect/http/HttpServerResponse"
import * as Option from "effect/Option"
import * as Stream from "effect/Stream"
import { Answered } from "./Answered.ts"
import type { makeCheckfu } from "./Checkfu.ts"

// A file a person sent with a message, opened again from its card: theirs alone, as the conversation
// is, which the route asks before it comes here. It is found by its path among what the session was
// given, so no path and no id opens anything another session holds.

type Host = Pick<Effect.Success<ReturnType<typeof makeCheckfu>>, "attachedFile" | "fileBytes">

/** The kinds a browser shows by itself and that run nothing, by a name's ending. The rest download. */
const TEXT = "text/plain; charset=utf-8"
const KINDS: ReadonlyMap<string, string> = new Map([
	["png", "image/png"],
	["jpg", "image/jpeg"],
	["jpeg", "image/jpeg"],
	["webp", "image/webp"],
	["gif", "image/gif"],
	["avif", "image/avif"],
	["pdf", PDF],
	["txt", TEXT],
	["md", TEXT],
	["log", TEXT],
	["csv", TEXT],
	["json", TEXT],
])

/** What a file is shown as, or undefined for one that is only downloaded. */
export const shownAs = (name: string): string | undefined =>
	KINDS.get(name.slice(name.lastIndexOf(".") + 1).toLowerCase())

/** One file of a session's, at ?path=: to look at where a browser can, else to download. */
export const sentFile = (checkfu: Host, run: string) =>
	Effect.gen(function* () {
		const request = yield* HttpServerRequest
		const path = new URL(request.url, "http://kira").searchParams.get("path") ?? ""
		const file = yield* checkfu.attachedFile(run, path)
		if (Option.isNone(file)) {
			return yield* new Answered({ status: 404, message: "No such file" })
		}
		const bytes = yield* checkfu.fileBytes(file.value).pipe(
			// the host lets a file go ninety days after it was sent
			Effect.catchIf(
				(error) => error.status === 404,
				() =>
					Effect.fail(
						new Answered({
							status: 404,
							message: "The file is no longer kept: one sent in a chat goes after 90 days.",
						}),
					),
			),
		)
		const name = path.slice(path.lastIndexOf("/") + 1)
		const kind = shownAs(name)
		return HttpServerResponse.stream(
			bytes.pipe(
				Stream.catchCause((cause) =>
					Stream.fromEffect(Effect.logWarning("a sent file's download broke", cause)).pipe(
						Stream.drain,
					),
				),
			),
			{
				contentType: kind ?? "application/octet-stream",
				headers: {
					// never run as a page of kira's: no sniffing and no script
					"x-content-type-options": "nosniff",
					"content-security-policy": "default-src 'none'; sandbox",
					"content-disposition": `${kind === undefined ? "attachment" : "inline"}; filename*=UTF-8''${encodeURIComponent(name).replaceAll("'", "%27")}`,
					"cache-control": "private, no-store",
				},
			},
		)
	})
