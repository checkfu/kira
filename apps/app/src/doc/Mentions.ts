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

/** A link a doc wrote for a doc or a project it names, as that mention; undefined for any other inline. */
const linkedMention = (
	inline: Inline,
	kind: "page" | "project",
	address: RegExp,
): Inline | undefined => {
	const id =
		inline.mention === undefined && inline.href !== undefined && inline.text.startsWith("@")
			? address.exec(inline.href)?.[1]
			: undefined
	if (id === undefined || inline.href === undefined) {
		return undefined
	}
	const label = inline.text.slice(1)
	return { text: label, mention: { kind, id, label, href: inline.href } }
}

// A project named in a doc's text is kept the same way, "[@Its name](/project/…)".

const PROJECT_ADDRESS = /^\/project\/([A-Za-z0-9_-]+)$/u

// An issue named in a doc's text. The doc keeps it as a link by its key, "[KIR-2](/issue/KIR-2)":
// a path, so the doc means the same under any address, and the door answers it whole for a reader
// of markdown. A line that is that link and nothing else stays the link: it is drawn as the
// issue's card.

const ISSUE_ADDRESS = /^\/issue\/([A-Za-z][A-Za-z0-9]*-[1-9][0-9]{0,8})$/u

/**
 * Each issue's title by every key it may be written with: the prefix now, and each the workspace
 * had before, which still names it (KIR-1380). What `namedMentions` draws an issue's mention by.
 */
export const issueTitlesByKey = (
	issues: ReadonlyArray<{ readonly number: number; readonly title: string }>,
	prefixes: ReadonlyArray<string>,
): ReadonlyMap<string, string> =>
	new Map(
		issues.flatMap((issue) =>
			prefixes.map((prefix) => [`${prefix}-${issue.number}`, issue.title] as const),
		),
	)

/** An issue's link in this app, by its key. */
export const issuePath = (key: string) => `/issue/${key}`

/** A link a doc wrote for an issue it names, as that mention; undefined for any other inline. */
const issueMention = (inline: Inline): Inline | undefined => {
	const key =
		inline.mention === undefined && inline.href !== undefined
			? ISSUE_ADDRESS.exec(inline.href)?.[1]
			: undefined
	return key === undefined || inline.text !== key || inline.href === undefined
		? undefined
		: { text: key, mention: { kind: "issue", id: key, label: key, href: inline.href } }
}

/** A line that is one link and nothing more: a card's, left as it is. */
const soleLinkLine = (block: Block) =>
	block.content.length === 1 && block.content[0]?.href !== undefined

/**
 * Blocks read from a doc's markdown: each "@email" in its words is a person, each "[@Title](/doc/…)"
 * a doc, each "[@Name](/project/…)" a project, each "[KIR-2](/issue/KIR-2)" among other words an issue. Code stays as typed.
 */
export const readMentions = (blocks: ReadonlyArray<Block>): ReadonlyArray<Block> =>
	blocks.map((block) =>
		block.type === "code" ||
		!block.content.some((inline) => inline.text.includes("@") || inline.href !== undefined)
			? block
			: {
					...block,
					content: block.content.flatMap(
						(inline) =>
							linkedMention(inline, "page", DOC_ADDRESS) ??
							linkedMention(inline, "project", PROJECT_ADDRESS) ??
							dateMention(inline) ??
							(soleLinkLine(block) ? undefined : issueMention(inline)) ??
							split(inline),
					),
				},
	)

// A date named in a doc's text is kept as a link to its day or instant, "[@Dec 16](/date/2026-12-16)":
// any markdown reader sees it, and the editor draws it as a date with no address of its own.

const DATE_ADDRESS = /^\/date\/(\d{4}-\d{2}-\d{2}(?:T\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?Z)?)$/u

/** A link a doc wrote for a date, as that mention; undefined for any other inline. */
const dateMention = (inline: Inline): Inline | undefined => {
	const id =
		inline.mention === undefined && inline.href !== undefined && inline.text.startsWith("@")
			? DATE_ADDRESS.exec(inline.href)?.[1]
			: undefined
	return id === undefined
		? undefined
		: { text: inline.text.slice(1), mention: { kind: "date", id, label: inline.text.slice(1) } }
}

/** A doc or a project named: kept as "@" and its name, linking to it. */
const isLinked = ({ mention }: Inline): boolean =>
	mention?.kind === "page" || mention?.kind === "project"

/**
 * Blocks as a doc's markdown says them: a person's mention is "@email" again, a doc's, a
 * project's and an issue's their links.
 */
export const writtenMentions = (blocks: ReadonlyArray<Block>): ReadonlyArray<Block> =>
	blocks.map((block) =>
		block.content.some(
			(inline) =>
				inline.mention?.kind === "person" ||
				isLinked(inline) ||
				inline.mention?.kind === "issue" ||
				inline.mention?.kind === "date",
		)
			? {
					...block,
					content: block.content.map((inline): Inline =>
						inline.mention?.kind === "person"
							? { text: `@${inline.mention.id}` }
							: isLinked(inline) && inline.mention?.href !== undefined
								? { text: `@${inline.mention.label}`, href: inline.mention.href }
								: inline.mention?.kind === "issue"
									? { text: inline.mention.id, href: issuePath(inline.mention.id) }
									: inline.mention?.kind === "date"
										? { text: `@${inline.mention.label}`, href: `/date/${inline.mention.id}` }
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
	/** each named issue's title as it is now, by key: an issue is drawn as its key and title */
	issues: ReadonlyMap<string, string> = new Map(),
	/** the icon of each doc that has one, by id: drawn before its name, and never in the text */
	icons: ReadonlyMap<string, string> = new Map(),
	/** each project's name as it is now, by id */
	projects: ReadonlyMap<string, string> = new Map(),
): ReadonlyArray<Block> => {
	const names = new Map(people.map((person) => [person.email, person.name]))
	return blocks.map((block) =>
		block.content.some((inline) => inline.mention !== undefined)
			? {
					...block,
					content: block.content.map((inline): Inline => {
						const title =
							inline.mention?.kind === "issue" ? issues.get(inline.mention.id) : undefined
						const name =
							inline.mention?.kind === "person"
								? names.get(inline.mention.id)
								: inline.mention?.kind === "page"
									? docs.get(inline.mention.id)
									: inline.mention?.kind === "project"
										? projects.get(inline.mention.id)
										: title === undefined
											? undefined
											: `${inline.mention?.id ?? ""} ${title}`
						if (inline.mention === undefined || name === undefined) {
							return inline
						}
						// the icon as it is now: one taken off since is not drawn from the block
						const { icon: _, ...mention } = inline.mention
						const icon = mention.kind === "page" ? icons.get(mention.id) : undefined
						return {
							...inline,
							text: name,
							mention: { ...mention, label: name, ...(icon === undefined ? {} : { icon }) },
						}
					}),
				}
			: block,
	)
}
