import { Effect, Schema } from "effect"
import { HeaderName } from "./WebHeaders.ts"
import type { WebHeaders } from "./WebHeaders.ts"

// A secret an automation's web request signs in with. Its value lives only on the agent service,
// in a vault of its own that no session is given; kira keeps its name and where it may be sent. A
// step names it in a header, {{secrets.NAME}}, and the service puts the value in as the request
// goes out. It is bound, when made, to one address and one header, and the service holds to both:
// a step that points somewhere else cannot carry it there.

/** A secret's name, as a header names it. */
export const SecretName = Schema.String.check(Schema.isPattern(/^[A-Z][A-Z0-9_]{0,39}$/u))
/** What is written in the header before the value, "Bearer " among them; braces would be a template's. */
const Before = Schema.String.check(Schema.isMaxLength(100), Schema.isPattern(/^[ -z|~]*$/u))
/** A value as the agent service takes one: 8 characters or more, no spaces or line breaks. */
export const SecretValue = Schema.String.check(
	Schema.isMinLength(8),
	Schema.isMaxLength(16_384),
	Schema.isPattern(/^[!-~]+$/u),
)
/** A team chat app's signing secret as the agent service takes one: it signs what the app sends. */
export const SigningSecret = Schema.String.check(
	Schema.isMinLength(16),
	Schema.isMaxLength(512),
	Schema.isPattern(/^[!-~]+$/u),
)
/** What a person is told of a signing secret that isn't one: by the form, and by the server. */
export const WRONG_SIGNING =
	"A signing secret has 16 to 512 visible characters, with no spaces or line breaks."
/** A value as a route takes one: wrapped as it is read, so it is never in a log, a fault or an answer. */
export const SentSecret = Schema.RedactedFromValue(SecretValue)

/** What a person gives for a secret, but for its value. */
export const NewSecret = Schema.Struct({
	name: SecretName,
	/** the address it may be sent to, and everything under it: https://api.example.com/v1 */
	site: Schema.String.check(Schema.isMaxLength(500)),
	header: HeaderName,
	before: Before,
})
export type NewSecret = typeof NewSecret.Type

/** A secret as its person sees it: never its value. */
export const AutomationSecret = Schema.Struct({
	...NewSecret.fields,
	madeAt: Schema.Int,
	replacedAt: Schema.NullOr(Schema.Int),
	/** the automations whose live or newest version names it, by title */
	usedBy: Schema.Array(
		Schema.Struct({ id: Schema.String, title: Schema.String, on: Schema.Boolean }),
	).pipe(Schema.withDecodingDefaultKey(Effect.succeed([]))),
})
export type AutomationSecret = typeof AutomationSecret.Type

/** Where its value is on the agent service, and what it is bound to. */
export interface HeldSecret extends NewSecret {
	readonly vault: string
	readonly credential: string
}

/** Finds one of a person's secrets by its name. */
export type SecretOf = (name: string) => HeldSecret | undefined

// one that is never closed is matched too, so that the words after it are looked through once
const REF = /\{\{\s*secrets\.([A-Za-z0-9_]*)[^}]*(\}\})?/gu

/** How a header names a secret. */
export const secretRef = (name: string): string => `{{secrets.${name}}}`

/** The secrets a text names, in order. */
export const secretsIn = (text: string): ReadonlyArray<string> =>
	[...text.matchAll(REF)].flatMap(([, name = "", closed]) => (closed === undefined ? [] : [name]))

/** An address as a secret is bound to it: its host in lower case, no query, no slash at its end. */
export const siteOf = (written: string): string | null => {
	const text = written.trim()
	if (!URL.canParse(text)) {
		return null
	}
	const url = new URL(text)
	return url.protocol === "https:" &&
		url.username === "" &&
		url.password === "" &&
		url.search === "" &&
		url.hash === "" &&
		!/[{}]/u.test(text)
		? `https://${url.host}${url.pathname.replace(/\/+$/u, "")}`
		: null
}

/** Whether a step's address is the secret's, or under it. What a step fills in, the service checks. */
export const under = (url: string, site: string): boolean => {
	const host = /^https:\/\/([^/{}?\s]+)/u.exec(url)?.[1]
	if (host === undefined) {
		return false
	}
	const at = `https://${host.toLowerCase()}${url.slice("https://".length + host.length)}`
	return at.startsWith(site) && ["", "/", "?"].includes(at.charAt(site.length))
}

interface WebStep {
	readonly kind: "web"
	readonly url: string
	readonly headers?: WebHeaders | undefined
}

/** The header of a request that names a secret, and which: the first, for a step already checked. */
export const secretHeader = (
	step: WebStep,
): { readonly header: string; readonly name: string } | undefined => {
	for (const [header, value] of Object.entries(step.headers ?? {})) {
		const name = secretsIn(value)[0]
		if (name !== undefined) {
			return { header, name }
		}
	}
	return undefined
}

/** Why a request can't carry the secrets it names, in words; none when it can. */
const webProblems = (step: WebStep, secretOf: SecretOf): ReadonlyArray<string> => {
	const named = Object.entries(step.headers ?? {}).flatMap(([header, value]) =>
		secretsIn(value).map((name) => ({ header, value, name })),
	)
	if (named.length > 1) {
		return ["It names more than one secret: a request carries one."]
	}
	return named.flatMap(({ header, value, name }) => {
		const secret = secretOf(name)
		if (secret === undefined) {
			return [`There's no secret called ${name} for the person it runs as: add it under Secrets.`]
		}
		if (!under(step.url, secret.site)) {
			return [`${name} may only be sent to ${secret.site}, and this request goes elsewhere.`]
		}
		if (
			header.toLowerCase() !== secret.header.toLowerCase() ||
			value.trim() !== `${secret.before}${secretRef(name)}`.trim()
		) {
			return [
				`${name} is sent as the header ${secret.header}: ${secret.before}${secretRef(name)}. Write it so.`,
			]
		}
		return []
	})
}

/**
 * Why the steps can't have the secrets they name: one that isn't there, isn't for that address or
 * header, or is named anywhere but a request's header, where its value would have to be read.
 */
export const secretProblems = (
	steps: Readonly<Record<string, { readonly kind: string } | WebStep>>,
	secretOf: SecretOf,
): ReadonlyArray<{ readonly step: string; readonly why: string }> =>
	Object.entries(steps).flatMap(([step, value]) => {
		const web = isWeb(value) ? value : undefined
		const elsewhere = secretsIn(
			JSON.stringify(web === undefined ? value : { ...web, headers: undefined }),
		)[0]
		return [
			...(elsewhere === undefined
				? []
				: [`It names the secret ${elsewhere}, which only a web request's header may.`]),
			...(web === undefined ? [] : webProblems(web, secretOf)),
		].map((why) => ({ step, why }))
	})

const isWeb = (step: { readonly kind: string } | WebStep): step is WebStep => step.kind === "web"

/** The headers the agent service puts no secret in: they say what the request is, or are the service's. */
const NOT_A_SECRETS =
	/^(accept|content-type|content-length|host|cookie|connection|transfer-encoding|proxy-.*|mcp-.*)$/iu

/** A header a secret may travel in. */
export const SecretHeader = HeaderName.check(
	Schema.makeFilter(
		(header: string) =>
			!NOT_A_SECRETS.test(header) ||
			`A secret can't be sent in the ${header} header: pick another.`,
	),
)

/** Why this can't be a secret, in words, with its address as it is kept; else that. */
export const checkedSecret = (
	given: NewSecret,
): { readonly secret: NewSecret } | { readonly why: string } => {
	const site = siteOf(given.site)
	if (site === null) {
		return { why: "Say the address it is sent to, starting with https:// and with no ? in it." }
	}
	if (NOT_A_SECRETS.test(given.header)) {
		return { why: `A secret can't be sent in the ${given.header} header: pick another.` }
	}
	return { secret: { ...given, site } }
}
