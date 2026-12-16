import { Effect } from "effect"
import { FetchHttpClient, HttpClient } from "effect/http"
import { pageIsLeaving } from "./WhenHidden.ts"

// The page hidden is the last moment a request can count on: a closed tab ends the page, and a
// request still on its way goes with it, so the last words typed were lost. A request sent while
// the page is hidden is told to outlive it (keepalive), so the board still gets what the page was
// holding when it was closed.

/**
 * The most a request that outlives the page may carry, in bytes. A browser keeps at most 64 KiB of
 * such requests at once and refuses a larger one, so a larger body is sent as any is.
 */
export const LEAVING_BODY_MOST = 60_000

const bytesIn = (body: unknown): number | undefined =>
	typeof body === "string"
		? new TextEncoder().encode(body).length
		: ArrayBuffer.isView(body)
			? body.byteLength
			: undefined

/** `base`, sending each request that fits as one that outlives the page while `hidden` says it is. */
export const leavingFetch =
	(base: typeof globalThis.fetch, hidden: () => boolean): typeof globalThis.fetch =>
	(input, init) => {
		const size = init === undefined ? undefined : bytesIn(init.body)
		return hidden() && size !== undefined && size <= LEAVING_BODY_MOST
			? base(input, { ...init, keepalive: true })
			: base(input, init)
	}

const hiddenNow = () => globalThis.document?.visibilityState === "hidden" || pageIsLeaving()

const outlivingFetch = leavingFetch((input, init) => globalThis.fetch(input, init), hiddenNow)

/**
 * `client`, with its requests sent as ones that outlive the page while it is hidden. For the
 * client of the board, where a doc's last words go as the page closes.
 */
export const outlivingClient = <E, R>(
	client: HttpClient.HttpClient.With<E, R>,
): HttpClient.HttpClient.With<E, R> =>
	HttpClient.transform(client, (effect) =>
		Effect.provideService(effect, FetchHttpClient.Fetch, outlivingFetch),
	)
