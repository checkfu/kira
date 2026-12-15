// The docs a doc sits inside, read from the doc list a page already holds: its breadcrumb names
// each, the top first, as the sidebar nests them.

interface Placed {
	readonly id: string
	readonly title: string
	readonly home: string | null
	readonly icon: string | null
}

const parentOf = (home: string | null): string | undefined =>
	home !== null && home.startsWith("doc:") ? home.slice(4) : undefined

/**
 * The docs above `id`, the top first. It stops at a doc the list doesn't hold (archived, or not
 * read yet) and at an issue: those are named by the doc's details instead.
 */
export const docsAbove = (
	docs: ReadonlyArray<Placed>,
	id: string,
): ReadonlyArray<Omit<Placed, "home">> => {
	const byId = new Map(docs.map((doc) => [doc.id, doc]))
	const above: Array<Omit<Placed, "home">> = []
	const seen = new Set([id])
	let next = parentOf(byId.get(id)?.home ?? null)
	while (next !== undefined && !seen.has(next)) {
		const doc = byId.get(next)
		if (doc === undefined) {
			break
		}
		seen.add(next)
		above.unshift({
			id: doc.id,
			title: doc.title === "" ? "Untitled" : doc.title,
			icon: doc.icon,
		})
		next = parentOf(doc.home)
	}
	return above
}
