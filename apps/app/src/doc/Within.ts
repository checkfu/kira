/** The ids of a doc and of every doc inside it, however deep: none of them can hold it. */
export const withinOf = (
	docs: ReadonlyArray<{ readonly id: string; readonly home: string | null }>,
	id: string,
): ReadonlySet<string> => {
	const inside = new Map<string, Array<string>>()
	for (const doc of docs) {
		if (doc.home !== null && doc.home.startsWith("doc:")) {
			const above = doc.home.slice(4)
			inside.set(above, [...(inside.get(above) ?? []), doc.id])
		}
	}
	const within = new Set<string>()
	const visit = (at: string): void => {
		if (within.has(at)) {
			return
		}
		within.add(at)
		for (const below of inside.get(at) ?? []) {
			visit(below)
		}
	}
	visit(id)
	return within
}
