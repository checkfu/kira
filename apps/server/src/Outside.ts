import * as Effect from "effect/Effect"
import * as FetchHttpClient from "effect/http/FetchHttpClient"
import * as HttpClient from "effect/http/HttpClient"

/**
 * How the server reaches a host that is not ours: a code host, a tracker, or an address somebody
 * named. Each API's own client is made from this one (GitHubApi.ts, TrackerApi.ts, FromWeb.ts), so
 * two things hold for all of them.
 *
 * A redirect is never followed: it comes back as its own 3xx answer, for the caller to refuse or to
 * check before it goes on, so a key goes only to the host it was given for. ("error" would say the
 * same, but the Workers runtime takes only "follow" and "manual", and throws before any request.)
 *
 * Nothing of our tracing goes with a request: a trace's ids are for our own logs. The agents' host
 * is ours too, and is reached by its own client (Checkfu.ts), which does send them.
 */
export const outside: Effect.Effect<HttpClient.HttpClient> = HttpClient.HttpClient.pipe(
	Effect.map(
		HttpClient.transformResponse((answer) =>
			answer.pipe(
				Effect.provideService(FetchHttpClient.RequestInit, { redirect: "manual" }),
				Effect.provideService(HttpClient.TracerPropagationEnabled, false),
			),
		),
	),
	Effect.provide(FetchHttpClient.layer),
)
