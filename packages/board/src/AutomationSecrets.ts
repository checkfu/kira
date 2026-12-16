import { Schema } from "effect"
import { emailOf, personOnly } from "./People.ts"
import type { Records } from "./Records.ts"
import { refusal } from "./Refused.ts"
import { checkedSecret, NewSecret, secretsIn } from "./SecretRefs.ts"
import type { AutomationSecret, HeldSecret } from "./SecretRefs.ts"
import { any, Flag, rows } from "./Sql.ts"
import type { Sql } from "./Sql.ts"
import type { Actor } from "./Values.ts"
import { personFor } from "./Values.ts"

// The secrets a person's automations sign in to other services with. One belongs to the person it
// is for and serves only automations that run as them, as their connections and spending do. Kira
// keeps where the agent service holds its value, and nothing of the value: it goes to the service
// as it is given (apps/server, AutomationSecretRoutes) and can't be read back.

/** The most secrets a person keeps. */
export const SECRETS_MOST = 50

const Row = Schema.Struct({
	...NewSecret.fields,
	vault: Schema.String,
	credential: Schema.String,
	madeAt: Schema.Int,
	replacedAt: Schema.NullOr(Schema.Int),
})
const SELECT =
	"SELECT name, site, header, before, vault, credential, made_at AS madeAt, replaced_at AS replacedAt FROM automation_secrets"

const ownerOf = (actor: Actor) => emailOf(personFor(actor))
const unknown = () => refusal("NotFound", "You have no secret of that name.")

/** `moved`: a person's secrets changed, so what names one is looked at again. */
export const makeAutomationSecrets = (
	sql: Sql,
	records: Pick<Records, "beat">,
	moved: (person: string) => void,
) => {
	const row = (owner: string, name: string) =>
		rows(sql, Row, `${SELECT} WHERE owner = ? AND name = ?`, owner, name)[0]
	/** What names each of a person's secrets, in its live or its newest version. */
	const uses = (owner: string) =>
		rows(
			sql,
			Schema.Struct({
				id: Schema.String,
				title: Schema.String,
				on: Flag,
				definition: Schema.String,
			}),
			`SELECT automations.id, automations.title, automations.turned_on AS "on", version.definition
			FROM automations
			JOIN automation_versions AS version ON version.automation = automations.id
				AND version.number IN (automations.live, automations.latest)
			JOIN bots ON bots.id = json_extract(version.definition, '$.bot')
			WHERE automations.archived = 0 AND lower(bots.owner) = ?
				AND instr(version.definition, 'secrets.') > 0
			ORDER BY automations.title, automations.id`,
			owner,
		).map(({ definition, ...each }) => ({ ...each, names: new Set(secretsIn(definition)) }))
	const shown = (owner: string, kept: ReadonlyArray<typeof Row.Type>) => {
		const users = kept.length === 0 ? [] : uses(owner)
		return kept.map(({ vault: _vault, credential: _credential, ...secret }): AutomationSecret => {
			const named = users.filter((each) => each.names.has(secret.name))
			return {
				...secret,
				usedBy: [...new Map(named.map((each) => [each.id, each])).values()].map((each) => ({
					id: each.id,
					title: each.title,
					on: each.on === 1,
				})),
			}
		})
	}
	const one = (owner: string, name: string): AutomationSecret => {
		const kept = row(owner, name)
		const [found] = kept === undefined ? [] : shown(owner, [kept])
		if (found === undefined) {
			throw unknown()
		}
		return found
	}
	/** Pages read their secrets again, and what names them says how it stands now. */
	const changed = (owner: string) => {
		moved(owner)
		records.beat()
	}

	return {
		/** The caller's own, by name. */
		list: (actor: Actor): ReadonlyArray<AutomationSecret> => {
			const owner = ownerOf(actor)
			return shown(owner, rows(sql, Row, `${SELECT} WHERE owner = ? ORDER BY name`, owner))
		},

		/** Where a person's secret is kept and what it is bound to: for the workflow sent, nothing else. */
		held: (person: string, name: string): HeldSecret | undefined => row(emailOf(person), name),

		/**
		 * Whether this person may add this secret, asked before its value goes anywhere: answers it
		 * as it will be kept, its address in one spelling.
		 */
		mayAdd: (given: NewSecret, actor: Actor): NewSecret => {
			personOnly("AutomationSecret", actor)
			if (!Schema.is(NewSecret)(given)) {
				throw refusal(
					"BadInput",
					"A secret's name is capital letters, digits and _, such as GITHUB_KEY, and its header is one HTTP takes.",
				)
			}
			const made = checkedSecret(given)
			if ("why" in made) {
				throw refusal("BadInput", made.why)
			}
			const owner = ownerOf(actor)
			if (row(owner, given.name) !== undefined) {
				throw refusal(
					"IdTaken",
					`You have a secret called ${given.name}: replace its value instead.`,
				)
			}
			const count = rows(
				sql,
				Schema.Struct({ count: Schema.Int }),
				"SELECT COUNT(*) AS count FROM automation_secrets WHERE owner = ?",
				owner,
			)[0]?.count
			if ((count ?? 0) >= SECRETS_MOST) {
				throw refusal(
					"NotAllowedHere",
					`You keep ${SECRETS_MOST} secrets at most: remove one first.`,
				)
			}
			return made.secret
		},

		/**
		 * The agent service holds its value now. Another of its name made meanwhile stands, and this
		 * one's vault is dropped there.
		 */
		added: (
			secret: NewSecret,
			held: { readonly vault: string; readonly credential: string },
			actor: Actor,
		): AutomationSecret => {
			const owner = ownerOf(actor)
			const stands = sql.atomically(() => {
				// its person was removed, or it was added twice, while the service was asked
				if (
					row(owner, secret.name) !== undefined ||
					!any(sql, "SELECT 1 FROM people WHERE email = ? AND state = 'active'", owner)
				) {
					sql.run("INSERT OR IGNORE INTO hosted_vaults_gone (vault) VALUES (?)", held.vault)
					return false
				}
				sql.run(
					`INSERT INTO automation_secrets (owner, name, site, header, before, vault, credential, made_at)
					VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
					owner,
					secret.name,
					secret.site,
					secret.header,
					secret.before,
					held.vault,
					held.credential,
					actor.at,
				)
				changed(owner)
				return true
			})
			if (!stands) {
				throw refusal(
					"IdTaken",
					`You have a secret called ${secret.name}: replace its value instead.`,
				)
			}
			return one(owner, secret.name)
		},

		/** The caller's own secret whose value is about to be replaced, and where that is kept. */
		mayReplace: (name: string, actor: Actor): HeldSecret => {
			personOnly("AutomationSecret", actor)
			const kept = row(ownerOf(actor), name)
			if (kept === undefined) {
				throw unknown()
			}
			return kept
		},

		/**
		 * Its value was replaced: where it was kept, or in a vault made for it when the service no
		 * longer knew that one, which is then let go.
		 */
		replaced: (
			name: string,
			held: { readonly vault: string; readonly credential: string },
			actor: Actor,
		): AutomationSecret => {
			const owner = ownerOf(actor)
			sql.atomically(() => {
				const kept = row(owner, name)
				if (kept === undefined || kept.vault !== held.vault) {
					// removed meanwhile, its new vault goes; else the one before does
					sql.run(
						"INSERT OR IGNORE INTO hosted_vaults_gone (vault) VALUES (?)",
						kept === undefined ? held.vault : kept.vault,
					)
				}
				sql.run(
					"UPDATE automation_secrets SET vault = ?, credential = ?, replaced_at = ? WHERE owner = ? AND name = ?",
					held.vault,
					held.credential,
					actor.at,
					owner,
					name,
				)
				changed(owner)
			})
			return one(owner, name)
		},

		/**
		 * Takes one away: its vault is dropped on the service (a trigger of its table queues it), and
		 * an automation that is on and names it turns itself off when it is next sent. Asked again,
		 * it is gone already, which is what was asked.
		 */
		remove: (name: string, actor: Actor): string => {
			personOnly("AutomationSecret", actor)
			const owner = ownerOf(actor)
			sql.atomically(() => {
				sql.run("DELETE FROM automation_secrets WHERE owner = ? AND name = ?", owner, name)
				changed(owner)
			})
			return name
		},
	}
}
export type AutomationSecrets = ReturnType<typeof makeAutomationSecrets>
