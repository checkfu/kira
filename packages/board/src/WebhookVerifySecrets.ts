import { Option, Schema } from "effect"
import { Definition } from "./AutomationDefinition.ts"
import { secretsIn } from "./SecretRefs.ts"
import { rows } from "./Sql.ts"
import type { Sql } from "./Sql.ts"

/**
 * The signing secret a checked webhook address verifies deliveries with, by the person it is for
 * and the name they gave it. A signature is checked where the delivery is read — at the door, on
 * this server — so the value must be here, though every other secret's value is kept only on the
 * agent service. It is kept the once a person gives it, when a webhook trigger of theirs names it;
 * replaced when they replace it; dropped when they drop the secret. Never shown again, and never
 * in a backup.
 */

/** Whether a definition's webhook trigger checks its deliveries by this secret's name. */
const checksBy = (definition: unknown, name: string): boolean =>
	Option.exists(Schema.decodeUnknownOption(Definition)(definition), (each) =>
		each.trigger.kind === "webhook" &&
		each.trigger.verification !== undefined &&
		each.trigger.verification._tag !== "None"
			? secretsIn(each.trigger.verification.secretRef).includes(name)
			: false,
	)

const Named = Schema.Struct({ definition: Schema.NullOr(Schema.fromJsonString(Schema.Json)) })

export const makeWebhookVerifySecrets = (sql: Sql) => ({
	/**
	 * The value of a secret, given the once, kept where one of the person's webhook triggers
	 * checks its deliveries by it; nothing is kept where none does.
	 */
	keptFor: (owner: string, name: string, value: string): void => {
		const users = rows(
			sql,
			Named,
			`SELECT version.definition FROM automations
			JOIN automation_versions AS version ON version.automation = automations.id
				AND version.number IN (automations.live, automations.latest)
			WHERE lower(COALESCE(automations.turned_on_by, automations.created_by)) = ?
				AND instr(version.definition, ?) > 0`,
			owner.toLowerCase(),
			name,
		)
		if (users.some(({ definition }) => checksBy(definition, name))) {
			sql.run(
				"INSERT OR REPLACE INTO webhook_verify_secrets (owner, name, value) VALUES (?, ?, ?)",
				owner.toLowerCase(),
				name,
				value,
			)
		}
	},

	/** The value kept for the person's secret of this name, for checking a delivery with; undefined for none. */
	valueOf: (owner: string, name: string): string | undefined =>
		rows(
			sql,
			Schema.Struct({ value: Schema.String }),
			"SELECT value FROM webhook_verify_secrets WHERE owner = ? AND name = ?",
			owner.toLowerCase(),
			name,
		)[0]?.value,

	/** The secret is gone: its value here goes with it. */
	dropped: (owner: string, name: string): void => {
		sql.run(
			"DELETE FROM webhook_verify_secrets WHERE owner = ? AND name = ?",
			owner.toLowerCase(),
			name,
		)
	},
})
export type WebhookVerifySecrets = ReturnType<typeof makeWebhookVerifySecrets>
