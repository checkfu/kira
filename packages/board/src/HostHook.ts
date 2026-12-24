import { Effect, Schema } from "effect"
import { rows } from "./Sql.ts"
import type { Sql } from "./Sql.ts"

/**
 * Whether kira hears from the agent service as things happen, instead of asking after each session
 * on a timer. Its webhook is registered by a person's press, once; the service then calls kira's
 * door, signed, when a session starts a turn, stops or ends, and kira looks at that one session at
 * once. Asking on a timer stays as the fallback, so a call that never came strands nothing: how often
 * it asks follows from one named state, `HookHearing`.
 */

/** The events kira asks the agent service to call about: a session moved, or recorded its outputs. */
export const HOST_HOOK_EVENTS: ReadonlyArray<string> = [
	"session.status_run_started",
	"session.status_idled",
	"session.status_terminated",
	"session.outputs_recorded",
]

/**
 * How kira stands with the agent service's webhook, one at a time:
 * - `off`: none is registered, so every session is asked about on the timer;
 * - `waiting`: registered, and no signed call has come yet: asked about on the timer as before;
 * - `hearing`: a signed call has come, and nothing since showed one missing: asked about slowly;
 * - `missed`: the timer found a session had moved with no call about it: asked about as often as
 *   before, until a signed call comes again.
 */
export const HookHearing = Schema.Literals(["off", "waiting", "hearing", "missed"])
export type HookHearing = typeof HookHearing.Type

/** What the screens may read of it: never the secret. */
export const HostHookShown = Schema.Struct({
	state: HookHearing,
	registeredAt: Schema.NullOr(Schema.Int),
	heardAt: Schema.NullOr(Schema.Int),
	/** what people here go without on the agent service's release, each a sentence; a server from before says none */
	lacks: Schema.Array(Schema.String).pipe(
		Schema.withDecodingDefaultKey(Effect.succeed<ReadonlyArray<string>>([])),
	),
	/** whether that release sets a project's machines' size and sleep; null when it could not be asked */
	machines: Schema.NullOr(Schema.Boolean).pipe(Schema.withDecodingDefaultKey(Effect.succeed(null))),
	/** whether it holds a bot to a monthly limit; null when it could not be asked */
	budgets: Schema.NullOr(Schema.Boolean).pipe(Schema.withDecodingDefaultKey(Effect.succeed(null))),
	/** whether a bot can be set to think more or less; null when it could not be asked */
	efforts: Schema.NullOr(Schema.Boolean).pipe(Schema.withDecodingDefaultKey(Effect.succeed(null))),
})
export type HostHookShown = typeof HostHookShown.Type

const Row = Schema.Struct({
	webhook: Schema.String,
	secret: Schema.String,
	url: Schema.String,
	registeredAt: Schema.Int,
	heardAt: Schema.NullOr(Schema.Int),
	missedAt: Schema.NullOr(Schema.Int),
})

const COLUMNS =
	"webhook, secret, url, registered_at AS registeredAt, heard_at AS heardAt, missed_at AS missedAt"

/** How a registered webhook stands, from when a call last came and when one was last found missing. */
export const hearingOf = (
	row: { readonly heardAt: number | null; readonly missedAt: number | null } | undefined,
): HookHearing =>
	row === undefined
		? "off"
		: row.heardAt === null
			? "waiting"
			: row.missedAt !== null && row.missedAt >= row.heardAt
				? "missed"
				: "hearing"

export const makeHostHook = (sql: Sql) => {
	const read = () => rows(sql, Row, `SELECT ${COLUMNS} FROM host_hook WHERE only_row = 1`)[0]
	return {
		/** How it stands now. */
		hearing: (): HookHearing => hearingOf(read()),

		/** What a screen may read. */
		shown: (): Omit<HostHookShown, "lacks" | "machines" | "budgets" | "efforts"> => {
			const row = read()
			return {
				state: hearingOf(row),
				registeredAt: row?.registeredAt ?? null,
				heardAt: row?.heardAt ?? null,
			}
		},

		/** The address and the id the agent service gave it, for taking it away; never the secret. */
		registered: (): { readonly webhook: string; readonly url: string } | undefined => {
			const row = read()
			return row === undefined ? undefined : { webhook: row.webhook, url: row.url }
		},

		/** The signing secret, for the server alone to check a call with. */
		secret: (): string | undefined => read()?.secret,

		/** The webhook was made on the agent service, which gave its id and its secret (shown once). */
		register: (webhook: string, secret: string, url: string, at: number): void => {
			sql.run(
				`INSERT OR REPLACE INTO host_hook (only_row, webhook, secret, url, registered_at, heard_at, missed_at)
				VALUES (1, ?, ?, ?, ?, NULL, NULL)`,
				webhook,
				secret,
				url,
				at,
			)
		},

		/** It was taken away. */
		forget: (): void => {
			sql.run("DELETE FROM host_hook WHERE only_row = 1")
		},

		/** A signed call came. */
		heard: (at: number): void => {
			sql.run("UPDATE host_hook SET heard_at = ? WHERE only_row = 1", at)
		},

		/** The timer found a session had moved with no call about it, while calls were being heard. */
		missed: (at: number): void => {
			sql.run("UPDATE host_hook SET missed_at = ? WHERE only_row = 1 AND heard_at IS NOT NULL", at)
		},
	}
}
export type HostHook = ReturnType<typeof makeHostHook>
