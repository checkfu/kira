import { Schema } from "effect"
import { HttpApi, HttpApiEndpoint, HttpApiGroup } from "effect/http-api"
import { CodeRefused } from "./CodeApi.ts"

/**
 * What the app asks kira's server about a connection's key, declared once: the server answers from
 * this and the app calls through it (UIX-11). Refused as Code's calls are (`CodeRefused`). The key's
 * value is never in an answer: only whether one is set, for which address, by whom and when.
 */

/** What a connection's id looks like: one that does not is not this path. */
export const ConnectionName = Schema.String.check(Schema.isPattern(/^[A-Za-z0-9_-]{1,200}$/u))

/** Whether a connection has a key on the host, as its server says. */
export const KeyState = Schema.Struct({
	address: Schema.String,
	set: Schema.Boolean,
	by: Schema.NullOr(Schema.String),
	at: Schema.NullOr(Schema.String),
})
export type KeyState = typeof KeyState.Type

const ConnectionKeyGroup = HttpApiGroup.make("key").add(
	HttpApiEndpoint.get("state", "/api/connections/:id/key", {
		params: { id: ConnectionName },
		success: KeyState,
		error: CodeRefused,
	}),
)

/** Everything the app asks kira's server about a connection's key that is declared here so far. */
export class ConnectionApi extends HttpApi.make("kira-connections").add(ConnectionKeyGroup) {}
