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

/** Blocks read from a doc's markdown: each "@email" in its words is a mention. Code stays as typed. */
export const readMentions = (blocks: ReadonlyArray<Block>): ReadonlyArray<Block> =>
	blocks.map((block) =>
		block.type === "code" || !block.content.some((inline) => inline.text.includes("@"))
			? block
			: { ...block, content: block.content.flatMap(split) },
	)

/** Blocks as a doc's markdown says them: a person's mention is "@email" again. */
export const writtenMentions = (blocks: ReadonlyArray<Block>): ReadonlyArray<Block> =>
	blocks.map((block) =>
		block.content.some((inline) => inline.mention?.kind === "person")
			? {
					...block,
					content: block.content.map((inline): Inline =>
						inline.mention?.kind === "person" ? { text: `@${inline.mention.id}` } : inline,
					),
				}
			: block,
	)

/** The blocks to draw: each person's mention says their name as it is now; a stranger's stays the address. */
export const namedMentions = (
	blocks: ReadonlyArray<Block>,
	people: ReadonlyArray<{ readonly email: string; readonly name: string }>,
): ReadonlyArray<Block> => {
	const names = new Map(people.map((person) => [person.email, person.name]))
	return blocks.map((block) =>
		block.content.some((inline) => inline.mention?.kind === "person")
			? {
					...block,
					content: block.content.map((inline): Inline => {
						const name =
							inline.mention?.kind === "person" ? names.get(inline.mention.id) : undefined
						return inline.mention === undefined || name === undefined
							? inline
							: { ...inline, text: name, mention: { ...inline.mention, label: name } }
					}),
				}
			: block,
	)
}
