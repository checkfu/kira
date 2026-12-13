import type { Block, Inline } from "../ui/uicontext/components/Blocks.ts"

// A person named in a doc's text. The doc keeps a mention as the member's email
// ("@ada@example.com"), as a message does: it still names them after a rename, and the board
// tells them by it. In the editor it is one mention, drawn as the person's name.

const EMAIL = /@([^\s@]+@[^\s@]+\.[^\s@,;:!?)\]]*[^\s@,;:!?)\].])/gu

const split = (inline: Inline): ReadonlyArray<Inline> => {
	if (
		inline.mention !== undefined ||
		inline.href !== undefined ||
		inline.marks?.includes("code") === true
	) {
		return [inline]
	}
	const out: Array<Inline> = []
	let from = 0
	for (const match of inline.text.matchAll(EMAIL)) {
		const email = (match[1] ?? "").toLowerCase()
		if (match.index > from) {
			out.push({ ...inline, text: inline.text.slice(from, match.index) })
		}
		out.push({ text: email, mention: { kind: "person", id: email, label: email } })
		from = match.index + match[0].length
	}
	if (from === 0) {
		return [inline]
	}
	if (from < inline.text.length) {
		out.push({ ...inline, text: inline.text.slice(from) })
	}
	return out
}

// Another doc named in a doc's text. The doc keeps it as a link, "[@Its title](/doc/doc_…)": any
// markdown reader follows it, and a doc reads it back as the doc it names by the address alone, so
// it still names that doc after a rename, drawn with the title it has now.

const DOC_ADDRESS = /^\/doc\/([A-Za-z0-9_-]+)$/u

/** A link a doc wrote for a doc it names, as that mention; undefined for any other inline. */
const docMention = (inline: Inline): Inline | undefined => {
	const id =
		inline.mention === undefined && inline.href !== undefined && inline.text.startsWith("@")
			? DOC_ADDRESS.exec(inline.href)?.[1]
			: undefined
	if (id === undefined || inline.href === undefined) {
		return undefined
	}
	const label = inline.text.slice(1)
	return { text: label, mention: { kind: "page", id, label, href: inline.href } }
}

/**
 * Blocks read from a doc's markdown: each "@email" in its words is a person, each "[@Title](/doc/…)"
 * a doc. Code stays as typed.
 */
export const readMentions = (blocks: ReadonlyArray<Block>): ReadonlyArray<Block> =>
	blocks.map((block) =>
		block.type === "code" || !block.content.some((inline) => inline.text.includes("@"))
			? block
			: {
					...block,
					content: block.content.flatMap((inline) => docMention(inline) ?? split(inline)),
				},
	)

/** Blocks as a doc's markdown says them: a person's mention is "@email" again, a doc's its link. */
export const writtenMentions = (blocks: ReadonlyArray<Block>): ReadonlyArray<Block> =>
	blocks.map((block) =>
		block.content.some(
			(inline) => inline.mention?.kind === "person" || inline.mention?.kind === "page",
		)
			? {
					...block,
					content: block.content.map((inline): Inline =>
						inline.mention?.kind === "person"
							? { text: `@${inline.mention.id}` }
							: inline.mention?.kind === "page" && inline.mention.href !== undefined
								? { text: `@${inline.mention.label}`, href: inline.mention.href }
								: inline,
					),
				}
			: block,
	)

/** The blocks to draw: each person's mention says their name as it is now; a stranger's stays the address. */
export const namedMentions = (
	blocks: ReadonlyArray<Block>,
	people: ReadonlyArray<{ readonly email: string; readonly name: string }>,
	/** each doc's title as it is now, by id: a doc named in the text is drawn by it */
	docs: ReadonlyMap<string, string> = new Map(),
): ReadonlyArray<Block> => {
	const names = new Map(people.map((person) => [person.email, person.name]))
	return blocks.map((block) =>
		block.content.some(
			(inline) => inline.mention?.kind === "person" || inline.mention?.kind === "page",
		)
			? {
					...block,
					content: block.content.map((inline): Inline => {
						const name =
							inline.mention?.kind === "person"
								? names.get(inline.mention.id)
								: inline.mention?.kind === "page"
									? docs.get(inline.mention.id)
									: undefined
						return inline.mention === undefined || name === undefined
							? inline
							: { ...inline, text: name, mention: { ...inline.mention, label: name } }
					}),
				}
			: block,
	)
}
