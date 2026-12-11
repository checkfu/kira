import { readdirSync } from "node:fs"
import * as Domain from "@alchemy.run/domain"
import { Story } from "@alchemy.run/domain/Story"
import { describe, expect, it } from "@effect/vitest"
import * as Effect from "effect/Effect"
import * as Layer from "effect/Layer"
import { Counter, ISSUES, NumberTaken } from "@kira/core/Counter/Counter.aggregate"
import { Email } from "@kira/core/Email"
import { PersonJoined, PersonName } from "@kira/core/Person/JoinWorkspace.command"
import { Person } from "@kira/core/Person/Person.aggregate"
import { Issue } from "@kira/issues/Issue.aggregate"
import { IssueId } from "@kira/issues/Issue.id"
import { IssueDescription, IssueTitle } from "@kira/issues/Issue.values"
import { IssueArchived, IssueRestored } from "@kira/issues/IssueArchive.command"
import { IssueAssigned } from "@kira/issues/IssueAssign.command"
import { IssueDescribed } from "@kira/issues/IssueDescribe.command"
import { IssueFiled } from "@kira/issues/IssueFile.command"
import { IssueRenamed } from "@kira/issues/IssueRename.command"
import { IssuePrioritySet } from "@kira/issues/IssueSetPriority.command"
import { IssueStatusSet } from "@kira/issues/IssueSetStatus.command"
import { IssueProjectSet } from "@kira/issues/IssueSetProject.command"
import { IssueProject } from "@kira/issues/IssueProject.aggregate"
import { IssueProjectCreated } from "@kira/issues/IssueProjectCreate.command"
import {
	IssueProjectArchived,
	IssueProjectDescribed,
	IssueProjectLeadSet,
	IssueProjectPrioritySet,
	IssueProjectRenamed,
	IssueProjectRestored,
	IssueProjectStartSet,
	IssueProjectStatusSet,
	IssueProjectTargetSet,
} from "@kira/issues/IssueProjectEdit.command"
import { ProjectId } from "@kira/issues/Project.id"
import { ProjectDescription, ProjectTitle } from "@kira/issues/Project.values"
import type { Opposite } from "@kira/kit/Opposite"
import { CurrentStamp, personOnScreen } from "@kira/kit/Stamp"
import type * as SchemaAST from "effect/SchemaAST"
import * as Schema from "effect/Schema"
import { Identifier, isIdentifier } from "@kira/kit/Identifier"
import { IssueOpposites } from "@kira/issues/Issue.opposites"
import { CoreOpposites } from "@kira/core/Core.opposites"
import { IssueProjectOpposites } from "@kira/issues/IssueProject.opposites"
import { CodeSessionOpposites } from "@kira/code/CodeSession.opposites"
import { Kira, KiraInMemory } from "../src/Kira.model.ts"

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

describe("ground rule 7: free text is stored by reference", () => {
	const found = events.flatMap((event) => freeText(event.ast, event.tag))

	it("no event has a field that holds free text", () => {
		expect(found).toEqual([])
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
	const named = new Set(
		Object.keys({
			...CoreOpposites,
			...IssueOpposites,
			...IssueProjectOpposites,
			...CodeSessionOpposites,
		}),
	)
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
		layer: KiraInMemory.pipe(Layer.provideMerge(Domain.VaultTest)),
	})
	const ada = Email.make("ada@example.com")
	const grace = Email.make("grace@example.com")
	const issue = Issue.ref(IssueId.make("issue-1"))
	const stamp = personOnScreen(ada)
	const title = (text: string) => Domain.sealedInTest(IssueTitle, issue.id, text)
	const description = (text: string) => Domain.sealedInTest(IssueDescription, issue.id, text)
	const filed = new IssueFiled({
		counter: ISSUES,
		number: 1,
		title: title("Add search"),
		description: description(""),
		status: "backlog",
		priority: "none",
		assignee: null,
		stamp,
	})

	type IssueEvent =
		| IssueFiled
		| IssueArchived
		| IssueRestored
		| IssueRenamed
		| IssueDescribed
		| IssueStatusSet
		| IssuePrioritySet
		| IssueAssigned

	/** Given the issue filed and then `after`, the undo of `event` records `opposite`. */
	const undoes = <E extends IssueEvent>(
		entry: Opposite<E>,
		event: E,
		opposite: IssueEvent,
		after: ReadonlyArray<IssueEvent> = [event],
	) =>
		entry._tag === "UndoneBy"
			? story(
					Story.given(Counter.ref(ISSUES), new NumberTaken({ from: 0, to: 1, stamp })),
					Story.given(
						Person.ref(ada),
						new PersonJoined({ name: Domain.sealedInTest(PersonName, ada, "Ada"), stamp }),
					),
					Story.given(issue, filed, ...after),
					Story.provide(CurrentStamp, stamp),
					Story.when(entry.undo(event, issue.id)),
					Story.then(issue, opposite),
				)
			: Effect.die(`${event._tag} has no undo`)

	it.effect("a filing", () =>
		undoes(IssueOpposites.IssueFiled, filed, new IssueArchived({ stamp }), []),
	)
	it.effect("an archive", () =>
		undoes(
			IssueOpposites.IssueArchived,
			new IssueArchived({ stamp }),
			new IssueRestored({ stamp }),
		),
	)
	it.effect("a restore", () =>
		undoes(
			IssueOpposites.IssueRestored,
			new IssueRestored({ stamp }),
			new IssueArchived({ stamp }),
			[new IssueArchived({ stamp }), new IssueRestored({ stamp })],
		),
	)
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
	it.effect("a status", () =>
		undoes(
			IssueOpposites.IssueStatusSet,
			new IssueStatusSet({ from: "backlog", to: "done", stamp }),
			new IssueStatusSet({ from: "done", to: "backlog", stamp }),
		),
	)
	it.effect("a priority", () =>
		undoes(
			IssueOpposites.IssuePrioritySet,
			new IssuePrioritySet({ from: "none", to: "urgent", stamp }),
			new IssuePrioritySet({ from: "urgent", to: "none", stamp }),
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

/** Each app's prefix. Core is not an app: its names carry none (ground rule 1). */
const APPS = { issues: "Issue" } as const
const KINDS = new Set(["Aggregate", "Command", "Event", "Rejection", "Decision", "View", "Query"])

interface Named {
	readonly kind: string
	readonly tag?: string
	readonly aggregateName?: string
	readonly name: string
}

const isNamed = (value: unknown): value is Named =>
	typeof value === "function" && "kind" in value && KINDS.has(String(value.kind))

const nameOf = (value: Named) => value.tag ?? value.aggregateName ?? value.name

/** The names of every command, event, type and part a package's source exports. */
const namesIn = async (pkg: string) => {
	const dir = new URL(`../../${pkg}/src/`, import.meta.url)
	const files = readdirSync(dir, { recursive: true })
		.map(String)
		.filter((file) => file.endsWith(".ts"))
	const modules = await Promise.all(
		files.map((file): Promise<object> => import(new URL(file, dir).href)),
	)
	return [
		...new Set(modules.flatMap((module) => Object.values(module).filter(isNamed).map(nameOf))),
	]
}

describe("NamesCarryTheirApp", () => {
	it("every name in an app starts with its prefix", async () => {
		for (const [pkg, prefix] of Object.entries(APPS)) {
			const names = await namesIn(pkg)
			expect(names.length).toBeGreaterThan(0)
			expect(names.filter((name) => !name.startsWith(prefix))).toEqual([])
		}
	})

	it("every name fits in 64 characters and no two are the same", async () => {
		const names = (await Promise.all(["core", ...Object.keys(APPS)].map(namesIn))).flat()
		expect(names.filter((name) => name.length > 64)).toEqual([])
		expect(names.filter((name, index) => names.indexOf(name) !== index)).toEqual([])
	})
})

describe("ground rule 6: an undo puts back what a project event changed", () => {
	const story = Story.make(Kira, {
		layer: KiraInMemory.pipe(Layer.provideMerge(Domain.VaultTest)),
	})
	const ada = Email.make("ada@example.com")
	const grace = Email.make("grace@example.com")
	const project = IssueProject.ref(ProjectId.make("project-1"))
	const issue = Issue.ref(IssueId.make("issue-1"))
	const stamp = personOnScreen(ada)
	const title = (text: string) => Domain.sealedInTest(ProjectTitle, project.id, text)
	const description = (text: string) => Domain.sealedInTest(ProjectDescription, project.id, text)
	const created = new IssueProjectCreated({
		title: title("Launch"),
		description: description(""),
		status: "planned",
		priority: "none",
		lead: null,
		start: null,
		target: null,
		stamp,
	})

	type ProjectEvent =
		| IssueProjectCreated
		| IssueProjectArchived
		| IssueProjectRestored
		| IssueProjectRenamed
		| IssueProjectDescribed
		| IssueProjectStatusSet
		| IssueProjectPrioritySet
		| IssueProjectStartSet
		| IssueProjectTargetSet
		| IssueProjectLeadSet

	/** Given the project created and then `after`, the undo of `event` records `opposite`. */
	const undoes = <E extends ProjectEvent>(
		entry: Opposite<E>,
		event: E,
		opposite: ProjectEvent,
		after: ReadonlyArray<ProjectEvent> = [event],
	) =>
		entry._tag === "UndoneBy"
			? story(
					Story.given(
						Person.ref(grace),
						new PersonJoined({ name: Domain.sealedInTest(PersonName, grace, "Grace"), stamp }),
					),
					Story.given(project, created, ...after),
					Story.provide(CurrentStamp, stamp),
					Story.when(entry.undo(event, project.id)),
					Story.then(project, opposite),
				)
			: Effect.die(`${event._tag} has no undo`)

	it.effect("a creation", () =>
		undoes(
			IssueProjectOpposites.IssueProjectCreated,
			created,
			new IssueProjectArchived({ stamp }),
			[],
		),
	)
	it.effect("an archive", () =>
		undoes(
			IssueProjectOpposites.IssueProjectArchived,
			new IssueProjectArchived({ stamp }),
			new IssueProjectRestored({ stamp }),
		),
	)
	it.effect("a restore", () =>
		undoes(
			IssueProjectOpposites.IssueProjectRestored,
			new IssueProjectRestored({ stamp }),
			new IssueProjectArchived({ stamp }),
			[new IssueProjectArchived({ stamp }), new IssueProjectRestored({ stamp })],
		),
	)
	it.effect("a rename", () =>
		undoes(
			IssueProjectOpposites.IssueProjectRenamed,
			new IssueProjectRenamed({ from: title("Launch"), to: title("Ship"), stamp }),
			new IssueProjectRenamed({ from: title("Ship"), to: title("Launch"), stamp }),
		),
	)
	it.effect("a description", () =>
		undoes(
			IssueProjectOpposites.IssueProjectDescribed,
			new IssueProjectDescribed({ from: description(""), to: description("Out by March."), stamp }),
			new IssueProjectDescribed({ from: description("Out by March."), to: description(""), stamp }),
		),
	)
	it.effect("a status", () =>
		undoes(
			IssueProjectOpposites.IssueProjectStatusSet,
			new IssueProjectStatusSet({ from: "planned", to: "completed", stamp }),
			new IssueProjectStatusSet({ from: "completed", to: "planned", stamp }),
		),
	)
	it.effect("a priority", () =>
		undoes(
			IssueProjectOpposites.IssueProjectPrioritySet,
			new IssueProjectPrioritySet({ from: "none", to: "high", stamp }),
			new IssueProjectPrioritySet({ from: "high", to: "none", stamp }),
		),
	)
	it.effect("a start", () =>
		undoes(
			IssueProjectOpposites.IssueProjectStartSet,
			new IssueProjectStartSet({ from: null, to: 20_270_101, stamp }),
			new IssueProjectStartSet({ from: 20_270_101, to: null, stamp }),
		),
	)
	it.effect("a target", () =>
		undoes(
			IssueProjectOpposites.IssueProjectTargetSet,
			new IssueProjectTargetSet({ from: null, to: 20_270_331, stamp }),
			new IssueProjectTargetSet({ from: 20_270_331, to: null, stamp }),
		),
	)
	it.effect("a lead", () =>
		undoes(
			IssueProjectOpposites.IssueProjectLeadSet,
			new IssueProjectLeadSet({ from: null, to: grace, stamp }),
			new IssueProjectLeadSet({ from: grace, to: null, stamp }),
		),
	)
	it.effect("an issue moved into a project", () => {
		const entry = IssueOpposites.IssueProjectSet
		const moved = new IssueProjectSet({ from: null, to: project.id, stamp })
		return entry._tag === "UndoneBy"
			? story(
					Story.given(Counter.ref(ISSUES), new NumberTaken({ from: 0, to: 1, stamp })),
					Story.given(project, created),
					Story.given(
						issue,
						new IssueFiled({
							counter: ISSUES,
							number: 1,
							title: Domain.sealedInTest(IssueTitle, issue.id, "Write the post"),
							description: Domain.sealedInTest(IssueDescription, issue.id, ""),
							status: "backlog",
							priority: "none",
							assignee: null,
							stamp,
						}),
						moved,
					),
					Story.provide(CurrentStamp, stamp),
					Story.when(entry.undo(moved, issue.id)),
					Story.then(issue, new IssueProjectSet({ from: project.id, to: null, stamp })),
				)
			: Effect.die("IssueProjectSet has no undo")
	})
})
