import { Api } from "@kira/board/Api"
import { ErrorGroup, ErrorState } from "@kira/board/Errors"
import { Id } from "@kira/board/Values"
import { Effect, Schema } from "effect"
import { UiRpc } from "effect/ui"
import { AppCommand } from "../AppCommand.ts"
import { KiraClient, withClient, Failure, together, held, refreshed } from "./Client.ts"

// Errors from the team's own Workers, as the screens read and change them: the groups in a state,
// one group with its samples and counts, and a change to one through its RPC under a key of its own.

/** The error groups in a state, the most lately seen first. */
export class ErrorsOf extends UiRpc.QueryService<ErrorsOf>()("kira/Errors", {
	group: Api,
	client: KiraClient,
	tag: "ErrorList",
	staleTime: "30 seconds",
}) {}

/** One error group, with its samples and its counts by release. */
export class ErrorOf extends UiRpc.QueryService<ErrorOf>()("kira/Error", {
	group: Api,
	client: KiraClient,
	tag: "ErrorGet",
	staleTime: "30 seconds",
}) {}

/** The deploys of the team's Workers, newest first. */
export class DeploysOf extends UiRpc.QueryService<DeploysOf>()("kira/Deploys", {
	group: Api,
	client: KiraClient,
	tag: "DeployList",
	staleTime: "1 minute",
}) {}

/** Resolves, ignores or opens a group again: a line of its history. */
export class SetErrorState extends AppCommand.Service<SetErrorState>()("kira/SetErrorState", {
	args: { id: Id, was: ErrorState, to: ErrorState },
	success: ErrorGroup,
	error: Failure,
	invalidates: ({ id }) => [ErrorOf.entry({ id }), ErrorsOf],
}) {
	static readonly layer = this.toLayer(
		withClient(
			(client, keyed) =>
				({ id, was, to }) =>
					UiRpc.wrap(keyed((key) => client.ErrorEdit({ id, field: "state", was, to, key }))),
		),
	)
}

/** Assigns a group to a member, or to no one. */
export class AssignError extends AppCommand.Service<AssignError>()("kira/AssignError", {
	args: { id: Id, was: Schema.NullOr(Schema.String), to: Schema.NullOr(Schema.String) },
	success: Schema.Void,
	error: Failure,
	invalidates: ({ id }) => [ErrorOf.entry({ id }), ErrorsOf],
}) {
	static readonly layer = this.toLayer(
		withClient(
			(client, keyed) =>
				({ id, was, to }) =>
					Effect.asVoid(
						UiRpc.wrap(keyed((key) => client.ErrorEdit({ id, field: "assignee", was, to, key }))),
					),
		),
	)
}

/** Says which issue is the one filed for a group. */
export class LinkError extends AppCommand.Service<LinkError>()("kira/LinkError", {
	args: { id: Id, issue: Id },
	success: Schema.Void,
	error: Failure,
	invalidates: ({ id }) => [ErrorOf.entry({ id }), ErrorsOf],
}) {
	static readonly layer = this.toLayer(
		withClient(
			(client) =>
				({ id, issue }) =>
					UiRpc.wrap(client.ErrorLink({ id, issue })),
		),
	)
}

/** Everything errors need, read and changed. */
export const ErrorsData = together(
	refreshed(ErrorsOf),
	refreshed(ErrorOf),
	refreshed(DeploysOf),
	held(SetErrorState),
	held(AssignError),
	held(LinkError),
)
