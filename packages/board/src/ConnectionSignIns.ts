import { Effect, Schema } from "effect"
import { emailOf } from "./People.ts"
import { rows } from "./Sql.ts"
import type { Sql } from "./Sql.ts"

// A person signing in to an app for a connection, at the app's own page: one attempt, from the press to
// the answer. The code the app gives back, and the tokens it then gives, pass through the server to the
// bot's own vault and are written nowhere here. What is kept is who pressed, for which connection, how it
// stands, where to bring them back to, and until the callback takes them, the proof the code is traded
// with and where the app was told to send people: the workspace's object may sleep while a person is at
// the app's page, and what it held in memory is gone when it wakes. A proof is of no use without the
// code, and is cleared when taken, when the attempt is answered and when it has waited too long.

/** How long the app's page is waited for, after which the attempt reads as not finished. */
export const SIGN_IN_WAITS = 10 * 60 * 1000

/** A state this version does not know is read as still waiting: it comes to read as not finished, never as an error. */
export const SignInState = Schema.Literals(["waiting", "connected", "refused"]).pipe(
	Schema.catchDecoding(() => Effect.succeedSome("waiting" as const)),
)
export type SignInState = typeof SignInState.Type

export const SignIn = Schema.Struct({
	id: Schema.String,
	connection: Schema.String,
	person: Schema.String,
	state: SignInState,
	/** why it was refused, in words; null otherwise */
	why: Schema.NullOr(Schema.String),
	/** where in Kira they are brought back to: a path of this workspace's own */
	returnTo: Schema.String,
	/** what the app made of Kira, to finish with: none of it secret */
	clientId: Schema.String,
	tokenEndpoint: Schema.String,
	resource: Schema.NullOr(Schema.String),
	scope: Schema.NullOr(Schema.String),
	startedAt: Schema.Int,
	endedAt: Schema.NullOr(Schema.Int),
})
export type SignIn = typeof SignIn.Type

/** How an attempt reads now: its state, or that it was never finished. */
export type SignInStanding = "none" | "waiting" | "connected" | "refused" | "abandoned"

/** The words for each standing, said to the person where the connection is. */
export const SIGN_IN_WORDS: Readonly<Record<SignInStanding, string>> = {
	none: "",
	waiting: "Waiting for you to finish signing in at the app's own page.",
	connected: "Signed in: the app is connected.",
	refused: "The app didn't let Kira in. Nothing was connected.",
	abandoned: "The sign-in wasn't finished, so nothing was connected. Try again when you are ready.",
}

/** A path of this workspace's own, which is all a person may be brought back to. */
export const ownPath = (path: string): boolean =>
	/^\/[A-Za-z0-9._~\-/]{0,300}$/u.test(path) && !path.startsWith("//") && !path.includes("..")

const COLUMNS = `id, connection, person, state, why, return_to AS returnTo, client_id AS clientId,
	token_endpoint AS tokenEndpoint, resource, scope, started_at AS startedAt, ended_at AS endedAt`

export const makeConnectionSignIns = (sql: Sql) => ({
	/** An attempt begins, for a person, at a connection of theirs. */
	start: (
		attempt: Omit<SignIn, "state" | "why" | "startedAt" | "endedAt" | "person"> & {
			readonly person: string
			readonly verifier: string
			readonly redirect: string
		},
		at: number,
	): void => {
		// proofs of attempts that were never answered are forgotten
		sql.run(
			"UPDATE connection_signins SET verifier = NULL, redirect = NULL WHERE verifier IS NOT NULL AND started_at < ?",
			at - SIGN_IN_WAITS,
		)
		sql.run(
			`INSERT INTO connection_signins (id, connection, person, state, return_to, client_id, token_endpoint, resource, scope, started_at, verifier, redirect)
			VALUES (?, ?, ?, 'waiting', ?, ?, ?, ?, ?, ?, ?, ?)`,
			attempt.id,
			attempt.connection,
			emailOf(attempt.person),
			attempt.returnTo,
			attempt.clientId,
			attempt.tokenEndpoint,
			attempt.resource,
			attempt.scope,
			at,
			attempt.verifier,
			attempt.redirect,
		)
	},

	/**
	 * The proof of an attempt, once: the callback that takes it is the one that trades the code. None
	 * for a second callback while the first is at it, and for an attempt that began before proofs were kept.
	 */
	take: (id: string): { readonly verifier: string; readonly redirect: string } | undefined => {
		const found = rows(
			sql,
			Schema.Struct({
				verifier: Schema.NullOr(Schema.String),
				redirect: Schema.NullOr(Schema.String),
			}),
			"SELECT verifier, redirect FROM connection_signins WHERE id = ?",
			id,
		)[0]
		if (found === undefined || found.verifier === null || found.redirect === null) {
			return undefined
		}
		sql.run("UPDATE connection_signins SET verifier = NULL, redirect = NULL WHERE id = ?", id)
		return { verifier: found.verifier, redirect: found.redirect }
	},

	get: (id: string): SignIn | undefined =>
		rows(sql, SignIn, `SELECT ${COLUMNS} FROM connection_signins WHERE id = ?`, id)[0],

	/** The newest attempt of a person at a connection. */
	latest: (connection: string, person: string): SignIn | undefined =>
		rows(
			sql,
			SignIn,
			`SELECT ${COLUMNS} FROM connection_signins WHERE connection = ? AND person = ?
			ORDER BY started_at DESC, rowid DESC LIMIT 1`,
			connection,
			emailOf(person),
		)[0],

	/** An attempt that was waiting has its answer: once, never a second time. Whether this one took it. */
	answered: (
		id: string,
		state: "connected" | "refused",
		why: string | null,
		at: number,
	): boolean => {
		const before = rows(
			sql,
			Schema.Struct({ state: Schema.String }),
			"SELECT state FROM connection_signins WHERE id = ?",
			id,
		)[0]
		if (before?.state !== "waiting") {
			return false
		}
		sql.run(
			"UPDATE connection_signins SET state = ?, why = ?, ended_at = ? WHERE id = ? AND state = 'waiting'",
			state,
			why,
			at,
			id,
		)
		return true
	},

	/** How the newest attempt reads at a time: one still waiting past its time was never finished. */
	standing: (connection: string, person: string, now: number): SignInStanding => {
		const attempt = rows(
			sql,
			SignIn,
			`SELECT ${COLUMNS} FROM connection_signins WHERE connection = ? AND person = ?
			ORDER BY started_at DESC, rowid DESC LIMIT 1`,
			connection,
			emailOf(person),
		)[0]
		return attempt === undefined
			? "none"
			: attempt.state === "waiting" && now - attempt.startedAt > SIGN_IN_WAITS
				? "abandoned"
				: attempt.state
	},

	/** What its person is told: its why when it was refused, else the standing's words. */
	said: (connection: string, person: string, now: number) => {
		const attempt = rows(
			sql,
			SignIn,
			`SELECT ${COLUMNS} FROM connection_signins WHERE connection = ? AND person = ?
			ORDER BY started_at DESC, rowid DESC LIMIT 1`,
			connection,
			emailOf(person),
		)[0]
		const standing: SignInStanding =
			attempt === undefined
				? "none"
				: attempt.state === "waiting" && now - attempt.startedAt > SIGN_IN_WAITS
					? "abandoned"
					: attempt.state
		return {
			standing,
			words: standing === "refused" && attempt?.why ? attempt.why : SIGN_IN_WORDS[standing],
		}
	},
})
export type ConnectionSignIns = ReturnType<typeof makeConnectionSignIns>
