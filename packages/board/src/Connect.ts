import * as Schema from "effect/Schema"

/** Where the door asks kira to connect an app its person allowed. */
export const CONNECT_PATH = "/door/connect"

/** What a key a person made for their scripts begins with (ScriptKeys.ts); 64 hex characters follow. */
export const SCRIPT_KEY_STARTS = "ksk_"
/**
 * Where the door passes a script's calls to bots, which it takes under /api/bots: a path no page can
 * call, since the screens' worker passes on /api alone.
 */
export const SCRIPT_BOTS_PATH = "/door/bots"

/**
 * What the door sends there. One shape, read by both sides: the door writes it with `connectBody`
 * and the server reads it with this schema, so the two cannot name a field differently again.
 */
export const ConnectRequest = Schema.Struct({
	bot: Schema.String,
	client: Schema.String,
	/** The person's choices on the consent page. A request without them connects nothing. */
	mayWrite: Schema.Boolean,
	trusted: Schema.Boolean,
})
export type ConnectRequest = typeof ConnectRequest.Type

/** The body the door sends: the request, as text. */
export const connectBody = (request: ConnectRequest): string => JSON.stringify(request)

/**
 * A door from before sent the bot's id as `agent`. Read for as long as such a door may still be
 * serving while a deploy goes out.
 */
const ConnectRequestBefore = Schema.Struct({
	agent: Schema.String,
	client: Schema.String,
	mayWrite: Schema.Boolean,
	trusted: Schema.Boolean,
})

/** The request, whichever door wrote it. */
export const readConnect = (body: unknown): ConnectRequest | undefined => {
	if (Schema.is(ConnectRequest)(body)) {
		return body
	}
	if (Schema.is(ConnectRequestBefore)(body)) {
		const { agent, ...rest } = body
		return { bot: agent, ...rest }
	}
	return undefined
}
