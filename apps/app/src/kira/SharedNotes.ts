import { Api } from "@kira/board/Api"
import {
	AboutMe,
	SharedNote,
	SharedNoteChange,
	SharedNoteWords,
	SharedProposal,
} from "@kira/board/SharedNotes"
import { Id } from "@kira/board/Values"
import { Effect, Schema } from "effect"
import { UiRpc } from "effect/ui"
import { AppCommand } from "../AppCommand.ts"
import { Failure, held, KiraClient, refreshed, together, withClient } from "./Client.ts"

// What every bot here reads, what is proposed for it, and what a person says of themselves to theirs.

export class SharedNotesOf extends UiRpc.QueryService<SharedNotesOf>()("kira/SharedNotes", {
	group: Api,
	client: KiraClient,
	tag: "SharedNotesGet",
	staleTime: "15 seconds",
}) {}

/** One shared note whole, with its history. */
export class SharedNoteOf extends UiRpc.QueryService<SharedNoteOf>()("kira/SharedNote", {
	group: Api,
	client: KiraClient,
	tag: "SharedNoteGet",
	staleTime: "15 seconds",
}) {}

/** Writes a shared note, for who may. */
export class MakeSharedNote extends AppCommand.Service<MakeSharedNote>()("kira/MakeSharedNote", {
	args: { words: SharedNoteWords },
	success: SharedNote,
	error: Failure,
	invalidates: () => [SharedNotesOf],
}) {
	static readonly layer = this.toLayer(
		withClient(
			(client, keyed, newId) =>
				({ words }) =>
					Effect.flatMap(newId("shared"), (id) =>
						UiRpc.wrap(keyed((key) => client.SharedNoteMake({ note: { id, ...words }, key }))),
					),
		),
	)
}

/** Asks for a shared note, for who may not write one. */
export class ProposeSharedNote extends AppCommand.Service<ProposeSharedNote>()(
	"kira/ProposeSharedNote",
	{
		args: { words: SharedNoteWords },
		success: SharedProposal,
		error: Failure,
		invalidates: () => [SharedNotesOf],
	},
) {
	static readonly layer = this.toLayer(
		withClient(
			(client, _keyed, newId) =>
				({ words }) =>
					Effect.flatMap(newId("shared"), (id) =>
						UiRpc.wrap(client.SharedNotePropose({ note: { id, ...words } })),
					),
		),
	)
}

export class SaveSharedNote extends AppCommand.Service<SaveSharedNote>()("kira/SaveSharedNote", {
	args: { change: SharedNoteChange },
	success: SharedNote,
	error: Failure,
	invalidates: () => [SharedNotesOf, SharedNoteOf],
}) {
	static readonly layer = this.toLayer(
		withClient(
			(client, keyed) =>
				({ change }) =>
					UiRpc.wrap(keyed((key) => client.SharedNoteEdit({ change, key }))),
		),
	)
}

/** Puts a shared note away, or back. */
export class ArchiveSharedNote extends AppCommand.Service<ArchiveSharedNote>()(
	"kira/ArchiveSharedNote",
	{
		args: { id: Id, archived: Schema.Boolean },
		success: SharedNote,
		error: Failure,
		invalidates: () => [SharedNotesOf, SharedNoteOf],
	},
) {
	static readonly layer = this.toLayer(
		withClient(
			(client, keyed) =>
				({ id, archived }) =>
					UiRpc.wrap(keyed((key) => client.SharedNoteArchive({ id, archived, key }))),
		),
	)
}

/** Adds, sends on or drops a proposed shared note. */
export class AnswerSharedNote extends AppCommand.Service<AnswerSharedNote>()(
	"kira/AnswerSharedNote",
	{
		args: { id: Id, yes: Schema.Boolean },
		error: Failure,
		invalidates: () => [SharedNotesOf, SharedNoteOf],
	},
) {
	static readonly layer = this.toLayer(
		withClient(
			(client, keyed) =>
				({ id, yes }) =>
					UiRpc.wrap(keyed((key) => client.SharedNoteAnswer({ id, yes, key }))),
		),
	)
}

/** Saves what the person says of themselves to all of their bots. */
export class SaveAboutMe extends AppCommand.Service<SaveAboutMe>()("kira/SaveAboutMe", {
	args: { text: Schema.String, was: Schema.String },
	success: AboutMe,
	error: Failure,
	invalidates: () => [SharedNotesOf],
}) {
	static readonly layer = this.toLayer(
		withClient(
			(client) =>
				({ text, was }) =>
					UiRpc.wrap(client.AboutMeSave({ text, was })),
		),
	)
}

/** This file's services. */
export const SharedNotesData = together(
	refreshed(SharedNotesOf, "SharedNotesGet"),
	refreshed(SharedNoteOf, "SharedNoteGet"),
	held(MakeSharedNote),
	held(ProposeSharedNote),
	held(SaveSharedNote),
	held(ArchiveSharedNote),
	held(AnswerSharedNote),
	held(SaveAboutMe),
)
