import * as DomainEffectUI from "@alchemy.run/domain/EffectUI"
import { Email } from "@kira/core/Email"
import type { IssueId } from "@kira/issues/Issue.id"
import type { IssueCard, IssueDetails } from "@kira/issues/IssueCard"
import { WORKSPACE } from "@kira/core/Workspace"
import { WorkspaceApi } from "@kira/domain/WorkspaceApi.api"
import { Command, Query } from "effect/ui"
import { Effect, Option, Schema } from "effect"
import { HttpClient, HttpClientResponse } from "effect/http"
import { AsyncResult } from "effect/reactivity"
import type { ActivityLine, Actor, DetailedIssue, Issue, IssueChange, Person } from "./Issue.ts"
import type { ActivityEntry } from "@kira/issues/IssueDetail.view"
import { IssueDescription, IssueTitle } from "@kira/issues/Issue.values"
import type { AgentEntry } from "@kira/core/Agent/Agents.view"
import type { DirectoryEntry } from "@kira/core/Person/Directory.view"
import { PersonName } from "@kira/core/Person/JoinWorkspace.command"

type Queries = Parameters<
	NonNullable<
		NonNullable<
			NonNullable<DomainEffectUI.MakeOptions<typeof WorkspaceApi>["commands"]>["IssueRename"]
		>["optimistic"]
	>
>[1]

const showing = (queries: Queries, issueId: IssueId, change: Partial<IssueDetails>) => {
	const { description: _, ...onTheBoard } = change
	return [
		queries.IssueBoard.patch({ key: WORKSPACE }, (snapshot) => ({
			...snapshot,
			state: Option.map(snapshot.state, (board) => {
				const card = board.issues[issueId]
				return card === undefined
					? board
					: { issues: { ...board.issues, [issueId]: { ...card, ...onTheBoard } } }
			}),
		})),
		queries.IssueDetail.patch({ key: issueId }, (snapshot) => ({
			...snapshot,
			state: Option.map(snapshot.state, (detail) =>
				detail.issue === null ? detail : { ...detail, issue: { ...detail.issue, ...change } },
			),
		})),
	]
}

export const Kira = DomainEffectUI.make(WorkspaceApi, {
	commands: {
		IssueRename: {
			optimistic: ({ input }, queries) => showing(queries, input.issueId, { title: input.title }),
		},
		IssueDescribe: {
			optimistic: ({ input }, queries) =>
				showing(queries, input.issueId, { description: input.description }),
		},
		IssueSetStatus: {
			optimistic: ({ input }, queries) => showing(queries, input.issueId, { status: input.status }),
		},
		IssueSetPriority: {
			optimistic: ({ input }, queries) =>
				showing(queries, input.issueId, { priority: input.priority }),
		},
		IssueAssign: {
			optimistic: ({ input }, queries) =>
				showing(queries, input.issueId, { assignee: input.assignee }),
		},
	},
})

type Board = AsyncResult.AsyncResult<
	DomainEffectUI.Snapshot<{ readonly issues: Readonly<Record<string, IssueCard>> }>,
	unknown
>

export const cardsOf = (board: Board): ReadonlyArray<IssueCard> =>
	Option.match(AsyncResult.value(board), {
		onNone: () => [],
		onSome: ({ state }) =>
			Option.match(state, {
				onNone: () => [],
				onSome: ({ issues }) => Object.values(issues).toSorted((a, b) => b.number - a.number),
			}),
	})

interface Sealed {
	readonly subject: string
	readonly box: string
}

export type Texts = Readonly<Record<string, string>>

const PLAIN = "plain."
const decodePlain = Schema.decodeUnknownOption(Schema.fromJsonString(Schema.String))

export const textOf = (texts: Texts, sealed: Sealed): string =>
	sealed.box.startsWith(PLAIN)
		? Option.getOrElse(decodePlain(sealed.box.slice(PLAIN.length)), () => "")
		: (texts[sealed.box] ?? "")

export const textsToOpen = (sealed: ReadonlyArray<Sealed>) => {
	const texts = sealed.filter((text) => !text.box.startsWith(PLAIN))
	return texts.length === 0
		? undefined
		: { input: { texts: texts.map(({ subject, box }) => ({ subject, box })) } }
}

export const textsOf = (opened: AsyncResult.AsyncResult<Texts, unknown>): Texts =>
	Option.getOrElse(AsyncResult.value(opened), () => ({}))

export const shownIssue = (texts: Texts, card: IssueCard): Issue => ({
	...card,
	title: textOf(texts, card.title),
	card,
})

export const detailedIssue = (texts: Texts, details: IssueDetails): DetailedIssue => {
	const { description, ...card } = details
	return {
		...shownIssue(texts, card),
		description: textOf(texts, description),
		described: description,
	}
}

export const shownActivity = (
	texts: Texts,
	activity: ReadonlyArray<ActivityEntry>,
): ReadonlyArray<ActivityLine> =>
	activity.map((entry) => ({
		...entry,
		from:
			entry.from === null || typeof entry.from === "string"
				? entry.from
				: textOf(texts, entry.from),
		to: entry.to === null || typeof entry.to === "string" ? entry.to : textOf(texts, entry.to),
	}))

/** The issues to list and search: every one that isn't archived. */
export const issuesOf = (board: Board, texts: Texts): ReadonlyArray<Issue> =>
	cardsOf(board)
		.filter((card) => !card.archived)
		.map((card) => shownIssue(texts, card))

type DirectoryResult = AsyncResult.AsyncResult<
	DomainEffectUI.Snapshot<{ readonly people: Readonly<Record<string, DirectoryEntry>> }>,
	unknown
>

type AgentsResult = AsyncResult.AsyncResult<
	DomainEffectUI.Snapshot<{ readonly agents: Readonly<Record<string, AgentEntry>> }>,
	unknown
>

const agentsOf = (agents: AgentsResult): ReadonlyArray<readonly [string, AgentEntry]> =>
	Option.match(AsyncResult.value(agents), {
		onNone: () => [],
		onSome: ({ state }) =>
			Option.match(state, { onNone: () => [], onSome: ({ agents }) => Object.entries(agents) }),
	})

const entriesOf = (directory: DirectoryResult): ReadonlyArray<DirectoryEntry> =>
	Option.match(AsyncResult.value(directory), {
		onNone: () => [],
		onSome: ({ state }) =>
			Option.match(state, { onNone: () => [], onSome: ({ people }) => Object.values(people) }),
	})

/** The sealed names in the directory, to open with the page's other texts. */
export const namesOf = (directory: DirectoryResult, agents?: AgentsResult) => [
	...entriesOf(directory).map((entry) => entry.name),
	...(agents === undefined ? [] : agentsOf(agents).map(([, agent]) => agent.client)),
]

/**
 * Everyone who can appear in an issue's activity: people, and the agents
 * they connected, named for what they are and whom they act for.
 */
export const actorsOf = (
	directory: DirectoryResult,
	agents: AgentsResult,
	texts: Texts,
): ReadonlyArray<Actor> => {
	const people = peopleOf(directory, texts)
	const nameOf = (email: string) => people.find((p) => p.email === email)?.name ?? email
	return [
		...people,
		...agentsOf(agents).map(([id, agent]) => ({
			email: id,
			name: `${textOf(texts, agent.client)} for ${nameOf(agent.owner)}`,
		})),
	]
}

export const peopleOf = (directory: DirectoryResult, texts: Texts): ReadonlyArray<Person> =>
	entriesOf(directory)
		.map((entry) => ({ email: entry.email, name: textOf(texts, entry.name) }))
		.toSorted((a, b) => a.name.localeCompare(b.name))

export const failureText = (failure: {
	readonly _tag: string
	readonly rejection?: { readonly _tag: string }
}) => {
	switch (failure._tag) {
		case "Denied":
			return "You're signed out, or haven't joined this workspace. Reload to try again."
		case "Rejected":
			switch (failure.rejection?._tag) {
				case "NotActive":
					return "They haven't joined this workspace yet."
				case "IssueNotFiled":
					return "This issue doesn't exist."
				case "IssueAlreadyFiled":
					return "This issue was already filed."
				case "Archived":
					return "This issue is archived. Restore it to change it."
				case "Changed":
					return "Someone else changed this first. Your edit wasn't saved."
				default:
					return "This change was refused."
			}
		default:
			return "This change couldn't be saved. Check your connection and try again."
	}
}

export const EditSettled = Schema.TaggedStruct("EditSettled", {
	request: Schema.String,
	reason: Schema.NullOr(Schema.String),
})

const settled = (request: string) =>
	Command.match({
		onSuccess: () => EditSettled.make({ request, reason: null }),
		onFailure: (failure: Parameters<typeof failureText>[0]) =>
			EditSettled.make({ request, reason: failureText(failure) }),
	})

export const describeIssue = (request: string, shown: DetailedIssue, description: string) =>
	Kira.IssueDescribe.make({
		input: {
			issueId: shown.id,
			was: shown.described.box,
			description: IssueDescription.plain(shown.id, description),
		},
	}).pipe(settled(request))

export const archiveIssue = (request: string, issueId: IssueId) =>
	Kira.IssueArchive.make({ input: { issueId } }).pipe(settled(request))

export const restoreIssue = (request: string, issueId: IssueId) =>
	Kira.IssueRestore.make({ input: { issueId } }).pipe(settled(request))

export const editIssue = (
	request: string,
	shown: Issue,
	change: Omit<IssueChange, "description">,
) => {
	const issueId = shown.id
	if (change.title !== undefined) {
		return Kira.IssueRename.make({
			input: { issueId, was: shown.card.title.box, title: IssueTitle.plain(issueId, change.title) },
		}).pipe(settled(request))
	}
	if (change.status !== undefined) {
		return Kira.IssueSetStatus.make({
			input: { issueId, was: shown.status, status: change.status },
		}).pipe(settled(request))
	}
	if (change.priority !== undefined) {
		return Kira.IssueSetPriority.make({
			input: { issueId, was: shown.priority, priority: change.priority },
		}).pipe(settled(request))
	}
	return Kira.IssueAssign.make({
		input: { issueId, was: shown.assignee, assignee: change.assignee ?? null },
	}).pipe(settled(request))
}

export class SignedOut extends Schema.TaggedError<SignedOut, { readonly brand: unique symbol }>()(
	"SignedOut",
	{},
) {}

export class GetMe extends Query.Service<GetMe>()("kira/GetMe", {
	success: Schema.Struct({ email: Email, name: Schema.String }),
	error: SignedOut,
	staleTime: "1 hour",
}) {
	static readonly layer = this.toLayer(
		Effect.gen(function* () {
			const http = (yield* HttpClient.HttpClient).pipe(HttpClient.filterStatusOk)
			const api = yield* WorkspaceApi.Client
			return () =>
				Effect.gen(function* () {
					const { email } = yield* http
						.get("/api/me")
						.pipe(
							Effect.flatMap(HttpClientResponse.schemaBodyJson(Schema.Struct({ email: Email }))),
						)
					const name = email.split("@")[0] ?? email
					yield* api.JoinWorkspace({ email, name: PersonName.plain(email, name) })
					return { email, name }
				}).pipe(Effect.mapError(() => new SignedOut()))
		}),
	)
}
