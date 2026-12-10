import * as DomainEffectUI from "@alchemy.run/domain/EffectUI"
import { Email } from "@kira/domain/Email"
import type { IssueId } from "@kira/domain/Issue/Issue.id"
import type { IssueCard, IssueDetails } from "@kira/domain/Issue/IssueCard"
import { WORKSPACE } from "@kira/domain/Workspace"
import { WorkspaceApi } from "@kira/domain/WorkspaceApi.api"
import { Command, Query } from "effect/ui"
import { Effect, Option, Schema } from "effect"
import { HttpClient, HttpClientResponse } from "effect/http"
import { AsyncResult } from "effect/reactivity"
import type { ActivityLine, DetailedIssue, Issue, IssueChange, Person } from "./Issue.ts"
import type { ActivityEntry } from "@kira/domain/Issue/IssueDetail.view"
import { IssueDescription, IssueTitle } from "@kira/domain/Issue/Issue.values"
import { Person as PersonSchema } from "@kira/domain/Member/Directory.view"

type Queries = Parameters<
	NonNullable<
		NonNullable<
			NonNullable<DomainEffectUI.MakeOptions<typeof WorkspaceApi>["commands"]>["RenameIssue"]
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
		RenameIssue: {
			optimistic: ({ input }, queries) => showing(queries, input.issueId, { title: input.title }),
		},
		DescribeIssue: {
			optimistic: ({ input }, queries) =>
				showing(queries, input.issueId, { description: input.description }),
		},
		MoveIssue: {
			optimistic: ({ input }, queries) => showing(queries, input.issueId, { status: input.status }),
		},
		PrioritizeIssue: {
			optimistic: ({ input }, queries) =>
				showing(queries, input.issueId, { priority: input.priority }),
		},
		AssignIssue: {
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

export const issuesOf = (board: Board, texts: Texts): ReadonlyArray<Issue> =>
	cardsOf(board).map((card) => shownIssue(texts, card))

export const peopleOf = (
	directory: AsyncResult.AsyncResult<
		DomainEffectUI.Snapshot<{ readonly people: Readonly<Record<string, Person>> }>,
		unknown
	>,
): ReadonlyArray<Person> =>
	Option.match(AsyncResult.value(directory), {
		onNone: () => [],
		onSome: ({ state }) =>
			Option.match(state, {
				onNone: () => [],
				onSome: ({ people }) =>
					Object.values(people).toSorted((a, b) => a.name.localeCompare(b.name)),
			}),
	})

export const failureText = (failure: {
	readonly _tag: string
	readonly rejection?: { readonly _tag: string }
}) => {
	switch (failure._tag) {
		case "Denied":
			return "You're signed out, or haven't joined this workspace. Reload to try again."
		case "Rejected":
			switch (failure.rejection?._tag) {
				case "NotAMember":
					return "They haven't joined this workspace yet."
				case "NotFiled":
					return "This issue doesn't exist."
				case "AlreadyFiled":
					return "This issue was already filed."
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
	Kira.DescribeIssue.make({
		input: {
			issueId: shown.id,
			was: shown.described.box,
			description: IssueDescription.plain(shown.id, description),
		},
	}).pipe(settled(request))

export const editIssue = (
	request: string,
	shown: Issue,
	change: Omit<IssueChange, "description">,
) => {
	const issueId = shown.id
	if (change.title !== undefined) {
		return Kira.RenameIssue.make({
			input: { issueId, was: shown.card.title.box, title: IssueTitle.plain(issueId, change.title) },
		}).pipe(settled(request))
	}
	if (change.status !== undefined) {
		return Kira.MoveIssue.make({
			input: { issueId, was: shown.status, status: change.status },
		}).pipe(settled(request))
	}
	if (change.priority !== undefined) {
		return Kira.PrioritizeIssue.make({
			input: { issueId, was: shown.priority, priority: change.priority },
		}).pipe(settled(request))
	}
	return Kira.AssignIssue.make({
		input: { issueId, was: shown.assignee, assignee: change.assignee ?? null },
	}).pipe(settled(request))
}

export class SignedOut extends Schema.TaggedError<SignedOut, { readonly brand: unique symbol }>()(
	"SignedOut",
	{},
) {}

export class GetMe extends Query.Service<GetMe>()("kira/GetMe", {
	success: PersonSchema,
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
					yield* api.JoinWorkspace({ email, name })
					return { email, name }
				}).pipe(Effect.mapError(() => new SignedOut()))
		}),
	)
}
