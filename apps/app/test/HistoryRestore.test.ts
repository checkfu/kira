import { person } from "@kira/board/Values"
import { readdirSync, readFileSync } from "node:fs"
import { Effect, Layer } from "effect"
import { Router } from "effect/ui"
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing"
import { assert, describe, it } from "vitest"
import { DesignPage } from "../src/design/DesignPage.ts"
import { Naming } from "../src/design/FileTitle.ts"
import { NO_STEPS, stepsAtRest } from "../src/design/Steps.ts"
import { DocBody } from "../src/doc/Body.ts"
import { IssuesPage } from "../src/IssuesPage.ts"
import { CreateMilestone } from "../src/Kira.ts"
import { closedDraft, draftAtRest, MAY_BE_FILED, writing } from "../src/NewIssue.ts"
import type { Draft } from "../src/NewIssue.ts"
import {
	closedProjectDraft,
	MAY_BE_CREATED,
	projectDraftAtRest,
	writingProject,
} from "../src/NewProject.ts"
import type { ProjectDraft } from "../src/NewProject.ts"
import { ProjectMilestones } from "../src/ProjectMilestones.ts"
import { ProjectsPage } from "../src/ProjectsPage.ts"
import { AppRoute } from "../src/routes.ts"
import { MAY_BE_PASTED, pasteAtRest, TablePage } from "../src/TablePage.ts"
import { UndoKey } from "../src/UndoKey.ts"
import { Board } from "../src/whiteboard/Board.ts"
import { Side } from "../src/whiteboard/PageState.ts"
import { WhiteboardPage } from "../src/whiteboard/WhiteboardPage.ts"
import { withOutside } from "./outside.ts"
import { BEA, world } from "./world.ts"

// Back, forward and a reload bring a screen's Model back, and none of the calls that were out.
// So a Model saved while it said "a call is on its way" would wait for ever on an answer that
// is not coming. Each such screen says what history keeps of it (`restore`), and what it keeps
// is at rest.

describe("what history brings back", () => {
	it("has no undo or redo of a design on its way", () => {
		assert.deepStrictEqual(stepsAtRest({ busy: true, redo: [4], again: [7] }), {
			busy: false,
			redo: [4],
			again: [7],
		})
		assert.deepStrictEqual(stepsAtRest(NO_STEPS), NO_STEPS)
	})

	it("opens an issue that was being filed again, saying it may be filed", () => {
		const { picker: _, error: __, ...form } = writing("todo")
		const filing: Draft = { ...form, title: "Ship it", _tag: "Saving" }
		assert.deepStrictEqual(draftAtRest(filing), {
			...writing("todo"),
			title: "Ship it",
			error: MAY_BE_FILED,
		})
		// one still being written, or closed, is as it was
		assert.deepStrictEqual(draftAtRest(writing("todo")), writing("todo"))
		assert.deepStrictEqual(draftAtRest(closedDraft), closedDraft)
	})

	it("opens a project that was being created again, saying it may be created", () => {
		const { picker: _, error: __, ...form } = writingProject()
		const creating: ProjectDraft = { ...form, title: "Launch", _tag: "Saving" }
		assert.deepStrictEqual(projectDraftAtRest(creating), {
			...writingProject(),
			title: "Launch",
			error: MAY_BE_CREATED,
		})
		assert.deepStrictEqual(projectDraftAtRest(writingProject()), writingProject())
		assert.deepStrictEqual(projectDraftAtRest(closedProjectDraft), closedProjectDraft)
	})

	it("says a paste that was on its way may be in, under the grid", () => {
		assert.deepStrictEqual(pasteAtRest({ _tag: "Sending", text: "a\tb" }), {
			_tag: "Sent",
			note: MAY_BE_PASTED,
		})
		// one still open keeps its rows as written
		assert.deepStrictEqual(pasteAtRest({ _tag: "Open", text: "a\tb" }), {
			_tag: "Open",
			text: "a\tb",
		})
		assert.deepStrictEqual(pasteAtRest({ _tag: "Shut" }), { _tag: "Shut" })
		assert.deepStrictEqual(pasteAtRest({ _tag: "Sent", note: "2 rows added" }), {
			_tag: "Sent",
			note: "2 rows added",
		})
	})
})

/** The screens whose Model holds a call on its way: each must say what history brings back. */
const IN_FLIGHT = [
	["WhiteboardPage", WhiteboardPage],
	["WhiteboardBoard", Board],
	["DocBody", DocBody],
	["DesignPage", DesignPage],
	["UndoKey", UndoKey],
	["IssuesPage", IssuesPage],
	["ProjectsPage", ProjectsPage],
	["TablePage", TablePage],
] as const

/** The names among these that leave `restore` unsaid. */
const unsaid = (
	list: ReadonlyArray<readonly [string, { readonly definition: { readonly restore?: unknown } }]>,
) => list.flatMap(([name, component]) => (component.definition.restore === undefined ? [name] : []))

describe("a screen whose Model holds a call on its way", () => {
	it("says what Back brings back", () => {
		assert.deepStrictEqual(unsaid(IN_FLIGHT), [])
	})

	it("is caught when it leaves that unsaid", () => {
		assert.deepStrictEqual(unsaid([["Planted", { definition: { restore: undefined } }]]), [
			"Planted",
		])
	})

	// what is on its way is the layout's saver's: it comes back at rest (WhiteboardSaver.test.ts)
	it("comes back to a whiteboard with nobody yet heard here, and its name shown", () => {
		const restore = WhiteboardPage.definition.restore
		if (typeof restore !== "function") {
			throw new Error("the whiteboard's page says no function for what history keeps")
		}
		const back: unknown = restore(
			{
				error: null,
				side: Side.Canvas(),
				selected: [],
				shown: null,
				here: ["bea@example.com"],
				points: [{ from: "cy@example.com", tab: 1, at: { x: 1, y: 2 } }],
				prefix: "s1",
				// a field without the caret would come back: the name is shown instead
				naming: Naming.Typing({ was: "Launch sketch" }),
			},
			{ id: "w" },
		)
		assert.deepStrictEqual(back, {
			error: null,
			side: Side.Canvas(),
			selected: [],
			shown: null,
			here: [],
			points: [],
			prefix: "s1",
			naming: Naming.Shown(),
			// nobody is followed, and nothing of one's own is yet told the others
			following: null,
			mine: { view: null, at: null, laser: false },
		})
	})

	it("starts the workspace's undo key and a whiteboard's canvas afresh", () => {
		assert.strictEqual(UndoKey.definition.restore, false)
		assert.strictEqual(Board.definition.restore, false)
	})
})

const ROOT = new URL("../src/", import.meta.url)

/** Every file of kira's own under src, as a path from it: the kit's hold no request. */
const files = (dir = ""): ReadonlyArray<string> =>
	readdirSync(new URL(dir, ROOT), { withFileTypes: true }).flatMap((entry) =>
		entry.isDirectory()
			? entry.name === "uicontext"
				? []
				: files(`${dir}${entry.name}/`)
			: entry.name.endsWith(".ts")
				? [`${dir}${entry.name}`]
				: [],
	)

/** A Model's field that says a request is out. */
const HOLDS_ONE =
	/\b(?:draft: \w*DraftSchema|writing: Writing,|asked: Asked(?:Said)?|(?:sending|saving|busy): Schema\.Boolean|sending: Schema\.NullOr\(Outcome\))/u

/** The components in a file's text whose Model says a request is out and that leave `restore` unsaid. */
const silent = (text: string) =>
	text
		.split("Html.component({")
		.slice(1)
		.map((rest) => rest.split(/\n\}\)/u)[0] ?? "")
		.filter((definition) => HOLDS_ONE.test(definition) && !/\n\trestore:/u.test(definition))
		.map((definition) => /name: "([^"]+)"/u.exec(definition)?.[1] ?? "a component with no name")

describe("a component that says in its Model that a request is out", () => {
	it("says what Back and a reload bring back, every one", () => {
		const left = files().flatMap((path) => silent(readFileSync(new URL(path, ROOT), "utf8")))
		assert.deepStrictEqual(
			left,
			[],
			`${left.join(", ")}: the request is not asked again by Back or a reload, so it would wait for ever. Give it \`restore: (model) => ({ ...model, asked: askedAtRest(model.asked) })\`, or \`restore: false\` to keep nothing.`,
		)
	})

	it("is caught when it leaves that unsaid", () => {
		const planted = (more: string) =>
			`const A = Html.component({\n\tname: "A",\n\tmodel: Schema.Struct({ asked: Asked }),\n${more}})`
		assert.deepStrictEqual(silent(planted("")), ["A"])
		assert.deepStrictEqual(silent(planted("\trestore: false,\n")), [])
	})

	it("takes a new request when its person comes back to it while the first was still out", async () => {
		const history = Router.memoryHistory("/")
		const asked: Array<string> = []
		// each is taken and never answered, as one whose page was left is
		const makes = CreateMilestone.toLayer(
			Effect.succeed(({ name }) =>
				Effect.andThen(
					Effect.sync(() => asked.push(name)),
					Effect.never,
				),
			),
		)
		const layer = () =>
			withOutside(
				Layer.mergeAll(
					world((board) =>
						board.projects.create({ id: "p1", title: "Launch" }, person(BEA, 1), "p1"),
					).layer,
					makes,
					Router.memory({ routes: AppRoute, history }),
				),
			)
		const name = HtmlLocator.label("New milestone's name")
		const add = HtmlLocator.role("button", { name: "Add" })
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(ProjectMilestones, { project: "p1", archived: false })
			const router = yield* Router.Router
			yield* page.type(name, "Beta")
			yield* page.click(add)
			// on its way: there is nothing to press again
			yield* page.expect(add).toHaveAttribute("disabled", "")
			assert.deepStrictEqual(asked, ["Beta"])
			yield* router.push(AppRoute.Projects())
		}).pipe(Effect.scoped, Effect.provide(layer()), Effect.runPromise)
		history.go(-1)
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(ProjectMilestones, { project: "p1", archived: false })
			// what was typed is there, and goes when asked for again
			yield* page.expect(name).toHaveValue("Beta")
			yield* page.click(add)
		}).pipe(Effect.scoped, Effect.provide(layer()), Effect.runPromise)
		assert.deepStrictEqual(asked, ["Beta", "Beta"])
		// an archived project offers no new milestone
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(ProjectMilestones, { project: "p1", archived: true })
			yield* page.expect(name).toBeAbsent()
			yield* page.expect(add).toBeAbsent()
		}).pipe(Effect.scoped, Effect.provide(layer()), Effect.runPromise)
	})
})

describe("a secret typed in a field", () => {
	/** Each file that draws a field for one. */
	const typing = files().flatMap((path) => {
		const text = readFileSync(new URL(path, ROOT), "utf8")
		return /type: "password"/u.test(text) ? [{ path, text }] : []
	})

	it("is kept out of history and out of the log of messages, in every file that draws the field", () => {
		assert.isAbove(typing.length, 4)
		const open = typing.flatMap(({ path, text }) =>
			/\n\trestore: false,/u.test(text) && /: Schema\.Redacted\(/u.test(text) ? [] : [path],
		)
		assert.deepStrictEqual(
			open,
			[],
			`${open.join(", ")}: a component that takes a secret says \`restore: false\`, and its messages carry what was typed as Schema.Redacted.`,
		)
	})
})
