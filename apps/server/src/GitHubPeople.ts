import type { Board } from "@kira/board/Board"
import { gitHubPerson } from "@kira/board/SealedSecrets"
import * as Clock from "effect/Clock"
import * as Effect from "effect/Effect"
import * as Option from "effect/Option"
import * as Redacted from "effect/Redacted"
import * as Schema from "effect/Schema"
import * as Semaphore from "effect/Semaphore"
import { getWith, personToken } from "./GitHubApi.ts"
import type { GitHubAppCalls } from "./GitHubApp.ts"
import { SourceError } from "./ImportJob.ts"
import type { Sealing } from "./Sealing.ts"

/**
 * Each member's own sign-in to GitHub, through the workspace's app, so what they write on a pull
 * request is posted under their name and never as the app. GitHub lets it do no more than both the
 * app and the person may. It is sealed in the workspace and goes when they leave.
 */

const Kept = Schema.fromJsonString(
	Schema.Struct({
		/** the app they signed in to: a sign-in to one made before it is none */
		client: Schema.String,
		login: Schema.String,
		token: Schema.String,
		/** null where the app's owner turned off tokens that end */
		until: Schema.NullOr(Schema.Int),
		/** takes the place of the token once it ends, and works once itself */
		refresh: Schema.NullOr(Schema.String),
	}),
)
const Given = Schema.Struct({
	access_token: Schema.String,
	expires_in: Schema.optional(Schema.Int),
	refresh_token: Schema.optional(Schema.String),
})
const Refusal = Schema.Struct({ error: Schema.String })
/** What GitHub says when it is the person's code or token that is no good; any other word is about the app. */
const THEIRS = new Set(["bad_verification_code", "bad_refresh_token"])
const User = Schema.Struct({ login: Schema.String })

const UNREADABLE = "GitHub answered in a shape it shouldn't."
/** A token is not used in its last minutes. */
const TOKEN_LEEWAY = 5 * 60 * 1000

export const makeGitHubPeople = (
	board: Pick<Board, "sealed">,
	sealing: Sealing | undefined,
	app: Pick<GitHubAppCalls, "client">,
) => {
	const keptOf = (person: string) =>
		Effect.gen(function* () {
			const client = yield* app.client
			const text = yield* sealing?.read(gitHubPerson(person)) ?? Effect.undefined
			const kept =
				text === undefined ? undefined : Option.getOrUndefined(Schema.decodeOption(Kept)(text))
			return kept?.client === client?.id ? kept : undefined
		})

	/** Trades a code, or what replaces a token that ended, for a token; undefined where that is no good. */
	const traded = (asked: Readonly<Record<string, string>>) =>
		Effect.gen(function* () {
			const client = yield* app.client
			if (client === undefined) {
				return yield* new SourceError({ why: "This workspace has no app on GitHub." })
			}
			const body = yield* personToken({
				client_id: client.id,
				client_secret: client.secret,
				...asked,
			})
			if (Schema.is(Refusal)(body)) {
				if (THEIRS.has(body.error)) {
					return
				}
				yield* Effect.logWarning(`github: a person's sign-in was not traded: ${body.error}`)
				return yield* new SourceError({ why: "GitHub refused this workspace's app." })
			}
			const given = yield* Effect.mapError(
				Schema.decodeUnknownEffect(Given)(body),
				() => new SourceError({ why: UNREADABLE }),
			)
			const now = yield* Clock.currentTimeMillis
			return {
				client: client.id,
				token: given.access_token,
				until: given.expires_in === undefined ? null : now + given.expires_in * 1000 - TOKEN_LEEWAY,
				refresh: given.refresh_token ?? null,
			}
		})

	const keep = (person: string, kept: typeof Kept.Type) =>
		Effect.gen(function* () {
			if (sealing === undefined) {
				return yield* new SourceError({ why: "This deployment has no key to seal secrets with." })
			}
			yield* sealing.keep(
				gitHubPerson(person),
				yield* Effect.orDie(Schema.encodeEffect(Kept)(kept)),
			)
		})

	const drop = (person: string) =>
		Effect.sync(() => {
			board.sealed.drop(gitHubPerson(person))
		})

	// what replaces a token works once: two at a time would sign the person out
	const oneAtATime = Semaphore.makeUnsafe(1)

	/** Takes the code a person came back from GitHub with. */
	const signIn = (person: string, code: string) =>
		Effect.gen(function* () {
			const given = yield* traded({ code })
			if (given === undefined) {
				return yield* new SourceError({ why: "GitHub refused the sign-in.", refused: true })
			}
			const { login } = yield* Effect.mapError(
				Schema.decodeUnknownEffect(User)(yield* getWith(Redacted.make(given.token))("/user")),
				() => new SourceError({ why: UNREADABLE }),
			)
			yield* keep(person, { ...given, login })
		}).pipe(oneAtATime.withPermits(1))

	/** A member's own token, for what they alone asked for; undefined where they are to sign in first. */
	const tokenOf = (person: string): Effect.Effect<Redacted.Redacted | undefined, SourceError> =>
		Effect.gen(function* () {
			const kept = yield* keptOf(person)
			if (kept === undefined) {
				return
			}
			if (kept.until === null || kept.until > (yield* Clock.currentTimeMillis)) {
				return Redacted.make(kept.token)
			}
			const given = yield* kept.refresh === null
				? Effect.undefined
				: traded({ grant_type: "refresh_token", refresh_token: kept.refresh })
			if (given === undefined) {
				yield* drop(person)
				return
			}
			yield* keep(person, { ...given, login: kept.login })
			return Redacted.make(given.token)
		}).pipe(oneAtATime.withPermits(1))

	return {
		/** their name on GitHub, or undefined where they are not signed in there */
		of: (person: string) => Effect.map(keptOf(person), (kept) => kept?.login),
		signIn,
		signOut: (person: string) => oneAtATime.withPermits(1)(drop(person)),
		tokenOf,
	}
}
export type GitHubPeople = ReturnType<typeof makeGitHubPeople>
