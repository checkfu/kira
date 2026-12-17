import { Option, Schema } from "effect"
import { Definition } from "./AutomationDefinition.ts"
import { secretsIn } from "./SecretRefs.ts"
import { rows } from "./Sql.ts"
import type { Sql } from "./Sql.ts"

/**
 * The signing secret a checked webhook address verifies deliveries with, by the automation whose
 * address it is and the name its check gives it — keyed by the automation, so Take it over and a
 * hand-over carry the check with the automation. A signature is checked where the delivery is
 * read — at the door, on this server — so the value must be here, though every other secret's
 * value is kept only on the agent service. It is kept the once a person gives it, in the trigger
 * card; replaced when they give it again; dropped when the check stops naming it, and with the
 * automation when it is put away. Never shown again, and never in a backup.
 */

/** The secret names one version's webhook check reads, empty where it checks nothing. The
 * definition is kept as its JSON text, said again as one. */
const namedChecks = (definition: string): ReadonlyArray<string> =>
	Option.match(Schema.decodeOption(Schema.fromJsonString(Definition))(definition), {
		onNone: () => [],
		onSome: (each) =>
			each.trigger.kind === "webhook" &&
			each.trigger.verification !== undefined &&
			each.trigger.verification._tag !== "None"
				? secretsIn(each.trigger.verification.secretRef)
				: [],
	})

/** The secret names the automation's live and newest versions still check by. */
const namedBy = (sql: Sql, automation: string): ReadonlySet<string> =>
	new Set(
		rows(
			sql,
			Schema.Struct({ definition: Schema.String }),
			`SELECT version.definition FROM automations
			JOIN automation_versions AS version ON version.automation = automations.id
				AND version.number IN (automations.live, automations.latest)
			WHERE automations.id = ?`,
			automation,
		).flatMap(({ definition }) => namedChecks(definition)),
	)

/**
 * Drops the values of names neither the live nor the newest version checks by any more: the check
 * changed, and the value of the name it gave up goes with it. Called when a draft with a webhook
 * trigger is saved, so a check the person gave up takes its value with it.
 */
export const dropUnchecked = (sql: Sql, automation: string, given?: string): void => {
	const named = namedBy(sql, automation)
	for (const { name } of rows(
		sql,
		Schema.Struct({ name: Schema.String }),
		"SELECT name FROM webhook_verify_secrets WHERE automation = ?",
		automation,
	)) {
		if (name !== given && !named.has(name)) {
			sql.run(
				"DELETE FROM webhook_verify_secrets WHERE automation = ? AND name = ?",
				automation,
				name,
			)
		}
	}
}

export const makeWebhookVerifySecrets = (sql: Sql) => ({
	/**
	 * The value of a secret, for the automation whose check reads it by this name. The check's
	 * earlier names, which nothing checks by any more, are dropped with it.
	 */
	keptFor: (automation: string, name: string, value: string): void => {
		sql.run(
			"INSERT OR REPLACE INTO webhook_verify_secrets (automation, name, value) VALUES (?, ?, ?)",
			automation,
			name,
			value,
		)
		// the card keeps a value before the draft that names it is saved: what this call kept stands
		dropUnchecked(sql, automation, name)
	},

	/** The value kept for the automation's check of this name, for checking a delivery with; undefined for none. */
	valueOf: (automation: string, name: string): string | undefined =>
		rows(
			sql,
			Schema.Struct({ value: Schema.String }),
			"SELECT value FROM webhook_verify_secrets WHERE automation = ? AND name = ?",
			automation,
			name,
		)[0]?.value,

	/** The value is given anew or the check is gone: the one of this name goes. */
	dropped: (automation: string, name: string): void => {
		sql.run(
			"DELETE FROM webhook_verify_secrets WHERE automation = ? AND name = ?",
			automation,
			name,
		)
	},

	/** The automation is put away: its address takes nothing more, and the values here go with it. */
	putAway: (automation: string): void => {
		sql.run("DELETE FROM webhook_verify_secrets WHERE automation = ?", automation)
	},
})
export type WebhookVerifySecrets = ReturnType<typeof makeWebhookVerifySecrets>
