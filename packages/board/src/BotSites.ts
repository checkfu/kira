import { Option, Schema } from "effect"

// Which websites a bot that lives in kira may read, as its person chose, site by site. What holds a bot
// to it is BotSiteAnswers.ts, and for a page a watch is to read, the door (Door.ts).

export const SITES_MOST = 50
const HOST_MOST = 253
// a browser's URL takes "two words.com" for a host and the server's does not: a site's name is these alone
const HOST_NAME = /^[a-z0-9_-]+(?:\.[a-z0-9_-]+)+$/u

/** What a bot may do with a site: read it, ask first each time, or never read it. */
export const SiteSays = Schema.Literals(["allow", "ask", "block"])
export type SiteSays = typeof SiteSays.Type

/** A host as the list keeps it: as a browser writes it, with no "www." and no dot at its end. */
const plainHost = (hostname: string): string =>
	hostname
		.toLowerCase()
		.replace(/(?<!\.)\.+$/u, "")
		.replace(/^(?:www\.)+(?=.*\.)/u, "")

/** The host of a page's address; undefined for what is no address on the web. */
export const hostOf = (address: string): string | undefined => {
	const url = URL.canParse(address) ? new URL(address) : undefined
	return url !== undefined && /^https?:$/u.test(url.protocol) ? plainHost(url.hostname) : undefined
}

/** The site a person means by what they typed, an address or a host; undefined where it names none. */
export const siteNamed = (typed: string): string | undefined => {
	const text = typed.trim()
	// a mail address, or one with a name before its host, which a reader takes for the site
	if (/^[^/?#]*(?:\/\/[^/?#]*)?@/u.test(text)) {
		return undefined
	}
	const host = hostOf(/^[a-z][a-z0-9+.-]*:\/\//iu.test(text) ? text : `https://${text}`)
	return host !== undefined && HOST_NAME.test(host) && host.length <= HOST_MOST ? host : undefined
}

const SiteHost = Schema.String.check(
	Schema.makeFilter((host: string) => siteNamed(host) === host || "Name a website, as example.com"),
)

export const Sites = Schema.Array(Schema.Struct({ host: SiteHost, says: SiteSays })).check(
	Schema.isMaxLength(SITES_MOST),
	Schema.makeFilter(
		(sites) =>
			new Set(sites.map(({ host }) => host)).size === sites.length || "Each website is listed once",
	),
)
export type Sites = typeof Sites.Type

/** One website put on the list, changed there, or taken off it (null): the others stay as they are. */
export const SiteChange = Schema.Struct({ host: SiteHost, says: Schema.NullOr(SiteSays) })

/** The list once these are changed. */
export const sitesAfter = (sites: Sites, changes: ReadonlyArray<typeof SiteChange.Type>): Sites => {
	const now = new Map(sites.map(({ host, says }) => [host, says]))
	for (const { host, says } of changes) {
		if (says === null) {
			now.delete(host)
		} else {
			now.set(host, says)
		}
	}
	return Array.from(now, ([host, says]) => ({ host, says }))
}

const SitesJson = Schema.fromJsonString(Sites)
/** The list as a bot's row keeps it, in one spelling. */
export const sitesText = (sites: Sites): string =>
	JSON.stringify(
		sites.toSorted((a, b) => (a.host < b.host ? -1 : 1)).map(({ host, says }) => ({ host, says })),
	)
/** The list read back; none for a text that is no list. */
export const readSites = Schema.decodeOption(SitesJson)
/** The same read back, to be shown. */
export const sitesOf = (text: string): Sites => Option.getOrElse(readSites(text), () => [])
/** The field of a bot's record that holds it. */
export const SitesText = Schema.String.check(
	Schema.makeFilter((text: string) => Option.isSome(readSites(text))),
)

/**
 * What the list says of a page: by its site, or the nearest above it that is named, so a rule for
 * example.com holds for docs.example.com unless that has its own. A page of a site not named may be
 * read; an address that can't be made out is asked about.
 */
export const saysOf = (sites: Sites, address: string): SiteSays => {
	const host = hostOf(address)
	if (host === undefined) {
		return sites.length === 0 ? "allow" : "ask"
	}
	const [nearest] = sites
		.filter((site) => host === site.host || host.endsWith(`.${site.host}`))
		.toSorted((a, b) => b.host.length - a.host.length)
	return nearest?.says ?? "allow"
}
