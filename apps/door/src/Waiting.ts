import * as Data from "effect/Data"
import * as Effect from "effect/Effect"
import * as Option from "effect/Option"
import * as Schema from "effect/Schema"

/**
 * A sign-in waiting for its person. The door (public, outside Cloudflare
 * Access) writes it; the consent page (in the app worker, behind Access)
 * reads it, shows it, and writes the person's answer; the door reads the
 * answer back in the same browser, whose consent cookie it alone can check.
 * Neither worker needs the other's URL: the door's origin travels in here.
 */
export const Waiting = Schema.Struct({
	/** The library's consent handle. Only ever read by the two workers. */
	handle: Schema.String,
	/** The door's own origin, so the page sends the person back to it. */
	door: Schema.String,
	client: Schema.Struct({
		name: Schema.String,
		/** A client with a metadata document (CIMD): the domain it is published on. */
		domain: Schema.NullOr(Schema.String),
		redirectHost: Schema.String,
		loopback: Schema.Boolean,
	}),
	scope: Schema.Array(Schema.String),
	/** Set by the consent page. */
	answer: Schema.optionalKey(
		Schema.Struct({
			approved: Schema.Boolean,
			person: Schema.String,
			/** The person's two choices on the page: may it change things, and is it trusted. */
			mayWrite: Schema.optionalKey(Schema.Boolean),
			trusted: Schema.optionalKey(Schema.Boolean),
		}),
	),
})
export type Waiting = typeof Waiting.Type

const decodeWaiting = Schema.decodeOption(Schema.fromJsonString(Waiting))

/** Ten minutes, the library's own limit for a consent handle. */
const WAITING_SECONDS = 600

export const waitingKey = (id: string) => `kira:waiting:${id}`

/** The path on the app worker that shows a waiting sign-in. */
export const CONSENT_PATH = "/connect"

/** The path on the door the consent page sends the person back to. */
export const RETURN_PATH = "/authorize/answered"

export interface WaitingStore {
	get(key: string): Promise<string | null>
	put(key: string, value: string, options: { readonly expirationTtl: number }): Promise<void>
	delete(key: string): Promise<void>
}

const WAITING_ID = /^[0-9a-f]{64}$/u

export const readWaiting = async (kv: WaitingStore, id: string): Promise<Waiting | null> => {
	if (!WAITING_ID.test(id)) {
		return null
	}
	const stored = await kv.get(waitingKey(id))
	return stored === null ? null : Option.getOrNull(decodeWaiting(stored))
}

class WaitingReadFailed extends Data.TaggedError("WaitingReadFailed")<{
	readonly cause: unknown
}> {}

/** How long to wait before each further look: a second and a half in all. */
const LOOK_AGAIN = [250, 500, 750]

/**
 * A waiting sign-in once it is as the other worker left it. The store takes a moment to show in
 * one place what was written in another, so one not there yet (or not answered yet, for a caller
 * that needs the answer) is looked for a few times more before it is believed to be gone.
 */
export const readWaitingWhen = (
	kv: WaitingStore,
	id: string,
	ready: (waiting: Waiting) => boolean,
) =>
	Effect.gen(function* () {
		const read = Effect.tryPromise({
			try: () => readWaiting(kv, id),
			catch: (cause) => new WaitingReadFailed({ cause }),
		})
		let waiting = yield* read
		for (const wait of WAITING_ID.test(id) ? LOOK_AGAIN : []) {
			if (waiting !== null && ready(waiting)) {
				break
			}
			yield* Effect.sleep(wait)
			waiting = yield* read
		}
		return waiting
	})

export const writeWaiting = (kv: WaitingStore, id: string, waiting: Waiting) =>
	kv.put(waitingKey(id), JSON.stringify(waiting), { expirationTtl: WAITING_SECONDS })

export const newWaitingId = () =>
	Array.from(crypto.getRandomValues(new Uint8Array(32)), (byte) =>
		byte.toString(16).padStart(2, "0"),
	).join("")
