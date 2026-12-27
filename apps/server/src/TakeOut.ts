import type { Board } from "@kira/board/Board"
import { csvPage, issuesSheet, tableSheet } from "@kira/board/Csv"
import { escapeMarkdown } from "@kira/board/LinkAddress"
import type { Edge } from "@kira/board/Messages"
import type { Actor } from "@kira/board/Values"
import * as DateTime from "effect/DateTime"
import * as Result from "effect/Result"
import { namer, rowFolders } from "./ExportNames.ts"

// What a member takes out of kira as files other tools read: docs as Markdown, nested as they are,
// those of a table's row in a folder of the row's name in one of the table's;
// tables and issues as sheets; channels as Markdown; and the files they name. Only what that member may read, each through the read that already decides
// it. The words are read as they are sent, so this is no copy of one moment: what people change
// meanwhile may be in it or not.

/** What is asked for: the docs with their files, or everything here. */
export type Asked = "docs" | "everything"

const ALL_COLUMNS = { order: [], hidden: [], filters: [], sort: [] }
/** How many issues or rows are read at once. */
const PAGE = 200

/** One file to put in: its words a piece at a time, or an uploaded file by where its bytes are kept. */
type TakenOut = {
	readonly path: string
	readonly at: number
} & ({ readonly words: () => Iterable<string> } | { readonly blob: string })

/** The way from one file in here to another, as a Markdown link writes it. */
const wayTo = (from: string, to: string) =>
	`${"../".repeat(from.split("/").length - 1)}${to
		.split("/")
		.map((part) => encodeURIComponent(part).replaceAll("(", "%28").replaceAll(")", "%29"))
		.join("/")}`

export function* takeOut(board: Board, actor: Actor, asked: Asked): Generator<TakenOut> {
	const pathFor = namer()
	const all = asked === "everything"

	const people = new Map(board.people.everyone(0).map((each) => [each.email, each.name]))
	const called = (who: string) => people.get(who) ?? board.contacts.get(who)?.name ?? who
	const prefix = board.settings.prefix()
	/** A table's rows, a page at a time. */
	function* rowPages(table: string) {
		let after: string | undefined
		do {
			const page = board.tables.rows(table, {
				take: PAGE,
				...(after === undefined ? {} : { after }),
			})
			yield page.rows
			after = page.next ?? undefined
		} while (after !== undefined)
	}

	/** Where each doc and table goes, by its address here: what a link to it becomes. */
	const places = new Map<string, string>()
	const docs = board.docs.list({})
	const under = new Map<string, Array<(typeof docs)[number]>>()
	for (const doc of docs) {
		const above = doc.home?.startsWith("doc:") === true ? doc.home.slice("doc:".length) : ""
		under.set(above, [...(under.get(above) ?? []), doc])
	}
	const pages: Array<{ readonly id: string; readonly path: string; readonly at: number }> = []
	const place = (above: string, folder: string) => {
		for (const doc of under.get(above) ?? []) {
			const name = pathFor(folder, doc.title, ".md", true)
			places.set(`/doc/${doc.id}`, `${name}.md`)
			pages.push({ id: doc.id, path: `${name}.md`, at: doc.updatedAt })
			place(doc.id, `${name}/`)
		}
	}
	const onRows = Map.groupBy(board.docs.onRows(), ({ table }) => table)
	if (!all && onRows.size > 0) {
		// a doc of this name would hold, once read back, the docs of every row
		pathFor("", "Tables", ".md")
	}
	place("", all ? "Docs/" : "")
	const tables = board.tables.list(undefined, false, true).flatMap((table) => {
		const rowDocs = onRows.get(table.id) ?? []
		return all || rowDocs.length > 0
			? [{ table, rowDocs, stem: pathFor("Tables/", table.title, ".csv", true) }]
			: []
	})
	for (const { table, rowDocs, stem } of tables) {
		if (all) {
			places.set(`/table/${table.id}`, `${stem}.csv`)
		}
		if (rowDocs.length === 0) {
			continue
		}
		for (const { doc, home } of rowDocs) {
			const above = home.startsWith("doc:") ? home.slice("doc:".length) : home
			under.set(above, [...(under.get(above) ?? []), doc])
		}
		const folderOf = rowFolders()
		for (const page of rowPages(table.id)) {
			const [, ...said] = tableSheet(table, ALL_COLUMNS, page, { person: called, prefix })
			for (const [at, row] of page.entries()) {
				place(`row:${row.id}`, `${stem}/${folderOf(String(said[at]?.[0] ?? ""))}/`)
			}
		}
	}

	/** The files named so far, each put in once, after what names it. */
	const files = new Map<string, TakenOut>()
	const fileAt = (id: string): string | undefined => {
		const address = `/api/files/${id}`
		if (!places.has(address)) {
			// refused as it is on the page: one in a direct conversation of others' is not here
			const read = Result.try(() => board.files.bytesOf(id, actor))
			if (Result.isFailure(read)) {
				return undefined
			}
			const { file, blob } = read.success
			const dot = file.name.lastIndexOf(".")
			const ending =
				dot > 0
					? file.name
							.slice(dot)
							.replaceAll(/[^.\w-]/gu, "")
							.slice(0, 20)
					: ""
			const name = dot > 0 ? file.name.slice(0, dot) : file.name
			const path = `${pathFor("Files/", name, ending)}${ending}`
			places.set(address, path)
			files.set(id, { path, at: file.uploadedAt, blob })
		}
		return places.get(address)
	}
	/** Words whose links to what is in here lead to it. Any other link stays as it was written. */
	const linked = (words: string, from: string) =>
		words.replaceAll(
			/\]\((\/(?:doc|table|api\/files)\/([\w:.-]+))(#[^\s)]*)?\)/gu,
			(link, address: string, id: string, fragment = "") => {
				const to = address.startsWith("/api/files/") ? fileAt(id) : places.get(address)
				return to === undefined ? link : `](${wayTo(from, to)}${fragment})`
			},
		)

	for (const { id, path, at } of pages) {
		yield {
			path,
			at,
			*words() {
				const doc = board.docs.get(id)
				// one deleted since the start still has its place, with no words
				yield doc === undefined ? "" : `# ${doc.title}\n\n${linked(doc.text, path)}\n`
			},
		}
	}
	if (all) {
		yield {
			path: "Issues.csv",
			at: actor.at,
			*words() {
				const names = {
					prefix,
					people,
					bots: new Map(board.bots.names().map((each) => [each.id, each.name])),
					milestones: new Map(board.milestones.of(null).map((each) => [each.id, each.name])),
					cycles: new Map(board.cycles.list().map((each) => [each.id, each.name])),
					labels: new Map(board.labels.list(true).map((each) => [each.id, each.name])),
				}
				let after: string | undefined
				do {
					const page = board.issues.list(
						{},
						{ take: PAGE, ...(after === undefined ? {} : { after }) },
					)
					yield csvPage(issuesSheet(page.entries, [], names), after === undefined)
					after = page.cursor ?? undefined
				} while (after !== undefined)
			},
		}
		for (const { table, stem } of tables) {
			yield {
				path: `${stem}.csv`,
				at: table.updatedAt,
				*words() {
					let first = true
					for (const page of rowPages(table.id)) {
						yield csvPage(tableSheet(table, ALL_COLUMNS, page, { person: called, prefix }), first)
						first = false
					}
				},
			}
		}
		// the caller's own list: a direct conversation is in it only for its members
		for (const channel of board.channels.list(actor.by)) {
			const title = channel.direct ? channel.members.map(called).join(", ") : channel.title
			const folder = channel.direct ? "Direct conversations/" : "Channels/"
			const path = `${pathFor(folder, title, ".md")}.md`
			yield {
				path,
				at: channel.updatedAt,
				*words() {
					yield `# ${title}\n`
					const attached = Map.groupBy(
						board.files.inThread("channel", channel.id),
						(file) => file.home,
					)
					// pages go from the newest back, and a file is read from the oldest on
					const edges: Array<Edge | null> = []
					let edge: Edge | null = null
					do {
						edges.push(edge)
						edge = board.messages.threadPage("channel", channel.id, edge, null).next
					} while (edge !== null)
					for (const from of edges.toReversed()) {
						const { messages } = board.messages.threadPage("channel", channel.id, from, null)
						for (const first of messages.filter(({ parent }) => parent === null)) {
							for (const message of [
								first,
								...messages.filter((each) => each.parent === first.id),
							]) {
								if (message.archived || message.placeholder) {
									continue
								}
								const said = [
									message.body,
									...(attached.get(message.id) ?? []).map(
										(file) => `[${escapeMarkdown(file.name)}](/api/files/${file.id})`,
									),
								].join("\n\n")
								const via = message.by === message.author ? undefined : board.botName(message.by)
								const time = DateTime.formatIso(DateTime.makeUnsafe(message.createdAt))
									.slice(0, 16)
									.replace("T", " ")
								yield `\n${message.parent === null ? "##" : "###"} ${called(message.author)}${via === undefined ? "" : ` via ${via}`}, ${time} UTC\n\n${linked(said, path)}\n`
							}
						}
					}
				},
			}
		}
	}
	// what the words above named, now that each has been read
	yield* files.values()
}
