import { withScheme } from "./Attachments.ts"
import type { Edit } from "./Body.ts"
import { linksOwn, wasOwn } from "./DocLinks.ts"
import { digestOf } from "./Docs.ts"
import { Acts, decode } from "./DoorSchemas.ts"
import type { Command, Done, DoorCall } from "./DoorSchemas.ts"
import { SHOWN_PICTURES } from "./Files.ts"
import { quoted } from "./FromWeb.ts"
import { escapeMarkdown } from "./LinkAddress.ts"
import { refusal } from "./Refused.ts"
import type { Proposed } from "./Suggestions.ts"
import type { DoorCore } from "./DoorRunCore.ts"

type DocsCommand = Extract<
	Command,
	| "DocCreate"
	| "TableCreate"
	| "TableAddColumn"
	| "TableChangeColumn"
	| "TableRemoveColumn"
	| "TableRestoreColumn"
	| "TableAddView"
	| "TableSetView"
	| "TableRemoveView"
	| "TableArchive"
	| "TableRestore"
	| "RowAdd"
	| "RowSet"
	| "RowArchive"
	| "RowRestore"
	| "DocWrite"
	| "DocEditBlocks"
	| "DocSuggest"
	| "SuggestionReject"
	| "SuggestionWithdraw"
	| "DocRename"
	| "DocMove"
	| "DocSetProject"
	| "DocArchive"
	| "DocRestore"
	| "LinkAttach"
	| "LinkDetach"
	| "AttachFile"
>

/** A file's line in a doc's text: a picture drawn, any other a link its page draws as a card. */
const fileMarkdown = (file: {
	readonly id: string
	readonly name: string
	readonly kind: string
}) => {
	const label = escapeMarkdown(file.name.replaceAll(/[\r\n]/gu, "") || "file")
	return `${SHOWN_PICTURES.has(file.kind) ? "!" : ""}[${label}](/api/files/${file.id})`
}

/** The door's docs commands. */
export const makeDocsActs = (core: DoorCore) => {
	const { board, findDoc, findIssue, findProject, homeOfDoc, issue, tables } = core
	return (command: DocsCommand, input: unknown, call: DoorCall, key: string): Done => {
		switch (command) {
			case "DocCreate": {
				const given = decode(Acts.DocCreate.input, input)
				const places = [given.project, given.issue, given.under].filter(
					(place) => place !== undefined,
				)
				if (places.length > 1) {
					throw refusal(
						"BadInput",
						"A doc goes in a project, on an issue or under a doc: name one.",
					)
				}
				const created = board.docs.create(
					{
						id: call.newId("doc"),
						title: given.title,
						text: linksOwn(given.markdown ?? "", call.link),
						home: homeOfDoc(given),
						project: given.project === undefined ? null : findProject(given.project).id,
					},
					call.actor,
					key,
				)
				return { done: `Started the doc ${given.title}`, doc: created.id }
			}
			case "TableCreate":
				return tables.create(decode(Acts.TableCreate.input, input), call, key)
			case "TableAddColumn":
				return tables.addColumn(decode(Acts.TableAddColumn.input, input), call, key)
			case "TableChangeColumn":
				return tables.changeColumn(decode(Acts.TableChangeColumn.input, input), call, key)
			case "TableRemoveColumn":
				return tables.removeColumn(decode(Acts.TableRemoveColumn.input, input), call, key)
			case "TableRestoreColumn":
				return tables.restoreColumn(decode(Acts.TableRestoreColumn.input, input), call, key)
			case "TableAddView":
				return tables.addView(decode(Acts.TableAddView.input, input), call, key)
			case "TableSetView":
				return tables.setView(decode(Acts.TableSetView.input, input), call, key)
			case "TableRemoveView":
				return tables.removeView(decode(Acts.TableRemoveView.input, input), call, key)
			case "TableArchive":
			case "TableRestore":
				return tables.archiveTable(
					decode(Acts[command].input, input).table,
					command === "TableArchive",
					call,
					key,
				)
			case "RowAdd":
				return tables.addRows(decode(Acts.RowAdd.input, input), call, key)
			case "RowSet":
				return tables.setCells(decode(Acts.RowSet.input, input), call, key)
			case "RowArchive":
			case "RowRestore":
				return tables.archive(
					decode(Acts[command].input, input).row,
					command === "RowArchive",
					call,
					key,
				)
			case "DocWrite": {
				const given = decode(Acts.DocWrite.input, input)
				// an agent that writes its old memory doc, as it did, keeps the text as its note memory.md
				if (board.docs.memoryBot(given.doc) !== null) {
					if (board.docs.memoryBot(given.doc) !== call.actor.by) {
						throw refusal("NotFound", "That isn't here. It may have been removed.")
					}
					board.botNotes.rememberOver(given.markdown, given.base, call.actor)
					return { done: "Kept in your memory" }
				}
				const doc = findDoc(given.doc)
				if (doc.body !== given.base) {
					throw refusal(
						"Changed",
						`The doc changed since you read it, so nothing was written. Its base is now ${doc.body}: read it again with get, then write.`,
					)
				}
				const markdown = linksOwn(given.markdown, call.link)
				const saved = board.docs.save(
					doc.id,
					given.base,
					markdown === tables.namedIn(doc.text) ? doc.text : markdown,
					call.actor,
					key,
				)
				return {
					done: saved.body === doc.body ? `${doc.title} already reads so` : `Wrote ${doc.title}`,
					doc: doc.id,
				}
			}
			case "DocEditBlocks": {
				const given = decode(Acts.DocEditBlocks.input, input)
				const doc = findDoc(given.doc)
				const edited = board.docs.editBlocks(
					doc.id,
					given.edits.map((edit): Edit =>
						"replace" in edit
							? {
									_tag: "Replace",
									block: edit.replace,
									markdown: linksOwn(edit.markdown, call.link),
									was: wasOwn(edit.was, call.link),
								}
							: "insert" in edit
								? { _tag: "Insert", markdown: linksOwn(edit.insert, call.link), after: edit.after }
								: "delete" in edit
									? { _tag: "Delete", block: edit.delete, was: wasOwn(edit.was, call.link) }
									: { _tag: "Move", block: edit.move, after: edit.after },
					),
					call.actor,
					key,
					tables.namedIn,
				)
				return {
					done:
						edited.doc.body === doc.body
							? `${doc.title} already reads so`
							: `Edited ${given.edits.length} ${given.edits.length === 1 ? "block" : "blocks"} of ${doc.title}`,
					doc: doc.id,
					made: edited.made,
				}
			}
			case "DocSuggest": {
				const given = decode(Acts.DocSuggest.input, input)
				const doc = findDoc(given.doc)
				// its id follows the key, so the same key again answers the suggestion there is
				const suggestion = board.suggestions.suggest(
					{
						id: `suggestion_${digestOf(key)}`,
						doc: doc.id,
						summary: given.summary,
						edits: given.edits.map((edit): Proposed => {
							return "replace" in edit
								? {
										_tag: "Replace",
										block: edit.replace,
										markdown: linksOwn(edit.markdown, call.link),
										was: wasOwn(edit.was, call.link),
									}
								: "insert" in edit
									? {
											_tag: "Insert",
											markdown: linksOwn(edit.insert, call.link),
											after: edit.after,
										}
									: { _tag: "Delete", block: edit.delete, was: wasOwn(edit.was, call.link) }
						}),
					},
					call.actor,
					tables.namedIn,
				)
				const count = suggestion.hunks.length
				return {
					done: `Suggested ${count} ${count === 1 ? "change" : "changes"} to ${doc.title} as ${suggestion.id}. Nothing in the doc changed: a person takes or leaves each one.`,
					doc: doc.id,
				}
			}
			case "SuggestionReject": {
				const given = decode(Acts.SuggestionReject.input, input)
				const suggestion = board.suggestions.reject(given.suggestion, given.hunk - 1, call.actor)
				return { done: `Took back change ${given.hunk} of ${suggestion.id}`, doc: suggestion.doc }
			}
			case "SuggestionWithdraw": {
				const given = decode(Acts.SuggestionWithdraw.input, input)
				const suggestion = board.suggestions.withdraw(given.suggestion, call.actor)
				return { done: `Withdrew ${suggestion.id}`, doc: suggestion.doc }
			}
			case "DocRename": {
				const given = decode(Acts.DocRename.input, input)
				const doc = findDoc(given.doc)
				board.docs.edit(doc.id, "title", doc.title, given.title, call.actor, key)
				return { done: `Renamed ${doc.title} to ${given.title}`, doc: doc.id }
			}
			case "DocMove": {
				const given = decode(Acts.DocMove.input, input)
				const places = [given.issue, given.under, given.top].filter((place) => place !== undefined)
				if (places.length !== 1) {
					throw refusal("BadInput", "Name one place: an issue, a doc to go under, or top: true.")
				}
				if (given.project !== undefined && given.top === undefined) {
					throw refusal(
						"BadInput",
						"Only a doc at the top names a project: give it with top: true.",
					)
				}
				const doc = findDoc(given.doc)
				const home = homeOfDoc(given)
				const project =
					given.project !== undefined
						? findProject(given.project).id
						: home === null && doc.home === null
							? doc.project
							: null
				if (home !== doc.home || (home === null && project !== doc.project)) {
					board.docs.move(doc.id, doc, { home, project }, call.actor, key)
				}
				return { done: `Moved ${doc.title}`, doc: doc.id }
			}
			case "DocSetProject": {
				const given = decode(Acts.DocSetProject.input, input)
				const doc = findDoc(given.doc)
				const to = given.project === null ? null : findProject(given.project).id
				if (doc.home !== null) {
					throw refusal(
						"BadInput",
						"Only a doc at the top names a project. Move it to the top first.",
					)
				}
				if (to !== doc.project) {
					board.docs.edit(doc.id, "project", doc.project, to, call.actor, key)
				}
				return {
					done:
						given.project === null
							? `Took ${doc.title} out of its project`
							: `Put ${doc.title} in ${given.project}`,
					doc: doc.id,
				}
			}
			case "DocArchive":
			case "DocRestore": {
				const given = decode(Acts[command].input, input)
				const doc = findDoc(given.doc)
				const archive = command === "DocArchive"
				// one put away with a doc above it goes on to the board, which names that doc
				if (doc.archived === archive && !doc.hidden) {
					return {
						done: `${doc.title} is already ${archive ? "archived" : "not archived"}`,
						doc: doc.id,
					}
				}
				board.docs.edit(doc.id, "archived", !archive, archive, call.actor, key)
				return { done: `${archive ? "Archived" : "Restored"} ${doc.title}`, doc: doc.id }
			}
			case "AttachFile": {
				const given = decode(Acts.AttachFile.input, input)
				const places = [given.issue, given.project, given.doc, given.message].filter(
					(place) => place !== undefined,
				)
				if (places.length !== 1) {
					throw refusal(
						"BadInput",
						"Name one place for the file: the issue's key, the project's name, the doc's id or the message's id.",
					)
				}
				const sources = [given.address, given.data, given.drawn].filter(
					(source) => source !== undefined,
				)
				if (given.file === undefined && sources.length !== 1) {
					throw refusal(
						"BadInput",
						"Say where the file's bytes are, one way: an https address, the bytes in base64 as data, or a design's layer as drawn.",
					)
				}
				// the server read what was named and kept it as a file of this caller's; it answers why when it could not
				if (given.file === undefined) {
					const named = given.address ?? (given.drawn === undefined ? "data" : "drawn")
					throw refusal(
						"BadInput",
						`The file wasn't brought in: ${call.unread?.get(named) ?? "its bytes were not read"}${given.address === undefined ? "" : ` (${quoted(given.address)})`}.`,
					)
				}
				const message = given.message === undefined ? undefined : board.messages.get(given.message)
				// a message in a conversation its caller is not in is not there to them
				if (
					given.message !== undefined &&
					(message === undefined ||
						message.archived ||
						!board.mayReadHome("message", given.message, board.readerOf(call.actor)))
				) {
					throw refusal("NotFound", "There is no message like that. get shows a thread's messages.")
				}
				const home =
					given.issue !== undefined
						? { homeType: "issue" as const, id: findIssue(given.issue).id }
						: given.project !== undefined
							? { homeType: "project" as const, id: findProject(given.project).id }
							: given.doc !== undefined
								? { homeType: "doc" as const, id: findDoc(given.doc).id }
								: { homeType: "message" as const, id: given.message ?? "" }
				const file = board.files.attach(given.file, home.homeType, home.id, call.actor, key)
				// in a doc a file is where its text names it, as one uploaded on its page is: at the end
				if (home.homeType === "doc" && findDoc(home.id).kind === "doc") {
					board.docs.editBlocks(
						home.id,
						[
							{
								_tag: "Insert",
								markdown: fileMarkdown(file),
								after: board.docs.blocks(home.id).at(-1)?.id ?? null,
							},
						],
						call.actor,
						`${key}:place`,
					)
				}
				const did = `Attached ${file.name} (${file.kind}, ${file.size} bytes) to`
				const at = message === undefined ? home : { homeType: message.homeType, id: message.home }
				if (at.homeType === "issue") {
					const found = board.issues.get(at.id)
					return found === undefined ? { done: `${did} a message` } : issue(found.number, did)
				}
				if (at.homeType === "project") {
					return {
						done: `${did} ${board.projects.get(at.id)?.title ?? "a project"}`,
						project: at.id,
					}
				}
				return at.homeType === "doc"
					? { done: `${did} ${findDoc(at.id).title}`, doc: at.id }
					: { done: `${did} a message` }
			}
			case "LinkAttach":
			case "LinkDetach": {
				const given = decode(Acts[command].input, input)
				const home =
					given.issue !== undefined
						? { homeType: "issue" as const, issue: findIssue(given.issue) }
						: given.project !== undefined
							? { homeType: "project" as const, project: findProject(given.project) }
							: undefined
				if (home === undefined) {
					throw refusal("BadInput", "Give the issue's key or the project's name.")
				}
				const id = home.homeType === "issue" ? home.issue.id : home.project.id
				if (command === "LinkAttach") {
					const title = "title" in given ? given.title?.trim() : undefined
					board.attachments.attach(
						{
							id: call.newId("attachment"),
							homeType: home.homeType,
							home: id,
							address: given.address,
							title:
								title === undefined || title === ""
									? withScheme(given.address).slice(0, 300)
									: title,
						},
						call.actor,
						key,
					)
				} else {
					const attached = board.attachments
						.of(home.homeType, id)
						.find((each) => each.address === withScheme(given.address))
					if (attached === undefined) {
						throw refusal("NotFound", "That address isn't attached here. get lists what is.")
					}
					board.attachments.edit(attached.id, false, true, call.actor, key)
				}
				const did = command === "LinkAttach" ? "Attached a link to" : "Detached a link from"
				return home.homeType === "issue"
					? issue(home.issue.number, did)
					: { done: `${did} ${home.project.title}`, project: home.project.id }
			}
		}
	}
}
