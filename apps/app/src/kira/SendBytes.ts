import { Effect } from "effect"
import { HttpClientRequest, HttpClientResponse } from "effect/http"

/** What the browser says while a body goes up: how many of its bytes are sent. */
export type Sent = (loaded: number) => void

/**
 * Puts bytes at an address of this site, saying how far they have got: XMLHttpRequest tells a page
 * that, and fetch does not. Interrupted, it stops sending. It fails only when there was no answer.
 */
export const sendBytes = (path: string, bytes: ArrayBuffer, sent: Sent) =>
	Effect.callback<HttpClientResponse.HttpClientResponse, "unanswered">((resume) => {
		const request = new XMLHttpRequest()
		request.open("PUT", path)
		request.upload.addEventListener("progress", ({ loaded }) => {
			sent(loaded)
		})
		request.addEventListener("load", () => {
			resume(
				Effect.succeed(
					HttpClientResponse.fromWeb(
						HttpClientRequest.put(path),
						new Response(request.responseText, { status: request.status }),
					),
				),
			)
		})
		request.addEventListener("error", () => {
			resume(Effect.fail("unanswered"))
		})
		request.send(bytes)
		return Effect.sync(() => {
			request.abort()
		})
	})
