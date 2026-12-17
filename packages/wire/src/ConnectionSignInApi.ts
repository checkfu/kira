import { Effect, Schema } from "effect"
import { HttpApi, HttpApiEndpoint, HttpApiGroup } from "effect/http-api"
import { CodeRefused } from "./CodeApi.ts"
import { ConnectionName } from "./ConnectionApi.ts"

/**
 * What the app asks kira's server about a person's sign-in to an app with an account, declared once
 * (UIX-11). Refused as Code's calls are (`CodeRefused`). No token is in an answer: only how the
 * newest sign-in stands, in words.
 */

/** How a person's newest sign-in at a connection stands, and what to tell them of it. */
export const SignInStand = Schema.Struct({
	// a standing an older page does not know is read as not finished, never as an error
	standing: Schema.Literals(["none", "waiting", "connected", "refused", "abandoned"]).pipe(
		Schema.catchDecoding(() => Effect.succeedSome("abandoned" as const)),
	),
	words: Schema.String.pipe(Schema.withDecodingDefaultKey(Effect.succeed(""))),
})
export type SignInStand = typeof SignInStand.Type

const SignInGroup = HttpApiGroup.make("signIn").add(
	HttpApiEndpoint.get("standing", "/api/connections/:id/sign-in", {
		params: { id: ConnectionName },
		success: SignInStand,
		error: CodeRefused,
	}),
)

/** Everything the app asks kira's server about a connection's sign-in that is declared here so far. */
export class ConnectionSignInApi extends HttpApi.make("kira-connection-sign-in").add(SignInGroup) {}
