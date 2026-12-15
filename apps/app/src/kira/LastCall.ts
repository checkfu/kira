import { Effect } from "effect"
import { FetchHttpClient, HttpClient } from "effect/http"
import type { HttpBody } from "effect/http"

// What a page has left to say as it goes (the words typed a moment ago) is sent when it hides: see
// WhenHidden.ts. A closed tab or a new address is hidden first and gone right after, and a browser
// cuts the calls of a page that is gone, so those words were lost whenever the call was slower than
// the page's end. A call marked `keepalive` goes on without its page.

/** The most a browser lets calls that outlast their page carry, all together: 64 KiB, with room left for others. */
const MOST = 48 * 1024

/** How much a call carries; one that does not say is taken for too much. */
const sizeOf = (body: HttpBody.HttpBody) =>
	body._tag === "Empty" ? 0 : (body.contentLength ?? Number.POSITIVE_INFINITY)

const pageHidden = () => globalThis.document?.visibilityState === "hidden"

/**
 * The client, whose calls outlast their page when they are made while it is hidden. One too large to
 * outlast it goes as any other: the browser would refuse it outright.
 */
export const outlastingPage = <E, R>(
	client: HttpClient.HttpClient.With<E, R>,
	hidden: () => boolean = pageHidden,
): HttpClient.HttpClient.With<E, R> =>
	HttpClient.transform(client, (response, request) =>
		Effect.suspend(() =>
			hidden() && sizeOf(request.body) <= MOST
				? Effect.provideService(response, FetchHttpClient.RequestInit, { keepalive: true })
				: response,
		),
	)
