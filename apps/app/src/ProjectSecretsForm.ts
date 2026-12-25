import {
	ProjectSecretName,
	SECRET_HOSTS_MOST,
	SecretHost,
	SecretValue,
} from "@kira/board/ProjectSecrets"
import type { RepoAccessShown } from "@kira/board/ProjectSecrets"
import { SecretHeader } from "@kira/board/SecretRefs"
import { Schema } from "effect"
import { linesOf } from "./ProjectCloudForm.ts"

// A project's repository access and secrets as their forms hold them: words in boxes, turned into
// what the server takes, or into what is wrong in the person's own terms. The limits are the
// service's own, so what is accepted here the service keeps.

/** A token or a value, checked: its limits are said, its characters never. */
type ValueFrom =
	| { readonly _tag: "Valid"; readonly value: string }
	| { readonly _tag: "Invalid"; readonly why: string }

const NOT_A_VALUE = "The value is 8 characters or more, with no spaces."

/** What a token or a secret's value must be. */
export const valueFrom = (typed: string): ValueFrom => {
	// pasted with a line break on the end is the usual way a token goes wrong
	const value = typed.trim()
	return Schema.is(SecretValue)(value)
		? { _tag: "Valid", value }
		: { _tag: "Invalid", why: NOT_A_VALUE }
}

/** A secret, ready to send: the name, the value, and the hosts it may be sent to. */
type SecretFrom =
	| {
			readonly _tag: "Valid"
			readonly name: string
			readonly value: string
			readonly hosts: ReadonlyArray<string>
			/** the header it travels in; none, Authorization */
			readonly header?: string
	  }
	| { readonly _tag: "Invalid"; readonly why: string }

const invalid = (why: string): SecretFrom => ({ _tag: "Invalid", why })

/** The hosts typed, one a line or parted by commas, in lower case and none twice. */
export const hostsOf = (text: string): ReadonlyArray<string> => [
	...new Set(linesOf(text).map((host) => host.toLowerCase())),
]

/** The first thing wrong with a secret's boxes, or what to send. */
export const secretFrom = (draft: {
	readonly name: string
	readonly value: string
	readonly hosts: string
	readonly header: string
}): SecretFrom => {
	const name = draft.name.trim()
	if (!/^[A-Z_][A-Z0-9_]*$/u.test(name) || name.length > 64) {
		return invalid(
			"Name: capitals, digits and underscores, not starting with a digit, up to 64 characters, like NPM_TOKEN.",
		)
	}
	if (!Schema.is(ProjectSecretName)(name)) {
		return invalid(`${name} is set by the machine itself: choose another name.`)
	}
	const value = valueFrom(draft.value)
	if (value._tag === "Invalid") {
		return invalid(value.why)
	}
	const hosts = hostsOf(draft.hosts)
	if (hosts.length === 0) {
		return invalid(
			"Hosts: at least one. A secret is only ever sent to the hosts named here, and to none by default.",
		)
	}
	if (hosts.length > SECRET_HOSTS_MOST) {
		return invalid(`Hosts: at most ${SECRET_HOSTS_MOST}.`)
	}
	const bad = hosts.find((host) => !Schema.is(SecretHost)(host))
	if (bad !== undefined) {
		return invalid(`Hosts: "${bad}" is not an exact host name (no wildcard, scheme or path).`)
	}
	const header = draft.header.trim()
	if (header === "") {
		return { _tag: "Valid", name, value: value.value, hosts }
	}
	if (!Schema.is(SecretHeader)(header)) {
		return invalid(`Header: "${header}" can't carry a secret. It is a name such as X-Api-Key.`)
	}
	return { _tag: "Valid", name, value: value.value, hosts, header }
}

const dayOf = (at: string | null): string => {
	if (at === null) {
		return ""
	}
	const date = new Date(at)
	return Number.isNaN(date.getTime())
		? ""
		: ` on ${new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", year: "numeric" }).format(date)}`
}

/** Who set a value and when, as a sentence part: "by Ada on 15 Dec 2026". */
export const setBy = (by: string | null, at: string | null): string =>
	`${by === null ? "by a teammate" : `by ${by}`}${dayOf(at)}`

/** What the project's row says of its repository access. */
export const accessSummary = (shown: RepoAccessShown | undefined): string => {
	switch (shown?._tag) {
		case "Set": {
			return "Set"
		}
		case "ForAnother": {
			return "For another address"
		}
		default: {
			return "Not set"
		}
	}
}

/** What the sheet says of it, and what it asks for. */
export const accessWords = (shown: RepoAccessShown | undefined, repo: string): string => {
	switch (shown?._tag) {
		case "Set": {
			if (shown.byApp === true) {
				return `The workspace's app on GitHub gives sessions access to ${repo}. Its token is kept on the agent service and replaced every hour. Give a token to use that instead.`
			}
			return `Access to ${repo} was set ${setBy(shown.by, shown.at)}. Its token is kept on the agent service and cannot be shown again: give a new one to replace it.`
		}
		case "ForAnother": {
			return `Access was set ${setBy(shown.by, shown.at)} for ${shown.was}, which is not this project's repository now, so it is not used. Give a token for ${repo} to set it again; the old one is then taken away.`
		}
		default: {
			return `No access yet: sessions of this project can read ${repo} only if it is public, and cannot push.`
		}
	}
}

/** The agent service's own note on where a secret goes. */
export const SECRETS_NOTE =
	"A session's machine holds only a placeholder for each secret. The agent service adds the real value, outside the machine, to https requests to the hosts named here, and to no others. Where the cloud environment's network lists hosts, a secret reaches the machine only if one of its hosts is listed there. Saving a name that is already there replaces it."

/** The same for a bot's own, with who gets it and from when. */
export const BOT_SECRETS_NOTE =
	"The bot never reads a secret: its computer holds only a placeholder, and the agent service adds the real value, outside it, to https requests to the hosts named here, and to no others. A secret reaches your conversations begun after it is saved, so reset one to use it there, and automations this bot runs. A teammate's conversations never get it. While it has one, the bot asks before each command, unless it is set to Trust it. Taking one away stops it everywhere at once. Saving a name that is already there replaces it."
