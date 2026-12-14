// A doc keeps a link to this app's own pages as a path ("[KIR-2](/issue/KIR-2)"), so it means the
// same under any address. The door answers a doc whole: each such path as the address a reader of
// markdown can follow. What comes back through the door is kept as paths again, so a doc read and
// written back unchanged is unchanged.

/** A markdown link's target that is a path in this app: "/…", never "//…". */
const PATH_TARGET = /\]\((\/(?!\/)[^)\s]*)\)/gu

/** The markdown with each link to a page of this app as a whole address. */
export const linksWhole = (markdown: string, link: (path: string) => string): string =>
	markdown.replaceAll(PATH_TARGET, (_, path: string) => `](${link(path)})`)

/** The markdown with each whole address of this app as its path again. */
export const linksOwn = (markdown: string, link: (path: string) => string): string => {
	const origin = link("/").slice(0, -1)
	if (origin === "") {
		return markdown
	}
	const escaped = origin.replaceAll(/[.*+?^${}()|[\]\\]/gu, String.raw`\$&`)
	return markdown.replaceAll(
		new RegExp(`\\]\\(${escaped}(/(?!/)[^)\\s]*)\\)`, "gu"),
		(_, path: string) => `](${path})`,
	)
}

/** A block's text as it was read, when one is given, with this app's addresses as paths again. */
export const wasOwn = (
	was: string | undefined,
	link: (path: string) => string,
): string | undefined => (was === undefined ? undefined : linksOwn(was, link))
