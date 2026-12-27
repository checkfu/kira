import { DocsOn } from "./DocsOn.ts"
import { keptDrawn } from "./Drawn.ts"
import { archiveSaid } from "./ActivityFeed.ts"
import { LoadingShape, PageLoading } from "./PageLoading.ts"
import { Command, Head, UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import * as stylex from "@stylexjs/stylex"
import { Effect, Option, Schema } from "effect"
import { Cells, cellSaid } from "@kira/board/DataTables"
import type { CellValue, DataTable, TableField } from "@kira/board/DataTables"
import { titleFieldOf } from "@kira/board/TableViews"
import type { Change, ChangeOffered } from "@kira/board/Values"
import { lookingOf, lookingSource } from "./Looking.ts"
import { ArchivedBanner, lockedWords } from "./ArchivedBanner.ts"
import { archivedShown, archivingTo, ArchivingField, AS_READ, READ_BACK } from "./Archiving.ts"
import {
	ArchiveRow,
	failureText,
	GetMe,
	People,
	peopleOf,
	prefixShown,
	readFailed,
	RereadRow,
	refusedAs,
	RowOf,
	undoChange,
	undoToast,
} from "./Kira.ts"
import { isMember } from "./Members.ts"
import { NoSuchPage } from "./NoSuchPage.ts"
import { linkSaid } from "@kira/board/RowsAsked"
import { linksHeld, linkWord } from "./TableLinks.ts"
import type { LinkWords } from "./TableLinks.ts"
import { cellOf, itemOf, overtaken, propertyOf, settled, writeOf } from "./table/Cells.ts"
import type { LostCell } from "./table/Cells.ts"
import { CellWritten, lostCellToast, sendCell } from "./table/CellWrite.ts"
import { NotLoaded } from "./NotLoaded.ts"
import { record, recordActions } from "./RecordPage.ts"
import { recordMore } from "./RecordMore.ts"
import { docsHref, tableHref } from "./routes.ts"
import type { StreamLine } from "./StreamLines.ts"
import { ThreadPanel } from "./ThreadPanel.ts"
import { Page, PageColumn } from "./ui/uicontext/components/AppFrame.ts"
import { Detail } from "./ui/uicontext/components/Detail.ts"
import { Outcome } from "./ui/uicontext/components/domain/Outcome.ts"
import { only } from "./ui/uicontext/components/Emit.ts"
import { localeOf, localeSource } from "./ui/uicontext/components/Locale.ts"
import { showToast, ToastProvider } from "./ui/uicontext/components/Toast.ts"
import { failedToast } from "./Toasts.ts"
import { stillOpen } from "./StillOpen.ts"

// A row's own page, /row/:id: its title and its cells under its table's live fields, each written
// here with the grid's own pickers and editors, then what changed and what was said about it, with a
// composer, where a change can be put back. An archived row's thread is still read here, and takes no
// new words.

const styles = stylex.create({
	body: { display: "flex", flexDirection: "column", gap: 20, paddingBlock: 32 },
})

const readCells = Schema.decodeOption(Schema.fromJsonString(Cells))

const RowPageMessage = UiSchema.TaggedEnum({
	/** a cell, or the title, given a new value in the row's pickers and editors, the grid's own */
	Edited: {
		request: Schema.String,
		key: Schema.String,
		value: Schema.Unknown,
		/** what the cell showed as its editor opened; see `wasOf` */
		before: Schema.optional(Schema.Unknown),
	},
	/** what became of a cell's write */
	Written: { request: Schema.String, yours: Schema.Unknown, written: CellWritten },
	PressedLine: { line: Schema.String, action: Schema.String },
	UndoSettled: { reason: Schema.NullOr(Schema.String) },
	/** a pick in the header's More menu */
	/** Archive row, in More */
	ClickedArchive: { table: Schema.String },
	/** Restore, in the archived row's banner or in More */
	ClickedRestore: { table: Schema.String },
	/** the board answered the archive or restore: refused, with why, and a toast says so */
	Archived: { reason: Schema.NullOr(Schema.String) },
})

/** The header's More menu: what it offers, and the value each pick sends. */
/** A cell as words: a member by name, a link by what it names, nothing as nothing. */
const words = (
	value: CellValue | undefined,
	field: TableField | undefined,
	names: ReadonlyMap<string, string>,
	links: LinkWords = linkWord,
) =>
	value === undefined || value === null || value === ""
		? null
		: typeof value === "object"
			? links(value)
			: field?.kind === "person" && typeof value === "string"
				? (names.get(value) ?? value)
				: cellSaid(value, field?.kind)

/**
 * A row's name: its first live text field's words, or null while that holds nothing (or the
 * table has no text field).
 */
export const rowName = (
	row: { readonly cells: Readonly<Record<string, CellValue>> },
	table: DataTable,
	names: ReadonlyMap<string, string>,
): string | null => {
	const field = table.fields.find((each) => !each.retired && each.kind === "text")
	return field === undefined ? null : words(row.cells[field.id], field, names)
}

/** The tab's title: the row's name, then its table's, so two rows of two tables tell apart. */
const rowTabTitle = (
	row: { readonly cells: Readonly<Record<string, CellValue>> },
	table: DataTable,
	names: ReadonlyMap<string, string>,
): string => `${rowName(row, table, names) || "Untitled"} · ${table.title}`

/** Cells as a line of history holds them: the written cells only, and none from a line it can't read. */
const cellsIn = (value: unknown): Readonly<Record<string, CellValue>> =>
	typeof value === "string" ? Option.getOrElse(readCells(value), () => ({})) : {}

/**
 * What a line of a row's history says, in words: each written cell under its field's name as it
 * is now, "(retired)" after a retired one.
 */
const rowSaid = (
	line: Change,
	table: DataTable,
	names: ReadonlyMap<string, string>,
	links: LinkWords = linkWord,
): string => {
	switch (line.field) {
		case "created":
			return "added the row"
		case "purged":
			return "erased the row"
		case "archived":
			return archiveSaid(line.now, "row")
		case "assignee":
			return typeof line.now === "string"
				? `assigned it to ${names.get(line.now) ?? line.now}`
				: "removed its assignee"
		case "cells": {
			const was = cellsIn(line.was)
			const now = cellsIn(line.now)
			return [...new Set([...Object.keys(was), ...Object.keys(now)])]
				.map((id) => {
					const field = table.fields.find((each) => each.id === id)
					const name =
						field === undefined
							? "a field since taken back"
							: `${field.name}${field.retired ? " (retired)" : ""}`
					const from = words(was[id], field, names, links)
					const to = words(now[id], field, names, links)
					return to === null
						? `cleared ${name}${from === null ? "" : ` (was ${from})`}`
						: from === null
							? `set ${name} to ${to}`
							: `changed ${name} from ${from} to ${to}`
				})
				.join("; ")
		}
		default:
			return `changed the ${line.field}`
	}
}

const linesOf = (
	history: ReadonlyArray<ChangeOffered>,
	table: DataTable,
	looking: boolean,
	names: ReadonlyMap<string, string>,
	links: LinkWords = linkWord,
) =>
	history.map((line): StreamLine => {
		const said = rowSaid(line, table, names, links)
		const shown = line.undoes === null ? said : `${said}, undoing an earlier change`
		return {
			id: String(line.seq),
			at: line.at,
			by: line.by,
			said: [shown],
			...(line.outside === undefined ? {} : { outside: line.outside }),
			actions:
				table.archived || looking || !line.undo
					? []
					: [{ key: "undo", label: "Undo", name: `Undo: ${shown}`, title: "Undo this change" }],
		}
	})

/** A row's own page. */
export const RowPage = Html.component({
	name: "RowPage",
	reads: { looking: lookingSource, locale: localeSource },
	props: Schema.Struct({ id: Schema.String }),
	model: Schema.Struct({
		/** the page's own archive or restore, while it is on its way */
		archiving: ArchivingField,
		/** what became of each cell's write, as the pickers show it */
		outcomes: Schema.Array(Outcome).pipe(Schema.withDecodingDefaultKey(Effect.succeed([]))),
	}),
	message: RowPageMessage,
	// Back, forward and a reload start no call again: as read
	restore: (model) => ({ ...model, archiving: AS_READ, outcomes: [] }),
	queries: {
		row: { query: RowOf, args: ({ props }) => ({ id: props.id }) },
		people: { query: People, args: () => ({}) },
		me: { query: GetMe, args: () => ({}) },
	},
}).make({
	init: () => ({ archiving: AS_READ, outcomes: [] }),
	update: ($, message) => {
		// shown at once, sent once: see Archiving.ts
		const archive = (table: string, archived: boolean) => {
			const to = archivingTo($.model.archiving, $.props.id, archived)
			return to === null
				? $.model
				: $.evolve({ archiving: to }).run(
						ArchiveRow.make({ table, id: $.props.id, archived }).pipe(
							Command.match({
								onSuccess: () => RowPageMessage.Archived({ reason: null }),
								onFailure: (failure) => RowPageMessage.Archived({ reason: failureText(failure) }),
							}),
							Command.afterRefetch(READ_BACK),
						),
					)
		}
		// no cell is left to hold it: its field lets the change go, and a toast says the words
		const lostCell = (request: string, lost: LostCell) =>
			$.evolve({ outcomes: settled($.model.outcomes, { _tag: "Accepted", request }) })
				.run(RereadRow.make({ id: $.props.id }))
				.send(ToastProvider, lostCellToast(request, lost))
		return RowPageMessage.match(message, {
			Edited: ({ request, key, value, before }) => {
				const read = Option.getOrUndefined(stillOpen($.queries.row))
				// no row read, no cell drawn to edit
				if (read === undefined) {
					return $.model
				}
				const write = writeOf({
					table: read.table,
					row: read.row,
					key,
					value,
					before,
					prefix: prefixShown($.queries.me),
				})
				if (write._tag === "Refused") {
					return $.evolve({
						outcomes: settled($.model.outcomes, { _tag: "Refused", request, reason: write.reason }),
					})
				}
				if (write._tag === "Gone") {
					return lostCell(request, write.lost)
				}
				const { was, now, yours, what } = write
				return $.evolve({
					outcomes: settled($.model.outcomes, { _tag: "Pending", request }),
				}).run(
					sendCell({ table: read.table.id, id: $.props.id, was, now, yours, what }, (written) =>
						RowPageMessage.Written({ request, yours, written }),
					),
				)
			},
			Written: ({ request, yours, written }) => {
				switch (written._tag) {
					case "Kept":
						return $.evolve({
							outcomes: settled($.model.outcomes, { _tag: "Accepted", request }),
						})
					case "NotKept":
						return $.evolve({
							outcomes: settled($.model.outcomes, {
								_tag: "Refused",
								request,
								reason: written.reason,
							}),
						})
					case "Gone":
						return lostCell(request, written.lost)
					// someone else's write landed first: the row is read again, and theirs is shown
					case "Overtaken":
						return $.evolve({
							outcomes: settled($.model.outcomes, {
								_tag: "Refused",
								request,
								reason: overtaken(cellOf(yours)),
							}),
						}).run(RereadRow.make({ id: $.props.id }))
				}
			},
			PressedLine: ({ line, action }) =>
				action === "undo"
					? $.run(
							undoChange(Number(line)).pipe(
								Command.map(({ reason }) => RowPageMessage.UndoSettled({ reason })),
							),
						)
					: $.model,
			UndoSettled: ({ reason }) => $.send(ToastProvider, showToast(undoToast(reason))),
			ClickedArchive: ({ table }) => archive(table, true),
			ClickedRestore: ({ table }) => archive(table, false),
			Archived: ({ reason }) => {
				const read = $.evolve({ archiving: AS_READ })
				return reason === null
					? read
					: read.send(ToastProvider, failedToast(`row:archive:${$.props.id}`, reason))
			},
		})
	},
	head: ({ queries }) => {
		const read = Option.getOrUndefined(stillOpen(queries.row))
		const names = new Map(peopleOf(queries.people).map((person) => [person.email, person.name]))
		return [Head.title(read === undefined ? "Row" : rowTabTitle(read.row, read.table, names))]
	},
	view: keptDrawn((h, model) => {
		const read = Option.getOrUndefined(stillOpen(h.queries.row))
		if (read === undefined && refusedAs(h.queries.row, "NotFound")) {
			return NoSuchPage(h, { key: "no-such-row", props: { what: "row" } })
		}
		if (read === undefined) {
			return Page(
				h,
				{ trail: [{ label: "Docs", href: docsHref() }, { label: "Row" }] },
				PageColumn(
					h,
					{ width: "reading" },
					readFailed(h.queries.row)
						? NotLoaded(h, { key: "not-loaded", props: { what: "this row", page: true } })
						: PageLoading(h, "this row", LoadingShape.Issue()),
				),
			)
		}
		const { table, history } = read
		const row = {
			...read.row,
			archived: archivedShown(model.archiving, read.row.id, read.row.archived),
		}
		const names = new Map(peopleOf(h.queries.people).map((person) => [person.email, person.name]))
		const prefix = prefixShown(h.queries.me)
		const links: LinkWords = (link) => linkSaid(link, row.links, prefix)
		const live = table.fields.filter((field) => !field.retired)
		const titleField = titleFieldOf(table.fields)
		const columns = live.filter((field) => field !== titleField)
		const title = rowName(row, table, names) || "Untitled row"
		const members = peopleOf(h.queries.people).filter(isMember)
		const looking = lookingOf(h)
		const locked = lockedWords(h, table.archived ? "table" : "row", table.archived || row.archived)
		return Page(
			h,
			{
				// the record layout's narrow rule answers to the page's own width
				contained: true,
				trail: [
					{ label: "Docs", href: docsHref() },
					{ label: table.title, href: tableHref(table.id) },
					{ label: title },
				],
				heading: false,
				beside: recordActions(h, "Row", [
					recordMore(h, {
						key: `more:${row.id}`,
						// a comment written on it follows it, so More is where to stop
						follow: { type: "row", id: row.id },
						groups: [
							locked !== undefined ? [] : [{ runsOn: { on: "row", record: row.id } }],
							table.archived || looking
								? []
								: [
										row.archived
											? {
													value: "restore",
													label: "Restore row",
													does: RowPageMessage.ClickedRestore({ table: table.id }),
												}
											: {
													value: "archive",
													label: "Archive row",
													does: RowPageMessage.ClickedArchive({ table: table.id }),
												},
									],
						],
					}),
				]),
			},
			PageColumn(
				h,
				{ width: "reading", style: [styles.body, record.alone] },
				// archived: said first, above the title, as on every record's page
				table.archived
					? ArchivedBanner(h, {
							what: "table",
							...(table.archivedWith === null
								? {}
								: { cameWith: `the archived doc ${table.archivedWith}` }),
						})
					: row.archived &&
							ArchivedBanner(h, {
								what: "row",
								restore: {
									pressed: RowPageMessage.ClickedRestore({ table: table.id }),
									busy: model.archiving._tag === "OnItsWay",
								},
							}),
				// the cells take the grid's own pickers and editors, and the title is written in place
				Detail(h, {
					key: `cells:${row.id}`,
					props: {
						record: {
							...itemOf(row, columns, titleField),
							...(locked === undefined ? {} : { locked }),
						},
						fields: columns.map((field) =>
							propertyOf(field, [row], members, (each) => linksHeld(each, [row], prefix)),
						),
						titleEditable: titleField !== undefined,
						titlePlaceholder: "Untitled row",
						panelLabel: "Cells",
						outcomes: model.outcomes,
						locale: localeOf(h, undefined),
					},
					onEmit: only({
						RequestedEdit: ({ request, key, value, before }) =>
							RowPageMessage.Edited({ request, key, value, before }),
					}),
				}),
				DocsOn(h, {
					key: `docs:${row.id}`,
					props: { homeType: "row", home: row.id, readOnly: locked !== undefined, quiet: true },
				}),
				ThreadPanel(h, {
					key: `thread:${row.id}`,
					props: {
						homeType: "row",
						home: row.id,
						archived: table.archived || row.archived,
						heading: "Activity",
						lines: linesOf(history, table, looking, names, links),
					},
					onEmit: only({
						PressedLine: ({ line, action }) => RowPageMessage.PressedLine({ line, action }),
					}),
				}),
			),
		)
	}),
})
