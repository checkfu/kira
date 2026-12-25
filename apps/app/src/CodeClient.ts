import { UNREACHED } from "./kira/Client.ts"
import { CodeApi } from "@kira/wire/CodeApi"
import type { CodeRefused } from "@kira/wire/CodeApi"
import { Context, Layer } from "effect"
import { HttpApiClient } from "effect/http-api"
import type { HttpApiClientError } from "effect/http-api"

/**
 * The app's client for what kira's server declares about Code (`CodeApi`): the queries and Commands
 * made from its endpoints call through it, over the app's own HTTP client.
 */
export class CodeClient extends Context.Service<CodeClient, HttpApiClient.ForApi<typeof CodeApi>>()(
	"kira/CodeClient",
) {
	static readonly layer = Layer.effect(CodeClient, HttpApiClient.make(CodeApi))
}

/**
 * What a failed call to a declared endpoint says, for the page that shows it: the server's own
 * words when it refused, and that it could not be reached when it was not heard.
 */
export const refusalWords = (error: CodeRefused | HttpApiClientError.HttpApiClientError): string =>
	refused(error) ? error.error : UNREACHED

const refused = (
	error: CodeRefused | HttpApiClientError.HttpApiClientError,
): error is CodeRefused => error._tag !== "HttpApiClientError"
