// A doc downloads as one markdown file: its own text, then every doc inside it, each under a
// heading that says its title and how deep it sits.

/** A doc in the tree, as the list of docs names it. */
interface Listed {
	readonly id: string
	readonly title: string
	readonly home: string | null
}

/** The docs inside a doc, each before the docs inside it, with how deep it sits under the first. */
export const insideOf = (
	docs: ReadonlyArray<Listed>,
	id: string,
	depth = 1,
): ReadonlyArray<{ readonly id: string; readonly title: string; readonly depth: number }> =>
	docs.flatMap((doc) =>
		doc.home === `doc:${id}`
			? [{ id: doc.id, title: doc.title, depth }, ...insideOf(docs, doc.id, depth + 1)]
			: [],
	)

/** One file: the doc's text, then each doc inside it under its title, a rule between them. */
export const bundled = (
	text: string,
	inside: ReadonlyArray<{ readonly title: string; readonly depth: number; readonly text: string }>,
): string =>
	[
		text.trim(),
		...inside.map((doc) =>
			`${"#".repeat(Math.min(doc.depth, 6))} ${doc.title}\n\n${doc.text.trim()}`.trim(),
		),
	].join("\n\n---\n\n") + "\n"
