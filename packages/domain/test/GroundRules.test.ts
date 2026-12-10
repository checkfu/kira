import * as Domain from "@alchemy.run/domain"
import { Story } from "@alchemy.run/domain/Story"
import { describe, expect, it } from "@effect/vitest"
import * as Effect from "effect/Effect"
import * as Layer from "effect/Layer"
import { IssueAssigned } from "@kira/issues/AssignIssue.command"
import { IssueDescribed } from "@kira/issues/DescribeIssue.command"
import { IssueFiled } from "@kira/issues/FileIssue.command"
import { Issue } from "@kira/issues/Issue.aggregate"
import { IssueId } from "@kira/issues/Issue.id"
import { IssueDescription, IssueTitle } from "@kira/issues/Issue.values"
import { IssueMoved } from "@kira/issues/MoveIssue.command"
import { IssuePrioritized } from "@kira/issues/PrioritizeIssue.command"
import { IssueRenamed } from "@kira/issues/RenameIssue.command"
import { Email } from "@kira/kernel/Email"
import { MemberJoined } from "@kira/kernel/Member/JoinWorkspace.command"
import { Member } from "@kira/kernel/Member/Member.aggregate"
import { IssueNumbered, Team } from "@kira/kernel/Team/Team.aggregate"
import { KIR } from "@kira/kernel/Team/Team.id"
import type { Opposite } from "@kira/kit/Opposite"
import { CurrentStamp, personOnScreen } from "@kira/kit/Stamp"
import type * as SchemaAST from "effect/SchemaAST"
import * as Schema from "effect/Schema"
import { Identifier, isIdentifier } from "@kira/kit/Identifier"
import { IssueOpposites } from "@kira/issues/Issue.opposites"
import { KernelOpposites } from "@kira/kernel/Kernel.opposites"
import { Kira, KiraHandlers } from "../src/Kira.model.ts"

/**
 * CI's checks of the ground rules that the prover does not cover: no free
 * text in an event (7), no list in a record's state (11), and every event
 * names its opposite (6).
 */

const aggregates = Kira.definitions.aggregates.map((aggregate) => aggregate.definition)
const events = [...new Set(aggregates.flatMap((aggregate) => aggregate.events))]

const isSealed = (ast: SchemaAST.Objects) =>
	ast.propertySignatures.map((field) => field.name).join() === "subject,box"

/** The places in a schema where any text at all could go: a string with no check and no identifier mark, outside a sealed reference. */
export const freeText = (ast: SchemaAST.AST, at: string): ReadonlyArray<string> => {
	switch (ast._tag) {
		case "String":
			return ast.checks === undefined && !isIdentifier(ast) ? [at] : []
		case "Objects":
			return isSealed(ast)
				? []
				: [
						...ast.propertySignatures.flatMap((field) =>
							freeText(field.type, `${at}.${String(field.name)}`),
						),
						...ast.indexSignatures.flatMap((index) => freeText(index.type, `${at}[]`)),
					]
		case "Union":
			return ast.types.flatMap((type) => freeText(type, at))
		case "Declaration":
			return ast.typeParameters.flatMap((type) => freeText(type, at))
		case "Arrays":
			return [...ast.elements, ...ast.rest].flatMap((type) => freeText(type, `${at}[]`))
		default:
			return []
	}
}

/** The places in a schema that hold a list or a map. */
export const lists = (ast: SchemaAST.AST, at: string): ReadonlyArray<string> => {
	switch (ast._tag) {
		case "Arrays":
			return [at]
		case "Objects":
			return ast.indexSignatures.length > 0
				? [at]
				: ast.propertySignatures.flatMap((field) =>
						lists(field.type, `${at}.${String(field.name)}`),
					)
		case "Union":
			return ast.types.flatMap((type) => lists(type, at))
		default:
			return []
	}
}

/**
 * Free text already in stored events. This list may only shrink: a name is a
 * person's own words and belongs in the text database, but moving it changes
 * MemberJoined, which the workspace's stored events hold.
 */
const STORED_BEFORE_THIS_RULE = ["MemberJoined.name"]

describe("ground rule 7: free text is stored by reference", () => {
	const found = events.flatMap((event) => freeText(event.ast, event.tag))

	it("no event has a field that holds free text", () => {
		expect(found.filter((place) => !STORED_BEFORE_THIS_RULE.includes(place))).toEqual([])
	})

	it("each free text field stored before the rule is still there, or leaves the list", () => {
		expect(STORED_BEFORE_THIS_RULE.filter((place) => !found.includes(place))).toEqual([])
	})

	it("finds free text, and passes ids, choices and references", () => {
		const planted = Schema.Struct({
			note: Schema.String,
			reasons: Schema.Array(Schema.NullOr(Schema.String)),
			id: Identifier,
			key: Schema.String.check(Schema.isPattern(/^[A-Z]+$/)),
			stage: Schema.Literals(["open", "done"]),
			body: Schema.Struct({ subject: Schema.String, box: Schema.String }),
		})
		expect(freeText(planted.ast, "Planted")).toEqual(["Planted.note", "Planted.reasons[]"])
	})
})

describe("ground rule 11: a record's state holds no lists", () => {
	it("no aggregate's state holds a list", () => {
		expect(aggregates.flatMap((aggregate) => lists(aggregate.state.ast, "state"))).toEqual([])
	})

	it("finds a list or a map", () => {
		const planted = Schema.Struct({
			labels: Schema.Array(Schema.String),
			votes: Schema.Record(Schema.String, Schema.Int),
			count: Schema.Int,
		})
		expect(lists(planted.ast, "state")).toEqual(["state.labels", "state.votes"])
	})
})

describe("ground rule 6: every event names its opposite", () => {
	const named = new Set(Object.keys({ ...KernelOpposites, ...IssueOpposites }))
	const tags = new Set(events.map((event) => event.tag))

	it("every event of the model has an entry", () => {
		expect([...tags].filter((tag) => !named.has(tag))).toEqual([])
	})

	it("every entry is an event of the model", () => {
		expect([...named].filter((tag) => !tags.has(tag))).toEqual([])
	})
})

describe("ground rule 6: an undo puts back what its event changed", () => {
	const story = Story.make(Kira, {
		layer: KiraHandlers.pipe(Layer.provideMerge(Domain.VaultTest)),
	})
	const ada = Email.make("ada@example.com")
	const grace = Email.make("grace@example.com")
	const issue = Issue.ref(IssueId.make("issue-1"))
	const stamp = personOnScreen(ada)
	const title = (text: string) => Domain.sealedInTest(IssueTitle, issue.id, text)
	const description = (text: string) => Domain.sealedInTest(IssueDescription, issue.id, text)
	const filed = new IssueFiled({
		team: KIR,
		number: 1,
		title: title("Add search"),
		description: description(""),
		status: "backlog",
		priority: "none",
		assignee: null,
		stamp,
	})

	type IssueEvent = IssueRenamed | IssueDescribed | IssueMoved | IssuePrioritized | IssueAssigned

	const undoes = <E extends IssueEvent>(entry: Opposite<E>, event: E, opposite: E) =>
		entry._tag === "UndoneBy"
			? story(
					Story.given(Team.ref(KIR), new IssueNumbered({ number: 1, stamp })),
					Story.given(Member.ref(ada), new MemberJoined({ name: "Ada", stamp })),
					Story.given(issue, filed, event),
					Story.provide(CurrentStamp, stamp),
					Story.when(entry.undo(event, issue.id)),
					Story.then(issue, opposite),
				)
			: Effect.die(`${event._tag} has no undo`)

	it.effect("a rename", () =>
		undoes(
			IssueOpposites.IssueRenamed,
			new IssueRenamed({ from: title("Add search"), to: title("Find"), stamp }),
			new IssueRenamed({ from: title("Find"), to: title("Add search"), stamp }),
		),
	)
	it.effect("a description", () =>
		undoes(
			IssueOpposites.IssueDescribed,
			new IssueDescribed({ from: description(""), to: description("By key."), stamp }),
			new IssueDescribed({ from: description("By key."), to: description(""), stamp }),
		),
	)
	it.effect("a move", () =>
		undoes(
			IssueOpposites.IssueMoved,
			new IssueMoved({ from: "backlog", to: "done", stamp }),
			new IssueMoved({ from: "done", to: "backlog", stamp }),
		),
	)
	it.effect("a priority", () =>
		undoes(
			IssueOpposites.IssuePrioritized,
			new IssuePrioritized({ from: "none", to: "urgent", stamp }),
			new IssuePrioritized({ from: "urgent", to: "none", stamp }),
		),
	)
	it.effect("an assignment", () =>
		undoes(
			IssueOpposites.IssueAssigned,
			new IssueAssigned({ from: null, to: grace, stamp }),
			new IssueAssigned({ from: grace, to: null, stamp }),
		),
	)
})
