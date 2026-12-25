/**
 * The addresses a session's running app is shown at from another device: each a name of its own under
 * a domain that serves nothing else of kira's, so the app's own paths and cookies work, and no code
 * of it is ever on an address kira signs anyone in at.
 */

/** The setting that names that domain; unset, an app is shown only on the computer it runs on. */
export const PREVIEW_DOMAIN_KEY = "KIRA_PREVIEW_DOMAIN"
/** The setting as it may be: none, or a domain. */
export const PREVIEW_DOMAIN = /^$|^(?:[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\.)+[a-z]{2,}$/u

/** Which of them a request came to, as its Worker tells the server: only that Worker sets it. */
export const PREVIEW_HEADER = "x-kira-preview"

/** Where a browser comes in from kira's page: a path of kira's own, in front of the app's. */
export const ENTER_PATH = "/.kira/enter"

const LABEL = /^\d{1,5}-[0-9a-f]{20}$/u

/** The name in front of the domain, where it is one an app could be shown at. */
export const labelIn = (hostname: string, domain: string): string | undefined => {
	const label = hostname.endsWith(`.${domain}`) ? hostname.slice(0, -domain.length - 1) : ""
	return domain !== "" && LABEL.test(label) ? label : undefined
}
