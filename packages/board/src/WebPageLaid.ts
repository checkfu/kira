import { wholeAddress } from "./WholeAddress.ts"

/**
 * A page made ready to be laid out where it can do nothing: no script in it, nothing left to fetch,
 * its sheets and pictures put in. A person's browser does this to a page they bring in, and the
 * server's to one an agent does (WebPageScript.ts). It needs a document, and nothing of kira's.
 */

const POLICY = "default-src 'none'; style-src 'unsafe-inline'; img-src data:; font-src data:"

/**
 * The most elements of a page that are brought in: past them it is cut, from its end. A design is
 * kept whole in one row of 1 MB (VERSION_BYTES), which holds about 2,000 layers of a page.
 */
const ELEMENTS_MOST = 1500
export const CUT = "what is further down than its first 1,500 layers"

const lastPart = (address: string) =>
	decodeURI(address.replace(/[?#].*$/u, ""))
		.split("/")
		.at(-1) ?? ""

/** An address on another site, or a picture written into the page: kept as it is. */
const ELSEWHERE = /^(?:https?:|data:image\/)/iu
// one never closed ends where the next begins: a page of another site is gone through once
const URL_CALL = /url\(\s*(?:"([^"]*)"|'([^']*)'|([^"'()\s]+))\s*\)/giu
/** An address that is no picture's: what the resolver takes for one that is missing. */
const NOWHERE = "about:blank"

/** A picture's address where a page puts one off until it is scrolled to, or offers it in sizes. */
const putOff = (image: Element): string | null => {
	const sized = image.getAttribute("srcset") ?? image.getAttribute("data-srcset")
	const [first = ""] = (sized ?? "").trim().split(/,?\s+/u)
	return image.getAttribute("data-src") ?? (first === "" ? null : first)
}

/** A page of the web with each picture asked for where it stands, and nothing waiting to be seen. */
const settled = (page: Document) => {
	for (const image of page.querySelectorAll("img")) {
		const src = image.getAttribute("src")?.trim() ?? ""
		const later = src === "" || src.startsWith("data:") ? putOff(image) : null
		if (later !== null) {
			image.setAttribute("src", later)
		}
		image.removeAttribute("loading")
	}
}

/** Takes the end of a page off, in the order it is read, until it has no more elements than that. */
const cutTo = (page: Document, most: number): boolean => {
	const all = page.body.querySelectorAll("*:not(svg *)")
	for (let at = all.length - 1; at >= most; at -= 1) {
		all[at]?.remove()
	}
	return all.length > most
}

/** The page with only what a layout needs: no script, nothing to fetch, its own files put in. */
export const cleaned = (
	page: Document,
	sheets: ReadonlyMap<string, string>,
	pictures: ReadonlyMap<string, string>,
	/** where its own addresses are told from, for a page of the web */
	base: string | undefined,
): string => {
	const onTheWeb = (address: string | undefined) =>
		address === undefined ? undefined : (pictures.get(address) ?? address)
	const addressOf = (written: string): string | undefined =>
		base !== undefined && !/^(?:data|about):/iu.test(written)
			? onTheWeb(wholeAddress(written, base))
			: ELSEWHERE.test(written)
				? written
				: written.startsWith("//")
					? `https:${written}`
					: pictures.get(lastPart(written))
	const styled = (css: string) =>
		css.replaceAll(URL_CALL, (_whole, double?: string, single?: string, bare?: string) => {
			const written = double ?? single ?? bare ?? ""
			return written.startsWith("#") ? "none" : `url("${addressOf(written) ?? NOWHERE}")`
		})
	const used = new Set<string>()
	for (const link of page.querySelectorAll("link")) {
		const name = lastPart(link.getAttribute("href") ?? "")
		const sheet = sheets.get(name)
		if (link.relList.contains("stylesheet") && sheet !== undefined) {
			used.add(name)
			const style = page.createElement("style")
			style.textContent = sheet
			link.replaceWith(style)
		} else {
			link.remove()
		}
	}
	// a sheet given that the page doesn't name is still for it
	for (const [name, sheet] of sheets) {
		if (!used.has(name)) {
			const style = page.createElement("style")
			style.textContent = sheet
			page.head.append(style)
		}
	}
	page.querySelectorAll("script, base, meta, noscript, picture > source").forEach((each) => {
		each.remove()
	})
	for (const style of page.querySelectorAll("style")) {
		style.textContent = styled(style.textContent)
	}
	for (const each of page.querySelectorAll("[style]")) {
		each.setAttribute("style", styled(each.getAttribute("style") ?? ""))
	}
	for (const each of page.querySelectorAll("[src], [srcset], [data], [poster]")) {
		const address = each.matches("img")
			? addressOf((each.getAttribute("src") ?? "").trim())
			: undefined
		for (const name of ["src", "srcset", "data", "poster"]) {
			each.removeAttribute(name)
		}
		if (address !== undefined) {
			each.setAttribute("src", address)
		}
	}
	const policy = page.createElement("meta")
	policy.setAttribute("http-equiv", "Content-Security-Policy")
	policy.setAttribute("content", POLICY)
	page.head.prepend(policy)
	return `<!doctype html>${page.documentElement.outerHTML}`
}

/** What of a page of the web is brought in: its document as far as it goes, and if there was more. */
export const webDocument = (html: string) => {
	const page = new DOMParser().parseFromString(html, "text/html")
	const cut = cutTo(page, ELEMENTS_MOST)
	settled(page)
	return { page, cut }
}

/** Whether a page shows nothing as it was sent: what its own scripts would draw is not in it. */
export const isBare = (page: Document): boolean =>
	page.body.textContent.trim() === "" && page.querySelector("img, svg") === null
