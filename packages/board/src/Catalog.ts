import { Effect, Schema } from "effect"

// The apps a bot can be connected to, as the agent service lists them: its own catalogue, read live
// and never copied into kira, so no app is named here. A row says how the app signs in before
// anyone picks it. Only what a connection of kira's can use is kept of an entry: a server's address
// (which may hold {setting} placeholders a person fills in) and how it signs in.

/** How an app signs in, as a person is told before choosing it. */
const CatalogHow = Schema.Literals(["key", "sign_in", "open", "other"])
type CatalogHow = typeof CatalogHow.Type

/**
 * Whether kira can connect an app that signs in so: a key goes to the vault, an open one needs none, and an
 * account is signed in at the app's own page, with the tokens going to the vault.
 */
export const canConnect = (how: CatalogHow): boolean =>
	how === "key" || how === "open" || how === "sign_in"

/** One way the entry says its server signs in. */
interface CatalogAuth {
	readonly kind: "oauth" | "header" | "basic" | "manual"
	readonly header?: string | undefined
	readonly permissions?: string | undefined
}

/**
 * How an app signs in, from the ways its entry names. One that takes a key says so even when it
 * also offers a sign-in, since a key is the shorter way; one with no way named needs none; one that
 * only signs in is signed in to at its own page; one that takes a login or a token set up by hand
 * cannot be connected from here, and says why.
 */
export const howOf = (auth: ReadonlyArray<CatalogAuth>): CatalogHow => {
	if (auth.length === 0) {
		return "open"
	}
	if (auth.some((each) => each.kind === "header")) {
		return "key"
	}
	return auth.some((each) => each.kind === "oauth") ? "sign_in" : "other"
}

/** What a person is told of each way, in a few words. */
export const HOW_WORDS: Readonly<Record<CatalogHow, string>> = {
	key: "Key",
	sign_in: "Sign-in",
	open: "No sign-in",
	other: "Other setup",
}

/** Why one can't be chosen here, or null when it can. */
export const whyNot = (how: CatalogHow): string | null =>
	how === "other" ? "This app needs a setup kira can't do from here." : null

/** A setting an app's address or sign-in takes: its label, what it is for, and what to start with. */
const CatalogSetting = Schema.Struct({
	id: Schema.String,
	label: Schema.String,
	help: Schema.NullOr(Schema.String),
	placeholder: Schema.NullOr(Schema.String),
	default: Schema.NullOr(Schema.String),
	choices: Schema.Array(Schema.Struct({ value: Schema.String, label: Schema.String })),
})
type CatalogSetting = typeof CatalogSetting.Type

/** A line of the list: enough to search by and to choose, and how it signs in. */
export const CatalogRow = Schema.Struct({
	id: Schema.String,
	name: Schema.String,
	domain: Schema.NullOr(Schema.String),
	categories: Schema.Array(Schema.String),
	/** null while the service has not said (its details could not be read just now) */
	how: Schema.NullOr(CatalogHow),
})
export type CatalogRow = typeof CatalogRow.Type

/** A page of the list. `unavailable` is a service that has no catalogue. */
export const CatalogList = Schema.Union([
	Schema.TaggedStruct("Listed", {
		rows: Schema.Array(CatalogRow),
		next: Schema.NullOr(Schema.String),
		/** the apps most teams reach for, on the first page of the unsearched list only */
		popular: Schema.Array(CatalogRow).pipe(Schema.withDecodingDefaultKey(Effect.succeed([]))),
	}),
	Schema.TaggedStruct("Unavailable", {}),
])
export type CatalogList = typeof CatalogList.Type

/** One entry, with what the form to connect it needs. */
export const CatalogDetail = Schema.Struct({
	id: Schema.String,
	name: Schema.String,
	domain: Schema.NullOr(Schema.String),
	categories: Schema.Array(Schema.String),
	how: CatalogHow,
	/** its server's address, with {setting} placeholders where a person fills one in */
	url: Schema.String,
	settings: Schema.Array(CatalogSetting),
	/** the header its key goes in, when it names one: otherwise the usual Authorization */
	header: Schema.NullOr(Schema.String),
	/** the rights the key needs, in the app's own words: data, shown as text */
	permissions: Schema.NullOr(Schema.String),
})
export type CatalogDetail = typeof CatalogDetail.Type

/** What a setting's value may be where it is put into an address: a name, never a path or a host of its own. */
const SETTING_VALUE = /^[A-Za-z0-9][A-Za-z0-9._~-]{0,79}$/u

/**
 * The address a chosen app's server is at, once its settings are filled in; or the first one that
 * is missing or can't go in an address (letters, digits, dots, dashes and underscores only, so a
 * value never becomes a path or another host).
 */
export const addressOf = (
	url: string,
	values: Readonly<Record<string, string>>,
):
	| { readonly _tag: "Address"; readonly url: string }
	| { readonly _tag: "Missing"; readonly setting: string }
	| { readonly _tag: "Unfit"; readonly setting: string } => {
	for (const [, id] of url.matchAll(/\{([a-z][a-z0-9_-]{0,79})\}/gu)) {
		const value = (values[id ?? ""] ?? "").trim()
		if (value === "") {
			return { _tag: "Missing", setting: id ?? "" }
		}
		if (!SETTING_VALUE.test(value)) {
			return { _tag: "Unfit", setting: id ?? "" }
		}
	}
	return {
		_tag: "Address",
		url: url.replaceAll(/\{([a-z][a-z0-9_-]{0,79})\}/gu, (_, id: string) =>
			(values[id] ?? "").trim(),
		),
	}
}

/** Whether an address is one kira connects to: https. */
export const isHttpsAddress = (url: string): boolean => {
	try {
		return new URL(url).protocol === "https:"
	} catch {
		return false
	}
}

/**
 * The apps most teams connect first, by the ids the agent service gives them, in the order they are
 * shown. An id the service does not have is left out; the rest of the list follows alphabetically.
 */
export const POPULAR_APPS: ReadonlyArray<string> = [
	"slack",
	"github",
	"google-drive",
	"gmail",
	"google-calendar",
	"notion",
	"jira",
	"asana",
	"hubspot",
	"salesforce",
	"stripe",
	"sentry",
	"vercel",
	"cloudflare",
	"airtable",
	"canva",
	"calendly",
	"intercom",
	"supabase",
]
