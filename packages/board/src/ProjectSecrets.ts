import { Schema } from "effect"
import { checkedSecret, SecretHeader, SecretValue, SentSecret } from "./SecretRefs.ts"
import type { NewSecret } from "./SecretRefs.ts"

// A project's secrets, and its repository's access, as a person gives them: the one time kira sees a
// value. A bot's own secrets are the same thing in the bot's vault. Each goes straight to the agent
// service's vault; kira keeps none of it, only what the service's credential says of it (a name, who
// set it, when). These are the limits the service itself holds, so what the form accepts the service
// takes.

export { SecretValue }

/** The variable names the machine sets itself, which a secret may not take. */
const RESERVED = new Set([
	"PATH",
	"HOME",
	"USER",
	"SHELL",
	"PWD",
	"IFS",
	"NODE_EXTRA_CA_CERTS",
	"SSL_CERT_FILE",
	"SSL_CERT_DIR",
	"REQUESTS_CA_BUNDLE",
	"CURL_CA_BUNDLE",
	"HTTP_PROXY",
	"HTTPS_PROXY",
	"NO_PROXY",
	"ALL_PROXY",
	"BASH_ENV",
	"ENV",
])
const RESERVED_PREFIXES = ["LD_", "GIT_", "BASH_FUNC_"]

/** The environment variable a session's machine holds a placeholder for a secret in. */
export const ProjectSecretName = Schema.String.check(
	Schema.isMaxLength(64),
	Schema.isPattern(/^[A-Z_][A-Z0-9_]*$/u),
	Schema.makeFilter(
		(name: string) =>
			(!RESERVED.has(name) && !RESERVED_PREFIXES.some((prefix) => name.startsWith(prefix))) ||
			`${name} is set by the machine itself: choose another name`,
	),
)

/** A host a secret may be sent to: its exact name, over https, on any path. No wildcard, scheme or path. */
export const SecretHost = Schema.String.check(
	Schema.isMinLength(1),
	Schema.isMaxLength(253),
	Schema.isPattern(/^[A-Za-z0-9](?:[A-Za-z0-9.-]*[A-Za-z0-9])?$/u),
)

/**
 * A secret a bot asks for as its own, with its address as it is kept: the whole host, since a
 * machine's secret is bound to hosts and no path. Else why it can't be one, in words.
 */
export const checkedOwnSecret = (given: NewSecret): ReturnType<typeof checkedSecret> => {
	const made = checkedSecret(given)
	if ("why" in made) {
		return made
	}
	const { host } = new URL(made.secret.site)
	if (!Schema.is(SecretHost)(host)) {
		return { why: "Say the address by its host's name, with no port." }
	}
	if (!Schema.is(ProjectSecretName)(given.name)) {
		return { why: `${given.name} is a variable your computer sets itself: pick another name.` }
	}
	return { secret: { ...made.secret, site: `https://${host}` } }
}

/** The most hosts one secret may be sent to: the agent service's own (eight), which refuses a credential with more when it is kept. */
export const SECRET_HOSTS_MOST = 8

/** The hosts a secret may be sent to: at least one, so a secret is never sent anywhere, and none twice. */
export const SecretHosts = Schema.Array(SecretHost).check(
	Schema.isMinLength(1),
	Schema.isMaxLength(SECRET_HOSTS_MOST),
	Schema.makeFilter(
		(hosts: ReadonlyArray<string>) =>
			new Set(hosts.map((host) => host.toLowerCase())).size === hosts.length ||
			"Each host may appear only once.",
	),
)

/** What a person gives for a secret. */
export const GivenSecret = Schema.Struct({
	value: SentSecret,
	hosts: SecretHosts,
	/** the header it travels in, the value alone; left out, Authorization as a bearer */
	header: Schema.optional(SecretHeader),
})
export type GivenSecret = typeof GivenSecret.Type

/** What a person gives for a repository's access: a token, or their yes to the workspace's app on GitHub. */
export const GivenRepoAccess = Schema.Union([
	Schema.Struct({ value: SentSecret }),
	Schema.Struct({ app: Schema.Literal(true) }),
])

/** A secret as a page shows it: never its value. */
export const ProjectSecretShown = Schema.Struct({
	name: Schema.String,
	hosts: Schema.Array(Schema.String),
	/** the header it travels in, where that is not Authorization */
	header: Schema.optional(Schema.String),
	by: Schema.NullOr(Schema.String),
	at: Schema.NullOr(Schema.String),
})
export type ProjectSecretShown = typeof ProjectSecretShown.Type

/**
 * A repository's access as a page shows it: none; for the repository it has now, by whom and when;
 * or for another, the one the project had before its address was changed (so it is not used, and
 * the page asks again).
 */
/** Whether the workspace's app on GitHub is on the repository, so it can be asked in place of a token. */
const canApp = Schema.optional(Schema.Boolean)
export const RepoAccessShown = Schema.Union([
	Schema.TaggedStruct("None", { canApp }),
	Schema.TaggedStruct("Set", {
		canApp,
		/** the app gives it, and no pasted token */
		byApp: Schema.optional(Schema.Boolean),
		repo: Schema.String,
		by: Schema.NullOr(Schema.String),
		at: Schema.NullOr(Schema.String),
	}),
	Schema.TaggedStruct("ForAnother", {
		canApp,
		was: Schema.String,
		by: Schema.NullOr(Schema.String),
		at: Schema.NullOr(Schema.String),
	}),
])
export type RepoAccessShown = typeof RepoAccessShown.Type

/** What a token to push needs, said where a person makes one: the smallest rights, by what the agent will do. */
export const REPO_ACCESS_HELP = {
	where: "https://github.com/settings/personal-access-tokens/new",
	read: "To let the agent read the repository: a fine-grained token for this repository alone, with Contents: Read-only.",
	push: "To let it also push branches: the same token with Contents: Read and write. It is sent to github.com for this repository and nowhere else, so it does not open a pull request: that is a call to api.github.com, which takes a secret named GH_TOKEN for the host api.github.com, with Pull requests: Read and write.",
} as const
