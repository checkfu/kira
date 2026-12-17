import { Effect, Schema } from "effect"
import { rows } from "./Sql.ts"
import type { Sql } from "./Sql.ts"

/**
 * What an automation's webhook has delivered: the last few, so a draft's trigger can take its
 * fields from one, and a delivery that failed its signature check is kept with why. Headers are
 * kept without their secrets — a signature is checked and gone, and what a sender sent to prove
 * itself is not read again. Kept to five as new ones come; they go with the automation.
 */

/** The deliveries kept for one automation: the newest five. */
export const SAMPLES_KEPT = 5

/** One delivery, as it came: when, its headers as JSON, its body, and why it was not taken. */
export const WebhookSample = Schema.Struct({
	at: Schema.Int,
	headers: Schema.String,
	body: Schema.String,
	note: Schema.NullOr(Schema.String).pipe(Schema.withDecodingDefaultKey(Effect.succeed(null))),
})
export type WebhookSample = typeof WebhookSample.Type

export const makeWebhookSamples = (sql: Sql) => ({
	/**
	 * A delivery, as it came: its headers without their secrets as JSON, and its body. `note`
	 * says why nothing was done with it, as a signature that didn't match; null for one taken.
	 */
	kept: (
		automation: string,
		at: number,
		headers: string,
		body: string,
		note: string | null,
	): void =>
		sql.atomically(() => {
			sql.run(
				"INSERT INTO webhook_samples (automation, at, headers, body, note) VALUES (?, ?, ?, ?, ?)",
				automation,
				at,
				headers,
				body,
				note,
			)
			sql.run(
				`DELETE FROM webhook_samples WHERE automation = ? AND rowid NOT IN
				(SELECT rowid FROM webhook_samples WHERE automation = ? ORDER BY at DESC, rowid DESC LIMIT ?)`,
				automation,
				automation,
				SAMPLES_KEPT,
			)
		}),

	/** Its deliveries, newest first, at most five. */
	of: (automation: string): ReadonlyArray<WebhookSample> =>
		rows(
			sql,
			WebhookSample,
			`SELECT at, headers, body, note FROM webhook_samples
			WHERE automation = ? ORDER BY at DESC, rowid DESC LIMIT ?`,
			automation,
			SAMPLES_KEPT,
		),
})
export type WebhookSamples = ReturnType<typeof makeWebhookSamples>
