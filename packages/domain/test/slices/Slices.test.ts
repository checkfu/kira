import { readdirSync, readFileSync } from "node:fs"
import * as Domain from "@alchemy.run/domain"
import { Story } from "@alchemy.run/domain/Story"
import { describe, expect, it } from "@effect/vitest"
import * as Effect from "effect/Effect"
import * as Layer from "effect/Layer"
import * as Schema from "effect/Schema"
import { Counter, NumberTaken, TASKS } from "@kira/core/Counter/Counter.aggregate"
import { CoreParts } from "@kira/core/Core.parts"
import { Email } from "@kira/core/Email"
import type { Part } from "@kira/core/Part"
import { JoinWorkspace, PersonJoined, PersonName } from "@kira/core/Person/JoinWorkspace.command"
import { Person } from "@kira/core/Person/Person.aggregate"

import { CurrentStamp, personOnScreen } from "@kira/kit/Stamp"
import { Task } from "@kira/tasks/Task.aggregate"
import { TaskId } from "@kira/tasks/Task.id"
import { TaskDescription, TaskTitle } from "@kira/tasks/Task.values"
import { TaskFile, TaskFiled } from "@kira/tasks/TaskFile.command"
import { KiraApps, KiraLists, KiraParts } from "../../src/Kira.apps.ts"
import { Kira, KiraInMemory } from "../../src/Kira.model.ts"
import { WorkspaceApi } from "../../src/WorkspaceApi.api.ts"
import { lists as CodeLists } from "./Code.slice.ts"
import { lists as CoreLists } from "./Core.slice.ts"
import { coreReadBy, holds, readsOf, sliceOf } from "./Slice.ts"
import { StandingFile } from "./Standing.ts"
import { lists as TasksLists } from "./Tasks.slice.ts"

/** Every slice, by the file that declares it. A new slice file is listed here (EveryAppHasASlice). */
const slices = [
	{ file: "Core.slice.ts", lists: CoreLists },
	{ file: "Tasks.slice.ts", lists: TasksLists },
	{ file: "Code.slice.ts", lists: CodeLists },
] as const

type Slice = (typeof slices)[number]

const here = import.meta.dirname

const nameOf = (slice: Slice) => slice.file.replace(/\.slice\.ts$/, "")
const namesIn = (slice: Slice): ReadonlyArray<string> => slice.lists.names
const decisionsIn = (slice: Slice): ReadonlyArray<Domain.Decision.Any> => slice.lists.decisions
const aggregatesIn = (slice: Slice): ReadonlyArray<unknown> => slice.lists.aggregates
const coreNames: ReadonlyArray<string> = CoreParts.map((part) => part.name)
const appsIn = (slice: Slice) => namesIn(slice).filter((name) => !coreNames.includes(name))

describe("EveryAppHasASlice", () => {
	it("every slice file is listed", () => {
		expect(
			readdirSync(here)
				.filter((file) => file.endsWith(".slice.ts"))
				.toSorted(),
		).toEqual(slices.map((slice) => slice.file).toSorted())
	})

	it("the core has a slice of its own, with every core type and no app", () => {
		expect(slices.map(namesIn)).toContainEqual(coreNames)
	})

	it("every app is in a slice made for it", () => {
		const missing = KiraApps.filter(
			(app) => !slices.some((slice) => appsIn(slice).length === 1 && appsIn(slice)[0] === app.name),
		).map((app) => app.name)
		expect(missing).toEqual([])
	})

	it("each slice holds only the core types its apps read", () => {
		for (const slice of slices) {
			const apps = appsIn(slice).map((name) => KiraApps.find((app) => app.name === name)!)
			if (apps.length === 0) {
				continue
			}
			const core = coreReadBy(apps).map((part) => part.name)
			expect(namesIn(slice)).toEqual([...core, ...apps.map((app) => app.name)])
			expect(namesIn(slice)).toEqual(sliceOf(apps).names)
			expect(aggregatesIn(slice)).toEqual(sliceOf(apps).aggregates)
		}
	})

	it("every slice has its verify suite, its standing file and its lock", () => {
		const files = readdirSync(here)
		for (const slice of slices) {
			const name = nameOf(slice)
			expect(files).toContain(`${name}.verify.test.ts`)
			expect(files).toContain(`${name}.standing.json`)
			expect(files).toContain(`${name}.lock.json`)
		}
	})

	it("a rule a standing file says is tested has a test of its name", () => {
		const tests = readdirSync(here, { recursive: true })
			.map(String)
			.filter((file) => file.endsWith(".test.ts"))
			.map((file) => readFileSync(`${here}/${file}`, "utf8"))
			.join("\n")
		for (const file of readdirSync(here).filter((name) => name.endsWith(".standing.json"))) {
			const standing = Schema.decodeSync(StandingFile)(readFileSync(`${here}/${file}`, "utf8"))
			for (const [rule, level] of Object.entries(standing)) {
				if (level === "tested") {
					expect(tests).toContain(`"${rule}"`)
				}
			}
		}
	})
})

/** The part that owns a record type. */
const ownerOf = (read: unknown): Part | undefined => KiraParts.find((part) => holds(part, read))

describe("DecisionsFitOneSlice", () => {
	it("every decision is in a slice that holds every record it reads", () => {
		const unfit = KiraLists.decisions.filter(
			(decision) =>
				!slices.some(
					(slice) =>
						decisionsIn(slice).includes(decision) &&
						Object.values(decision.reads).every((read) => aggregatesIn(slice).includes(read)),
				),
		)
		expect(unfit.map((decision) => decision.decisionName)).toEqual([])
	})

	it("a slice holds two apps only for a decision that reads records of both", () => {
		for (const slice of slices) {
			const apps = appsIn(slice)
			if (apps.length < 2) {
				continue
			}
			const readers = KiraApps.filter((app) => apps.includes(app.name)).flatMap((app) =>
				app.decisions.map((decision) => [
					...new Set(
						Object.values(decision.reads)
							.map(ownerOf)
							.filter((part) => part !== undefined && !CoreParts.some((core) => core === part)),
					),
				]),
			)
			expect(readers.some((owners) => owners.length >= 2)).toBe(true)
		}
	})

	it("every record a part reads belongs to a part of the model", () => {
		for (const part of KiraParts) {
			for (const read of readsOf(part)) {
				expect(KiraParts.some((owner) => holds(owner, read))).toBe(true)
			}
		}
	})
})

/** Every command a part's records and decisions take. */
const declaredBy = (part: Part): ReadonlyArray<string> => [
	...part.aggregates.flatMap((aggregate) =>
		aggregate.definition.commands.map((command) => command.tag),
	),
	...part.decisions.map((decision) => decision.command.tag),
]

/** Every part, as the Part shape: some leave out `unexposed`. */
const parts: ReadonlyArray<Part> = KiraParts

describe("EveryCommandIsListed", () => {
	it("every command of a part is exposed, or left out with a reason", () => {
		for (const part of parts) {
			const listed: ReadonlyArray<string> = part.commands
			const unexposed = part.unexposed ?? {}
			const unlisted = declaredBy(part).filter(
				(command) => !listed.includes(command) && !(command in unexposed),
			)
			expect({ part: part.name, unlisted }).toEqual({ part: part.name, unlisted: [] })
		}
	})

	it("a part lists only its own commands, each once, and says why it hides one", () => {
		for (const part of parts) {
			const declared = declaredBy(part)
			const unexposed = Object.entries(part.unexposed ?? {})
			const named = [...part.commands, ...unexposed.map(([command]) => command)]
			expect(named.filter((command) => !declared.includes(command))).toEqual([])
			expect(new Set(named).size).toBe(named.length)
			expect(unexposed.filter(([, why]) => why.trim() === "")).toEqual([])
		}
	})
})

const ada = Email.make("ada@example.com")
const taskId = TaskId.make("task-1")

describe("WholeModelBuildsAndRuns", () => {
	it("the whole model holds every part of every app", () => {
		for (const part of KiraParts) {
			for (const aggregate of part.aggregates) {
				expect(Kira.aggregates).toContain(aggregate)
			}
			for (const decision of part.decisions) {
				expect(Kira.decisions).toContain(decision)
			}
			for (const command of part.commands) {
				expect(WorkspaceApi.serves.map((served) => ("tag" in served ? served.tag : ""))).toContain(
					command,
				)
			}
		}
	})

	it.effect("the whole model builds and runs a story across the core and an app", () =>
		Story.make(Kira, { layer: KiraInMemory.pipe(Layer.provideMerge(Domain.VaultTest)) })(
			Story.provide(CurrentStamp, personOnScreen(ada)),
			Story.when(new JoinWorkspace({ email: ada, name: PersonName.plain(ada, "Ada") })),
			Story.then(
				Person.ref(ada),
				new PersonJoined({
					name: Domain.sealedInTest(PersonName, ada, "Ada"),
					stamp: personOnScreen(ada),
				}),
			),
			Story.when(
				new TaskFile({
					taskId,
					title: TaskTitle.plain(taskId, "Ship it"),
					description: TaskDescription.plain(taskId, ""),
					status: "backlog",
					priority: "none",
					assignee: ada,
					project: null,
				}),
			),
			Story.then(
				Counter.ref(TASKS),
				new NumberTaken({ from: 0, to: 1, stamp: personOnScreen(ada) }),
			),
			Story.then(
				Task.ref(taskId),
				new TaskFiled({
					counter: TASKS,
					number: 1,
					title: Domain.sealedInTest(TaskTitle, taskId, "Ship it"),
					description: Domain.sealedInTest(TaskDescription, taskId, ""),
					status: "backlog",
					priority: "none",
					assignee: ada,
					stamp: personOnScreen(ada),
				}),
			),
		).pipe(Effect.asVoid),
	)
})
