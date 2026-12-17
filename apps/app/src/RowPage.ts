import { keptDrawn } from "./Drawn.ts"
import { archiveSaid } from "./ActivityFeed.ts"
import { LoadingShape, PageLoading } from "./PageLoading.ts"
import { Command, Head, UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import * as stylex from "@stylexjs/stylex"
import { Option, Schema } from "effect"
import { AsyncResult } from "effect/reactivity"
import { Cells, cellSaid, choicesIn, isLinkedKind, linkedHref } from "@kira/board/DataTables"
import type { CellValue, DataTable, TableField } from "@kira/board/DataTables"
import type { Change } from "@kira/board/Values"
import { ArchivedBanner } from "./ArchivedBanner.ts"
import { archivedShown, archivingTo, ArchivingField, AS_READ, READ_BACK } from "./Archiving.ts"
import {
	ArchiveRow,
	failureText,
	GetMe,
	People,
	peopleOf,
	prefixShown,
	readFailed,
	refusedAs,
	RowOf,
	undoChange,
	undoToast,
} from "./Kira.ts"
import { NoSuchPage } from "./NoSuchPage.ts"
import { linkSaid } from "@kira/board/RowsAsked"
import { linkHref, linkWord } from "./TableLinks.ts"
import type { LinkWords } from "./TableLinks.ts"
import { choicePills, holdsChoices } from "./table/Choices.ts"
import { NotLoaded } from "./NotLoaded.ts"
import { record, recordActions } from "./RecordPage.ts"
import { recordMore } from "./RecordMore.ts"
import { docsHref, tableHref } from "./routes.ts"
import type { StreamLine } from "./StreamLines.ts"
import { ThreadPanel } from "./ThreadPanel.ts"
import { Page, PageColumn } from "./ui/uicontext/components/AppFrame.ts"
import { only } from "./ui/uicontext/components/Emit.ts"
import { localeOf, localeSource } from "./ui/uicontext/components/Locale.ts"
import { formatDate } from "./ui/uicontext/components/domain/RecordQuery.ts"
import { sx } from "./ui/uicontext/components/Sx.ts"
import { showToast, ToastProvider } from "./ui/uicontext/components/Toast.ts"
import { color, font } from "./ui/uicontext/components/tokens.stylex.ts"
import { failedToast } from "./Toasts.ts"

// A row's own page, /row/:id: its cells under its table's live fields, then what changed and what
// was said about it, with a composer. Its cells are written on the table's grid; here a change can
// be put back. An archived row's thread is still read here, and takes no new words.

const styles = stylex.create({
	body: { display: "flex", flexDirection: "column", gap: 20, paddingBlock: 32 },
	title: { margin: 0, fontSize: font.xxl, fontWeight: 600, color: color.fg },
	fields: {
		display: "grid",
		gridTemplateColumns: "minmax(120px, max-content) 1fr",
		columnGap: 24,
		rowGap: 8,
		margin: 0,
		fontSize: font.base,
	},
	name: { color: color.muted },
	value: { margin: 0, color: color.fg, overflowWrap: "anywhere" },
	empty: { color: color.muted },
	link: { color: "inherit", textUnderlineOffset: 2 },
})

const readCells = Schema.decodeOption(Schema.fromJsonString(Cells))

const RowPageMessage = UiSchema.TaggedEnum({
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
	value === undefined || value === null
		? null
		: typeof value === "object"
			? links(value)
			: field?.kind === "person" && typeof value === "string"
				? (names.get(value) ?? value)
				: cellSaid(value, field?.kind)

/** A cell as its table's grid shows it: a date as the day it is ("Dec 20"), the rest as words. */
const shown = (
	value: CellValue | undefined,
	field: TableField,
	names: ReadonlyMap<string, string>,
	links: LinkWords,
	locale: string | undefined,
) =>
	field.kind === "date" && typeof value === "string"
		? formatDate(value, locale)
		: field.kind === "checkbox"
			? (value ?? "No").toString()
			: words(value, field, names, links)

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
	history: ReadonlyArray<Change>,
	table: DataTable,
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
				line.field === "purged"
					? []
					: [{ key: "undo", label: "Undo", name: `Undo: ${shown}`, title: "Undo this change" }],
		}
	})

/** A row's own page. */
export const RowPage = Html.component({
	name: "RowPage",
	reads: { locale: localeSource },
	props: Schema.Struct({ id: Schema.String }),
	model: Schema.Struct({
		/** the page's own archive or restore, while it is on its way */
		archiving: ArchivingField,
	}),
	message: RowPageMessage,
	// Back, forward and a reload start no call again: as read
	restore: (model) => ({ ...model, archiving: AS_READ }),
	queries: {
		row: { query: RowOf, args: ({ props }) => ({ id: props.id }) },
		people: { query: People, args: () => ({}) },
		me: { query: GetMe, args: () => ({}) },
	},
}).make({
	init: () => ({ archiving: AS_READ }),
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
		return RowPageMessage.match(message, {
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
		const read = Option.getOrUndefined(AsyncResult.value(queries.row))
		const names = new Map(peopleOf(queries.people).map((person) => [person.email, person.name]))
		return [Head.title(read === undefined ? "Row" : rowTabTitle(read.row, read.table, names))]
	},
	view: keptDrawn((h, model) => {
		const read = Option.getOrUndefined(AsyncResult.value(h.queries.row))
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
		const titleField = live.find((field) => field.kind === "text")
		const title = rowName(row, table, names) || "Untitled row"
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
					// archived or not, as every record's bar: Archive, or Restore, is in More
					recordMore(h, {
						key: `more:${row.id}`,
						// a comment written on it follows it, so More is where to stop
						follow: { type: "row", id: row.id },
						groups: [
							row.archived ? [] : [{ runsOn: { on: "row", record: row.id } }],
							[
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
				row.archived &&
					ArchivedBanner(h, {
						what: "row",
						restore: {
							pressed: RowPageMessage.ClickedRestore({ table: table.id }),
							busy: model.archiving._tag === "OnItsWay",
						},
					}),
				h.h1.attrs(sx(styles.title)).children(title),
				h.dl.attrs({ "aria-label": "Cells", ...sx(styles.fields) }).children(
					live
						.filter((field) => field !== titleField)
						.flatMap((field) => {
							const cell = row.cells[field.id]
							const value = shown(cell, field, names, links, localeOf(h, undefined))
							const { kind } = field
							const record =
								typeof cell === "object" && cell !== null
									? linkHref(cell, row.links, prefix)
									: undefined
							return [
								h.dt.key(`${field.id}:name`).attrs(sx(styles.name)).children(field.name),
								h.dd
									.key(`${field.id}:value`)
									.attrs(sx(styles.value, value === null && styles.empty))
									.children(
										value !== null && isLinkedKind(kind)
											? h.a
													.attrs({
														href: linkedHref(kind, value),
														...(kind === "url"
															? { target: "_blank", rel: "noopener noreferrer" }
															: {}),
														...sx(styles.link),
													})
													.children(value)
											: value !== null && record !== undefined
												? h.a.attrs({ href: record, ...sx(styles.link) }).children(value)
												: value !== null && holdsChoices(kind)
													? choicePills(h, field.choices, choicesIn(cell))
													: (value ?? "Empty"),
									),
							]
						}),
				),
				ThreadPanel(h, {
					key: `thread:${row.id}`,
					props: {
						homeType: "row",
						home: row.id,
						archived: row.archived,
						heading: "Activity",
						lines: linesOf(history, table, names, links),
					},
					onEmit: only({
						PressedLine: ({ line, action }) => RowPageMessage.PressedLine({ line, action }),
					}),
				}),
			),
		)
	}),
})
