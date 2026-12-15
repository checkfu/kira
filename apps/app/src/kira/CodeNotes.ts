import { Api } from "@kira/board/Api"
import { CodeComment, CodeCommentField, NewCodeComment, ViewedMark } from "@kira/board/CodeComments"
import { CodeSession } from "@kira/board/CodeSessions"
import { Value } from "@kira/board/Sql"
import { Id } from "@kira/board/Values"
import { Effect, Schema } from "effect"
import { Command, UiRpc } from "effect/ui"
import { CodeListed, CodeSessions, TeamCodeSessions } from "./Code.ts"
import { KiraClient, withClient, Failure, together, held, refreshed } from "./Client.ts"

// What people say of a session's changes, and which of its files the reader looked at. Sending the
// comments to the agent goes to the server by itself (CodeRun.ts): the host has to take them.

/** A session's comments, oldest first, and the files this reader looked at. */
export class CodeNotesOf extends UiRpc.QueryService<CodeNotesOf>()("kira/CodeNotesOf", {
	group: Api,
	client: KiraClient,
	tag: "CodeNotes",
	staleTime: "1 minute",
}) {}

/** What people and bots wrote on a session's pull requests at the code host: all of it from outside. */
export class PullCommentsOf extends UiRpc.QueryService<PullCommentsOf>()("kira/PullCommentsOf", {
	group: Api,
	client: KiraClient,
	tag: "CodePullComments",
	staleTime: "1 minute",
}) {}

/** Writes a comment on lines of a file. */
export class AddCodeComment extends Command.Service<AddCodeComment>()("kira/AddCodeComment", {
	args: { comment: NewCodeComment.mapFields(({ id: _, ...fields }) => fields) },
	success: CodeComment,
	error: Failure,
	invalidates: () => [CodeNotesOf],
}) {
	static readonly layer = this.toLayer(
		withClient(
			(client, keyed, newId) =>
				({ comment }) =>
					Effect.gen(function* () {
						const id = yield* newId("comment")
						return yield* UiRpc.wrap(
							keyed((key) => client.CodeCommentAdd({ comment: { id, ...comment }, key })),
						)
					}),
		),
	)
}

/** Asks for a review of a session's changes: a second session, the caller's own, that only reads. */
export class AskCodeReview extends Command.Service<AskCodeReview>()("kira/AskCodeReview", {
	args: { session: Id },
	success: CodeSession,
	error: Failure,
	invalidates: () => [CodeNotesOf, CodeSessions, TeamCodeSessions, CodeListed],
}) {
	static readonly layer = this.toLayer(
		withClient(
			(client, keyed, newId) =>
				({ session }) =>
					Effect.gen(function* () {
						const review = yield* newId("code")
						return yield* UiRpc.wrap(keyed((key) => client.CodeReviewAsk({ session, review, key })))
					}),
		),
	)
}

/** Changes a comment's words, deletes it, or brings it back, against what the page shows. */
export class EditCodeComment extends Command.Service<EditCodeComment>()("kira/EditCodeComment", {
	args: { id: Id, field: CodeCommentField, was: Value, to: Value },
	success: CodeComment,
	error: Failure,
	invalidates: () => [CodeNotesOf],
}) {
	static readonly layer = this.toLayer(
		withClient(
			(client, keyed) =>
				({ id, field, was, to }) =>
					UiRpc.wrap(keyed((key) => client.CodeCommentEdit({ id, field, was, to, key }))),
		),
	)
}

/** The reader looked at this version of a file; with no mark, they are to look again. */
export class SetCodeViewed extends Command.Service<SetCodeViewed>()("kira/SetCodeViewed", {
	args: { session: Id, path: Schema.String, mark: Schema.NullOr(ViewedMark) },
	success: Schema.Void,
	error: Failure,
	invalidates: () => [CodeNotesOf],
}) {
	static readonly layer = this.toLayer(
		withClient((client) => (viewed) => UiRpc.wrap(client.CodeViewed(viewed))),
	)
}

export const CodeNotesData = together(
	// read again by a refresh
	refreshed(CodeNotesOf),
	refreshed(PullCommentsOf),
	// the rest: commands
	held(AddCodeComment),
	held(AskCodeReview),
	held(EditCodeComment),
	held(SetCodeViewed),
)
