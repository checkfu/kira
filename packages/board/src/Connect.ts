import * as Schema from "effect/Schema"

/** Where the door asks Kira to connect an app its person allowed. */
export const CONNECT_PATH = "/door/connect"

/**
 * What the door sends there. One shape, read by both sides: the door writes it with `connectBody`
 * and the server reads it with this schema, so the two cannot name a field differently again.
 */
export const ConnectRequest = Schema.Struct({
	bot: Schema.String,
	client: Schema.String,
	/** The person's choices on the consent page; left out, it may write and isn't trusted. */
	mayWrite: Schema.optional(Schema.Boolean),
	trusted: Schema.optional(Schema.Boolean),
})
export type ConnectRequest = typeof ConnectRequest.Type

/** The body the door sends: the request, as text. */
export const connectBody = (request: ConnectRequest): string => JSON.stringify(request)

/**
 * A door from before sent the bot's id as `agent`. Read for as long as such a door may still be
 * serving while a deploy goes out.
 */
export const ConnectRequestBefore = Schema.Struct({
	agent: Schema.String,
	client: Schema.String,
	mayWrite: Schema.optional(Schema.Boolean),
	trusted: Schema.optional(Schema.Boolean),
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
