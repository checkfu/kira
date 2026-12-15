// A link on a shape: where a press of its mark goes. Only a web address is kept, http or https: a
// pasted board or a hand-edited one can hold anything, and `javascript:` or `data:` on a mark
// must never run. The same check is made when a link is typed and when one is drawn.

/** The most a link may hold. */
export const LINK_MOST = 2000

/** What a link is told to be, when it is not one. */
export const LINK_WORDS = "A link starts with http:// or https://"

/**
 * The address a text names, as the browser reads it, or null when it is none of ours: not a URL, not
 * http or https, or too long. Spaces at either end are dropped.
 */
export const linkAddress = (text: string): string | null => {
	const trimmed = text.trim()
	if (trimmed === "" || trimmed.length > LINK_MOST) {
		return null
	}
	try {
		const url = new URL(trimmed)
		return (url.protocol === "http:" || url.protocol === "https:") && url.hostname !== ""
			? url.href
			: null
	} catch {
		return null
	}
}
