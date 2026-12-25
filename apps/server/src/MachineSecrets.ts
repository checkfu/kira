import type { ProjectSecretShown } from "@kira/board/ProjectSecrets"
import * as Effect from "effect/Effect"
import type * as Redacted from "effect/Redacted"
import { Answered } from "./Answered.ts"
import type { Checkfu, CheckfuError } from "./Checkfu.ts"

// The secrets a vault gives the machine of every session that is given the vault: a project's, or a
// bot's own. The agent service is the one place they are, name and value: what is here reads its
// credentials, and never has a value but on its way there.

/** What a page is told of a secret that is not one, whichever part of it is wrong. */
export const UNREAD =
	"That can't be saved. A value is 8 characters or more with no spaces; a secret is named as a variable is (capitals, digits and underscores) and has at least one exact host to be sent to. A header of its own is a name such as X-Api-Key."

/** The agent service did not keep or let go of one: its status alone, since its words can repeat what it was sent. */
export const unkept = (failed: CheckfuError): Answered =>
	new Answered({
		status: 502,
		message:
			failed.status >= 400 && failed.status < 500
				? `The agent service wouldn't keep it (${failed.status}).`
				: `The agent service couldn't be reached (${failed.status}), so nothing was saved: try again.`,
	})

type Service = Pick<Checkfu, "credentials" | "addSecret" | "replaceSecret" | "removeKey">
type Kept = Effect.Success<ReturnType<Service["credentials"]>>[number]

/** Whose secrets, as kira says it on each credential: other kinds in the same vault are not touched. */
type SecretsOf =
	| { readonly kira_key: "project_secret"; readonly kira_project: string }
	| { readonly kira_key: "bot_secret"; readonly kira_bot: string }

/** A secret as it is kept, but for its value. */
export interface Secret {
	readonly name: string
	readonly hosts: ReadonlyArray<string>
	readonly header: string
	readonly before: string
	/** who set it: a name, never an address */
	readonly by: string
}

/** How a secret travels when its person named no header, or named one: a header of its own holds the value alone. */
export const travels = (
	header: string | undefined,
): { readonly header: string; readonly before: string } =>
	header === undefined || header.toLowerCase() === "authorization"
		? { header: "Authorization", before: "Bearer " }
		: { header, before: "" }

/**
 * The most secrets a vault gives a session. The agent service gives a machine 16 credentials and
 * starts no session with more; one is left for the project's repository.
 */
const SECRETS_MOST = 15

const nameOf = (each: Kept) => each.auth.name ?? each.display_name ?? ""
const hostsOf = (each: Kept) => (each.auth.allowed_hosts ?? []).map((host) => host.toLowerCase())
const ofKind = (credentials: ReadonlyArray<Kept>, { kira_key }: Pick<SecretsOf, "kira_key">) =>
	credentials.filter((each) => each.metadata?.["kira_key"] === kira_key)

/** The secrets among a vault's credentials, by name: never a value, which the service gives nobody. */
export const secretsAmong = (
	credentials: ReadonlyArray<Kept>,
	of: Pick<SecretsOf, "kira_key">,
): ReadonlyArray<ProjectSecretShown> =>
	ofKind(credentials, of)
		.map((each) => {
			const header = each.auth.send?.name
			return {
				name: nameOf(each),
				hosts: each.auth.allowed_hosts ?? [],
				...(header === undefined || header.toLowerCase() === "authorization" ? {} : { header }),
				by: each.metadata?.["kira_set_by"] ?? null,
				at: each.created_at ?? null,
			}
		})
		.toSorted((a, b) => a.name.localeCompare(b.name))

/** Whether a credential is bound as this secret is, so only its value has to change. */
const boundAs = (each: Kept, { hosts, header, before }: Secret): boolean => {
	const send = each.auth.send
	return (
		JSON.stringify(hostsOf(each).toSorted()) ===
			JSON.stringify(hosts.map((host) => host.toLowerCase()).toSorted()) &&
		(send?.name ?? "Authorization").toLowerCase() === header.toLowerCase() &&
		(send?.value ?? "Bearer {token}") === `${before}{token}`
	)
}

/**
 * Keeps a secret in a vault, or gives the one of that name its new value. Bound to other hosts or
 * another header, it is made anew before the old one goes, so a lost answer never leaves none. Refused
 * where another goes to the same host: the service sends a request there with neither.
 */
export const keepSecret = (
	service: Service,
	vault: string,
	of: SecretsOf,
	secret: Secret,
	value: Redacted.Redacted,
): Effect.Effect<void, Answered> =>
	Effect.gen(function* () {
		const all = ofKind(yield* Effect.mapError(service.credentials(vault), unkept), of)
		const same = all.filter((each) => nameOf(each) === secret.name)
		const others = all.filter((each) => nameOf(each) !== secret.name)
		for (const host of secret.hosts) {
			const there = others.find((each) => hostsOf(each).includes(host.toLowerCase()))
			if (there !== undefined) {
				return yield* new Answered({
					status: 409,
					message: `${nameOf(there)} already goes to ${host}, and a request there can carry only one secret: take that one away first, or replace its value.`,
				})
			}
		}
		if (others.length >= SECRETS_MOST) {
			return yield* new Answered({
				status: 409,
				message: `${SECRETS_MOST} secrets at most: take one away first.`,
			})
		}
		const standing = same.find((each) => boundAs(each, secret))
		// one the service no longer knows is made anew
		const replaced =
			standing !== undefined &&
			(yield* Effect.mapError(
				service.replaceSecret({ vault, credential: standing.id }, value),
				unkept,
			))
		if (!replaced) {
			yield* Effect.mapError(
				service.addSecret(vault, { ...secret, kept: { ...of } }, value),
				unkept,
			)
		}
		yield* Effect.forEach(
			same.filter((each) => !replaced || each !== standing),
			(each) => Effect.mapError(service.removeKey(vault, each.id), unkept),
			{ discard: true },
		)
	})

/** Takes a secret away: the service lets go of its value, and a session that had it is refused there. */
export const takeSecret = (
	service: Service,
	vault: string,
	of: Pick<SecretsOf, "kira_key">,
	name: string,
): Effect.Effect<void, Answered> =>
	service.credentials(vault).pipe(
		Effect.flatMap((credentials) =>
			Effect.forEach(
				ofKind(credentials, of).filter((each) => nameOf(each) === name),
				(each) => service.removeKey(vault, each.id),
				{ discard: true },
			),
		),
		Effect.mapError(unkept),
	)
