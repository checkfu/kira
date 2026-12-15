import { Layer } from "effect"
import type { HttpClient } from "effect/http"
import { CodeFeedOf, heardAlso, NOTHING_HEARD } from "../src/CodeRun.ts"
import type { CodeFeedNews } from "../src/CodeRun.ts"

/** A feed as a scene's page hears it: each call says one thing more, and gives all said so far. */
export const hearing = () => {
	let heard = NOTHING_HEARD
	return (...news: ReadonlyArray<CodeFeedNews>) => (heard = heardAlso(heard, news))
}

/**
 * A server to ask over HTTP, with a session's feed followed there. Made afresh: a test's world has
 * the app's own, on the world's server, and a layer is built once for all who name it.
 */
export const serverOf = <E, R>(client: Layer.Layer<HttpClient.HttpClient, E, R>) =>
	Layer.provideMerge(Layer.fresh(CodeFeedOf.layer), client)
