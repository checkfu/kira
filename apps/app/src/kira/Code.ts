import { Api } from "@kira/board/Api"
import { CodeSession, CodeSessionField, CodeSessionListed } from "@kira/board/CodeSessions"
import { ProjectListed } from "@kira/board/Projects"
import { Refused } from "@kira/board/Refused"
import { Value } from "@kira/board/Sql"
import { Id } from "@kira/board/Values"
import { Schema } from "effect"
import { AsyncResult } from "effect/reactivity"
import { Query, UiRpc } from "effect/ui"
import { AppCommand } from "../AppCommand.ts"
import {
	KiraClient,
	withClient,
	ALL_A_PAGE,
	Failure,
	allPages,
	together,
	held,
	refreshed,
} from "./Client.ts"

export class CodeGet extends UiRpc.QueryService<CodeGet>()("kira/CodeGet", {
	group: Api,
	client: KiraClient,
	tag: "CodeGet",
	staleTime: "30 seconds",
}) {}

export class CodePromptSearch extends UiRpc.QueryService<CodePromptSearch>()(
	"kira/CodePromptSearch",
	{
		group: Api,
		client: KiraClient,
		tag: "CodePromptSearch",
		staleTime: "15 seconds",
	},
) {}
/** A page of sessions, by the board's filter: an issue's, everyone's who started one there. */
export class CodeListed extends UiRpc.QueryService<CodeListed>()("kira/CodeListed", {
	group: Api,
	client: KiraClient,
	tag: "CodeList",
	staleTime: "1 minute",
}) {}

/** Code's own projects, newest first: Issues lists the others. */
export class CodeProjects extends Query.Service<CodeProjects>()("kira/CodeProjects", {
	success: Schema.Array(ProjectListed),
	error: Schema.Union([Refused, UiRpc.UiRpcError]),
	staleTime: "1 minute",
}) {
	static readonly layer = this.toLayer(
		withClient(
			(client) => () =>
				allPages((after) =>
					client.ProjectList({
						filter: { archived: true, code: true },
						take: ALL_A_PAGE,
						...(after === undefined ? {} : { after }),
					}),
				),
		),
	)
}

/** The open pull requests from sessions' branches, newest first: their number and how their checks stand. */
export class SessionPulls extends UiRpc.QueryService<SessionPulls>()("kira/SessionPulls", {
	group: Api,
	client: KiraClient,
	tag: "SessionPulls",
	staleTime: "1 minute",
}) {}

/** Every open pull request on the projects' repositories, the last changed first. */
export class PullsOpen extends UiRpc.QueryService<PullsOpen>()("kira/PullsOpen", {
	group: Api,
	client: KiraClient,
	tag: "PullsOpen",
	staleTime: "30 seconds",
}) {}

/** One pull request on a project's repository, open or not, and what was written on it. */
export class PullOf extends UiRpc.QueryService<PullOf>()("kira/PullOf", {
	group: Api,
	client: KiraClient,
	tag: "PullGet",
	staleTime: "30 seconds",
}) {}

/** The open pull requests a project's session can start from, newest first. */
export class PullsToStart extends UiRpc.QueryService<PullsToStart>()("kira/PullsToStart", {
	group: Api,
	client: KiraClient,
	tag: "PullsToStart",
	staleTime: "30 seconds",
}) {}

/** Every machine people connected to run Code sessions on: everyone sees them all. */
export class Machines extends UiRpc.QueryService<Machines>()("kira/Machines", {
	group: Api,
	client: KiraClient,
	tag: "Machines",
	staleTime: "15 seconds",
	// A machine that connects is pushed; one that goes away is not (only its own object knows, and
	// not always at once). So while one is said to be online it is asked again: this is how soon an
	// open page learns that it left. An answer that failed says nothing of them: asked again too.
	refetchInterval: (result) =>
		AsyncResult.isSuccess(result) && !result.value.some((machine) => machine.online)
			? undefined
			: "15 seconds",
}) {}

/** The caller's coding sessions, archived ones too, newest first. */
export class CodeSessions extends Query.Service<CodeSessions>()("kira/CodeSessions", {
	success: Schema.Array(CodeSessionListed),
	error: Schema.Union([Refused, UiRpc.UiRpcError]),
	staleTime: "1 minute",
}) {
	static readonly layer = this.toLayer(
		withClient(
			(client) => () =>
				allPages((after) =>
					client.CodeList({
						filter: { archived: true },
						take: ALL_A_PAGE,
						...(after === undefined ? {} : { after }),
					}),
				),
		),
	)
}

/** Everyone's coding sessions, the caller's among them, newest first. */
export class TeamCodeSessions extends Query.Service<TeamCodeSessions>()("kira/TeamCodeSessions", {
	success: Schema.Array(CodeSessionListed),
	error: Schema.Union([Refused, UiRpc.UiRpcError]),
	staleTime: "1 minute",
}) {
	static readonly layer = this.toLayer(
		withClient(
			(client) => () =>
				allPages((after) =>
					client.CodeList({
						filter: { everyone: true },
						take: ALL_A_PAGE,
						...(after === undefined ? {} : { after }),
					}),
				),
		),
	)
}

export class EditCode extends AppCommand.Service<EditCode>()("kira/EditCode", {
	args: { id: Id, field: CodeSessionField, was: Value, to: Value },
	success: CodeSession,
	error: Failure,
	optimistic: ({ id, field, to }) => [
		CodeSessions.patchAll((list) =>
			list.map((session) => (session.id === id ? { ...session, [field]: to } : session)),
		),
		// the sidebar reads everyone's: a pin or a rename shows in it at once
		TeamCodeSessions.patchAll((list) =>
			list.map((session) => (session.id === id ? { ...session, [field]: to } : session)),
		),
	],
	invalidates: ({ id }) => [
		CodeSessions,
		TeamCodeSessions,
		CodePromptSearch,
		CodeListed,
		CodeGet.entry({ id }),
	],
}) {
	static readonly layer = this.toLayer(
		withClient(
			(client, keyed) =>
				({ id, field, was, to }) =>
					UiRpc.wrap(keyed((key) => client.CodeEdit({ id, field, was, to, key }))),
		),
	)
}

/** Its person has a session stopped at its plan's limit go on once that resets, or calls it off. */
export class ResumeCode extends UiRpc.CommandService<ResumeCode>()("kira/ResumeCode", {
	group: Api,
	client: KiraClient,
	tag: "CodeResume",
	invalidates: () => [CodeSessions, TeamCodeSessions, CodeGet],
}) {}

/** A session is gone for good: archived first, its person's own to purge. */
export class CodePurge extends AppCommand.Service<CodePurge>()("kira/CodePurge", {
	args: { id: Id },
	success: Schema.Void,
	error: Failure,
	invalidates: () => [CodeSessions, TeamCodeSessions, CodePromptSearch, CodeListed],
}) {
	static readonly layer = this.toLayer(
		withClient(
			(client, keyed) =>
				({ id }) =>
					UiRpc.wrap(keyed((key) => client.CodePurge({ id, key }))),
		),
	)
}

/** This file's services, coding sessions and the machines they run on. */
export const CodeData = together(
	// read again by a refresh
	refreshed(CodeGet, "CodeGet"),
	refreshed(Machines, "Machines"),
	refreshed(CodeSessions, "CodeList"),
	refreshed(TeamCodeSessions, "CodeList"),
	refreshed(CodeListed, "CodeList"),
	held(CodePromptSearch),
	refreshed(SessionPulls, "SessionPulls"),
	refreshed(PullsOpen, "PullsOpen"),
	refreshed(PullOf, "PullGet"),
	refreshed(PullsToStart, "PullsToStart"),
	refreshed(CodeProjects, "ProjectList"),
	// the rest: commands
	held(EditCode),
	held(ResumeCode),
	held(CodePurge),
)
