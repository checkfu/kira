import * as Data from "effect/Data"
import * as Effect from "effect/Effect"
import * as Fiber from "effect/Fiber"
import * as FileSystem from "effect/FileSystem"
import * as HttpClient from "effect/http/HttpClient"
import * as HttpClientRequest from "effect/http/HttpClientRequest"
import * as Option from "effect/Option"
import * as Schema from "effect/Schema"
import * as SynchronizedRef from "effect/SynchronizedRef"
import { createHash, randomBytes } from "node:crypto"
import { createServer } from "node:http"
import { homedir, hostname } from "node:os"
import { paths } from "./Paths.ts"
import { createInterface } from "node:readline"

const { dirname, join } = paths

/**
 * Signing a machine in to kira.
 *
 * The machine asks kira's door for a sign-in that is for a machine and
 * nothing else. The person opens the address it prints, in any browser,
 * and says yes on kira's own page. kira sends the browser back to this
 * machine with a code, which the machine trades for its tokens.
 *
 * When the browser is on another computer (a machine in the cloud), that
 * last step cannot reach this one: the browser shows an address it cannot
 * open. Pasting that address here finishes the sign-in the same way.
 *
 * The tokens are kept in a file only this account can read. They open the
 * machine's line to kira and nothing else there.
 */

export class SignInError extends Data.TaggedError("SignInError")<{
	readonly message: string
	/** The sign-in itself is over: asking again will not help, connecting again will. */
	readonly ended?: boolean
}> {}

const failed = (message: string) => new SignInError({ message })

/** What the machine keeps between runs. */
export const Kept = Schema.Struct({
	/** The door's address. */
	door: Schema.String,
	client: Schema.String,
	access: Schema.String,
	refresh: Schema.NullOr(Schema.String),
	/** When the access token stops working, in milliseconds since 1970. */
	expires: Schema.Finite,
})
export type Kept = typeof Kept.Type

const KeptFile = Schema.fromJsonString(Kept)

/** What a sign-in is for: the door gives a token for one of these, and it opens nothing of the other. */
interface For {
	readonly file: string
	readonly resource: string
	readonly scope: string
}
/** To hold this machine's line, and nothing of the board. */
const MACHINE: For = { file: "machine.json", resource: "/machine", scope: "machine offline_access" }
/** To call kira's tools as an agent of its person's, as any AI app they connect does. */
export const AGENT: For = { file: "mcp.json", resource: "/mcp", scope: "kira offline_access" }

/** Where a sign-in is kept: under `~/.config/kira`, or `KIRA_CONFIG_DIR`. */
export const keptPath = ({ file }: For = MACHINE) =>
	join(process.env["KIRA_CONFIG_DIR"] ?? join(homedir(), ".config", "kira"), file)

export const readKept = (what: For = MACHINE) =>
	Effect.gen(function* () {
		const files = yield* FileSystem.FileSystem
		const stored = yield* Effect.option(files.readFileString(keptPath(what)))
		return Option.flatMap(stored, Schema.decodeOption(KeptFile))
	})

/** Keeps something as JSON in a file only this account can read. */
export const keepOwn = (path: string, value: Schema.Json) =>
	Effect.gen(function* () {
		const files = yield* FileSystem.FileSystem
		yield* files.makeDirectory(dirname(path), { recursive: true, mode: 0o700 })
		yield* files.writeFileString(path, `${JSON.stringify(value, null, "\t")}\n`, { mode: 0o600 })
		yield* files.chmod(path, 0o600)
	}).pipe(Effect.mapError(() => failed(`Could not write ${path}`)))

const writeKept = (kept: Kept, what: For) => keepOwn(keptPath(what), kept)

const Metadata = Schema.Struct({
	authorization_endpoint: Schema.String,
	token_endpoint: Schema.String,
	registration_endpoint: Schema.String,
})
const Registered = Schema.Struct({ client_id: Schema.String })
const Tokens = Schema.Struct({
	access_token: Schema.String,
	refresh_token: Schema.optionalKey(Schema.String),
	expires_in: Schema.optionalKey(Schema.Finite),
})

/** Asks the door something and reads its answer as `schema`. */
const ask = <S extends Schema.Top & { readonly DecodingServices: never }>(
	schema: S,
	what: string,
	request: HttpClientRequest.HttpClientRequest,
) =>
	Effect.gen(function* () {
		const http = yield* HttpClient.HttpClient
		const response = yield* Effect.mapError(http.execute(request), () =>
			failed(`Could not reach kira to ${what}. Is the address right?`),
		)
		const body = yield* Effect.mapError(response.text, () =>
			failed(`kira's answer could not be read (${what})`),
		)
		if (response.status >= 300) {
			return yield* new SignInError({
				message: `kira would not ${what} (${response.status}): ${body.slice(0, 200)}`,
				// the door refuses a sign-in that was ended with 400 invalid_grant or 401
				ended: response.status === 401 || body.includes("invalid_grant"),
			})
		}
		return yield* Effect.mapError(Schema.decodeEffect(Schema.fromJsonString(schema))(body), () =>
			failed(`kira's answer was not understood (${what})`),
		)
	})

const base64url = (bytes: Uint8Array) => Buffer.from(bytes).toString("base64url")

/** The names this machine answers to itself by: a door there is local development. */
const LOOPBACK: ReadonlySet<string> = new Set(["localhost", "127.0.0.1", "[::1]"])

/** The door an address names: its origin, over https unless it is this machine itself. */
export const doorOf = (address: string): string | undefined => {
	const url = URL.canParse(address) ? new URL(address) : undefined
	if (url === undefined) {
		return undefined
	}
	const local = url.protocol === "http:" && LOOPBACK.has(url.hostname)
	return url.protocol === "https:" || local ? url.origin : undefined
}

/** Whether an address the door's metadata names is the door's own: tokens go nowhere else. */
export const onDoor = (door: string, endpoint: string): boolean =>
	URL.canParse(endpoint) && new URL(endpoint).origin === door

const NOT_KIRAS =
	"kira's sign-in named an address that is not kira's. Use the address kira's settings show."

/** The code and state in an address the browser was sent back to. */
const answerIn = (address: string) => {
	const at = address.indexOf("?")
	const query = new URLSearchParams(at === -1 ? address : address.slice(at + 1))
	const code = query.get("code")
	const state = query.get("state")
	return code === null || state === null ? undefined : { code, state }
}

/**
 * Waits for the browser to come back with the code: at this machine's own
 * loopback address, or pasted in by the person. Answers the port to register
 * first, since the address the browser is sent to must be known beforehand.
 */
const listen = Effect.gen(function* () {
	const { promise: answer, resolve: arrived } = Promise.withResolvers<{
		readonly code: string
		readonly state: string
	}>()
	const server = createServer((request, response) => {
		const found = answerIn(request.url ?? "")
		response.writeHead(found === undefined ? 400 : 200, { "content-type": "text/plain" })
		response.end(
			found === undefined
				? "This is not a sign-in answer."
				: "This machine is connected to kira. You can close this tab.",
		)
		if (found !== undefined) {
			arrived(found)
		}
	})
	const pasted = createInterface({ input: process.stdin })
	pasted.on("line", (line) => {
		const found = answerIn(line.trim())
		if (found !== undefined) {
			arrived(found)
		}
	})
	yield* Effect.addFinalizer(() =>
		Effect.sync(() => {
			server.close()
			pasted.close()
		}),
	)
	const port = yield* Effect.callback<number, SignInError>((resume) => {
		server.once("error", () => resume(Effect.fail(failed("Could not listen for the sign-in"))))
		server.listen(0, "127.0.0.1", () => {
			const address = server.address()
			resume(
				address === null || typeof address === "string"
					? Effect.fail(failed("Could not listen for the sign-in"))
					: Effect.succeed(address.port),
			)
		})
	})
	return { port, answer: Effect.promise(() => answer) }
})

const form = (url: string, fields: Record<string, string>) =>
	HttpClientRequest.post(url).pipe(HttpClientRequest.bodyUrlParams(fields))

const keptFrom = (door: string, client: string, tokens: typeof Tokens.Type, at: number): Kept => ({
	door,
	client,
	access: tokens.access_token,
	refresh: tokens.refresh_token ?? null,
	expires: at + (tokens.expires_in ?? 3600) * 1000,
})

/** Signs this machine in at the door, asking the person to say yes in a browser. */
export const signIn = Effect.fn("SignIn.signIn")(function* (
	address: string,
	options: {
		readonly now: Effect.Effect<number>
		readonly say: (line: string) => Effect.Effect<void>
		/** What this machine is called in kira. */
		readonly name?: string
		readonly what?: For
	},
) {
	const what = options.what ?? MACHINE
	const door = doorOf(address)
	if (door === undefined) {
		return yield* failed(
			`"${address}" cannot be signed in to: it must be the https address kira's settings show. Plain http is sent unhidden, so it is taken only for this machine itself (localhost).`,
		)
	}
	const metadata = yield* ask(
		Metadata,
		"start a sign-in",
		HttpClientRequest.get(`${door}/.well-known/oauth-authorization-server`),
	)
	// the sign-in's code and tokens go to the door and nowhere its answer points instead
	if (
		!onDoor(door, metadata.registration_endpoint) ||
		!onDoor(door, metadata.authorization_endpoint) ||
		!onDoor(door, metadata.token_endpoint)
	) {
		return yield* failed(NOT_KIRAS)
	}
	const { port, answer } = yield* listen
	const redirect = `http://127.0.0.1:${port}/callback`
	const registered = yield* ask(
		Registered,
		"register this machine",
		HttpClientRequest.post(metadata.registration_endpoint).pipe(
			HttpClientRequest.bodyJsonUnsafe({
				client_name: options.name ?? hostname(),
				redirect_uris: [redirect],
				grant_types: ["authorization_code", "refresh_token"],
				response_types: ["code"],
				token_endpoint_auth_method: "none",
			}),
		),
	)
	const verifier = base64url(randomBytes(32))
	const state = base64url(randomBytes(16))
	const resource = `${door}${what.resource}`
	const to = new URL(metadata.authorization_endpoint)
	to.search = new URLSearchParams({
		response_type: "code",
		client_id: registered.client_id,
		redirect_uri: redirect,
		scope: what.scope,
		state,
		code_challenge: base64url(createHash("sha256").update(verifier).digest()),
		code_challenge_method: "S256",
		resource,
	}).toString()
	yield* options.say(`Open this in a browser and say yes:\n\n  ${to.toString()}\n`)
	yield* options.say(
		"If the browser is on another computer, it will end on a page it cannot open. Paste that page's address here.",
	)
	const answered = yield* Effect.timeoutOrElse(answer, {
		duration: "10 minutes",
		orElse: () => Effect.fail(failed("Nobody answered the sign-in. Start again.")),
	})
	if (answered.state !== state) {
		return yield* failed("That answer was for another sign-in. Start again.")
	}
	const tokens = yield* ask(
		Tokens,
		"finish the sign-in",
		form(metadata.token_endpoint, {
			grant_type: "authorization_code",
			code: answered.code,
			redirect_uri: redirect,
			client_id: registered.client_id,
			code_verifier: verifier,
			resource,
		}),
	)
	const kept = keptFrom(door, registered.client_id, tokens, yield* options.now)
	yield* writeKept(kept, what)
	return kept
}, Effect.scoped)

/** A token that works now: the kept one, or a new one traded for its refresh token. */
export const fresh = (held: Kept, now: Effect.Effect<number>, what: For = MACHINE) =>
	Effect.gen(function* () {
		const at = yield* now
		if (held.expires - at > 60_000) {
			return held
		}
		// another run of this program, one for each agent, may have renewed it: what renews it works once
		const stored = Option.getOrUndefined(yield* readKept(what))
		const kept = stored?.client === held.client && stored.expires > held.expires ? stored : held
		if (kept.expires - at > 60_000) {
			return kept
		}
		if (kept.refresh === null) {
			return yield* new SignInError({
				message: "This machine's sign-in has ended. Connect it again.",
				ended: true,
			})
		}
		const metadata = yield* ask(
			Metadata,
			"renew the sign-in",
			HttpClientRequest.get(`${kept.door}/.well-known/oauth-authorization-server`),
		)
		// the refresh token is long-lived: it is sent to the door it came from or not at all
		if (!onDoor(kept.door, metadata.token_endpoint)) {
			return yield* new SignInError({ message: NOT_KIRAS, ended: false })
		}
		const tokens = yield* ask(
			Tokens,
			"renew the sign-in",
			form(metadata.token_endpoint, {
				grant_type: "refresh_token",
				refresh_token: kept.refresh,
				client_id: kept.client,
				resource: `${kept.door}${what.resource}`,
			}),
		)
		const renewed = keptFrom(kept.door, kept.client, { refresh_token: kept.refresh, ...tokens }, at)
		yield* writeKept(renewed, what)
		return renewed
	})

/** How long a renewal is given: one that hangs holds up every call behind it. */
const RENEWAL_WAIT = "30 seconds"

/** This machine's sign-in while it runs: a token that works now, asked for at every use. */
export interface SignedIn {
	readonly door: string
	readonly current: Effect.Effect<Kept, SignInError, HttpClient.HttpClient>
}

/**
 * The sign-in, renewed when it is about to run out and by one caller at a time: the rest wait for
 * the token that one gets. A renewal goes on though its caller is stopped, as the door may have
 * given out the new tokens already.
 */
export const signedInAs = (
	kept: Kept,
	now: Effect.Effect<number>,
	what: For = MACHINE,
): Effect.Effect<SignedIn, never, FileSystem.FileSystem> =>
	Effect.gen(function* () {
		// what a renewal writes with is taken here, so what `current` asks for is only the client
		const files = yield* Effect.context<FileSystem.FileSystem>()
		const ref = yield* SynchronizedRef.make(kept)
		return {
			door: kept.door,
			current: SynchronizedRef.updateAndGetEffect(ref, (held) =>
				Effect.provideContext(fresh(held, now, what), files),
			).pipe(
				Effect.timeoutOrElse({
					duration: RENEWAL_WAIT,
					orElse: () => Effect.fail(failed("kira took too long to renew the sign-in.")),
				}),
				Effect.forkDetach,
				Effect.flatMap(Fiber.join),
			),
		}
	})
