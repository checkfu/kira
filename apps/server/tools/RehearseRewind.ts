// KIR-539's rehearsal, as one script: "deploy, change data, rewind, data is back". It is run by whoever
// deployed a throwaway stage (see rehearse-rewind.ts for how); it deploys and destroys nothing, and
// prints each step as PASS or FAIL. Everything it touches is made here, under its own titles.
//
//   1  seed       three issues and a doc, through the stage's MCP door
//   2  moment     a moment after the seed, taken from the stage's own clock
//   3  change     rename one issue, archive another, file a new one; rename the doc, make a second doc
//   4  rewind     the CLI's own step, to that moment; the stage notes the bookmark that undoes it
//   5  back       the renamed, the archived, the new: all as they were at the moment
//   6  forward    the same step, to the undo bookmark read from the bucket
//   7  later      the changes made after the moment are all there again
//   8  upgrade    whether a bookmark noted before a table step is in the bucket (told, never failed)
import { Data, Predicate, Schema } from "effect"
import { BOOKMARK_PREFIX } from "../src/Recovery.ts"
import { rewind } from "./RewindStep.ts"
import type { RewindWorld } from "./RewindStep.ts"

/** An object of the JSON the door speaks. */
export type Fields = Readonly<Record<string, Schema.Json>>
const Fields = Schema.Record(Schema.String, Schema.Json)

/** What a tool call answered: whether it was done, and what it said. */
export interface Answer {
	readonly ok: boolean
	readonly text: string
}

/** What the rehearsal needs of the world, so a test can stand in for it. */
export interface RehearsalWorld extends RewindWorld {
	/** One call of the stage's MCP door as its signed-in caller. */
	readonly call: (tool: "act" | "get", args: Fields) => Promise<Answer>
	readonly read: (key: string) => Promise<string>
	readonly keys: (prefix: string) => Promise<ReadonlyArray<string>>
	readonly now: () => number
}

/** Only a stage made for a rewind may be rehearsed on: `rewind539`, or what the rehearsal workflow makes of it. */
export const STAGE = /^(?:rehearsal_)?rewind[a-z0-9]{0,20}$/u

/** The words a resource of that stage carries in its name. */
export const slugOf = (stage: string) => stage.replaceAll("_", "-")

/** Why this door and bucket are not that stage's, or nothing when they are. */
export const refusalFor = (args: {
	readonly stage: string
	readonly door: string
	readonly bucket: string
}): string | undefined => {
	if (!STAGE.test(args.stage)) {
		return `Stage "${args.stage}" is not one to rehearse on: its name is rewind and letters or digits, or rehearsal_rewind… .`
	}
	const slug = slugOf(args.stage)
	// Alchemy names resources <stack>-<resource>-<stage>-<hash>. Match the entire stage.
	const doorName = new RegExp(`^kira-door-${slug}-[a-z0-9]+$`, "u")
	const bucketName = new RegExp(`^(?:kira-files|[a-z0-9]+)-${slug}-[a-z0-9]+$`, "u")
	const host = (() => {
		try {
			return new URL(args.door).hostname
		} catch {
			return ""
		}
	})()
	if (!doorName.test(host.split(".")[0] ?? "")) {
		return `The door ${host === "" ? args.door : host} does not name stage ${args.stage}.`
	}
	return bucketName.test(args.bucket)
		? undefined
		: `The bucket ${args.bucket} does not name stage ${args.stage}.`
}

const objectOf = (value: unknown): Fields | undefined =>
	Schema.is(Fields)(value) ? value : undefined

const parsed = (text: string) => {
	try {
		return objectOf(JSON.parse(text))
	} catch {
		return undefined
	}
}

/** A thing the door told of (an issue, a doc), as the answer holds it: itself, or under its own name. */
const thingIn = (text: string): Fields | undefined => {
	const answer = parsed(text)
	return objectOf(answer?.["issue"]) ?? objectOf(answer?.["doc"]) ?? answer
}

const fieldOf = (text: string, name: string): string | boolean | undefined => {
	const value = thingIn(text)?.[name]
	return typeof value === "string" || typeof value === "boolean" ? value : undefined
}

/** A refusal answers `{ refused, reason }`; anything else that came back whole is done. */
const doneWith = (answer: Answer) => answer.ok && parsed(answer.text)?.["refused"] === undefined

/** Where each of this rehearsal's things stands, as the stage tells it. */
interface Seen {
	readonly title: string
	readonly archived: boolean
}

const THINGS = {
	issues: ["Rewind rehearsal A", "Rewind rehearsal B", "Rewind rehearsal C"],
	changed: "Rewind rehearsal A, changed",
	after: "Rewind rehearsal D, filed after",
	doc: "Rewind rehearsal doc",
	docChanged: "Rewind rehearsal doc, changed",
	docAfter: "Rewind rehearsal doc 2, made after",
} as const

/** How long the stage is given between a seed, the moment, and the changes: its clock is its own. */
const APART = 4000
const READY_TRIES = 20
const READY_EVERY = 3000

/** The ids and keys the stage gave the things made here. */
interface Made {
	readonly keys: ReadonlyArray<string>
	readonly doc: string
	readonly at: number
	readonly after?: string
	readonly docAfter?: string
}

/** A step that did not come out as it should, and why. */
/** The note the stage left of where the undo bookmark is, from what the rewind said. */
const noteIn = (lines: ReadonlyArray<string>) =>
	lines.join("\n").match(new RegExp(String.raw`${BOOKMARK_PREFIX}\d+-before-rewind\.txt`, "u"))?.[0]

class Failed extends Data.TaggedError("Failed")<{ readonly message: string }> {}

const whyOf = (error: unknown) =>
	Predicate.isTagged(error, "Failed") &&
	Predicate.hasProperty(error, "message") &&
	typeof error.message === "string"
		? error.message
		: "it threw"

const fail = (why: string): never => {
	throw new Failed({ message: why })
}

/** Runs the rehearsal; answers whether every step passed. */
export const rehearse = async (world: RehearsalWorld): Promise<boolean> => {
	const say = world.say
	const act = async (command: string, input: Fields) => {
		const answer = await world.call("act", { command, input })
		return doneWith(answer)
			? answer.text
			: fail(`${command} was not done: ${answer.text.slice(0, 200)}`)
	}
	const seen = async (tool: "issue" | "doc", id: string): Promise<Seen | undefined> => {
		const answer = await world.call("get", { [tool]: id })
		const result = parsed(answer.text)
		const refused = result?.["refused"]
		// The door can mark NotFound as an MCP tool error.
		if (refused === "NotFound") {
			return undefined
		}
		const thing = objectOf(result?.[tool]) ?? result
		const title = thing?.["title"]
		if (!answer.ok || refused !== undefined || typeof title !== "string") {
			return fail(`Could not verify ${tool} ${id}. Expected the record or NotFound.`)
		}
		return { title, archived: thing?.["archived"] === true }
	}
	const expect = async (
		tool: "issue" | "doc",
		id: string,
		want: Seen | undefined,
		what: string,
	): Promise<void> => {
		const got = await seen(tool, id)
		if (got?.title !== want?.title || got?.archived !== want?.archived) {
			fail(
				`${what}: wanted ${JSON.stringify(want ?? "none")}, found ${JSON.stringify(got ?? "none")}`,
			)
		}
	}
	/** The stage answers again once its object is back: asked a few times, a few seconds apart. */
	const ready = async (key: string) => {
		for (let tried = 0; tried < READY_TRIES; tried += 1) {
			if ((await world.call("get", { issue: key }).catch(() => undefined))?.ok === true) {
				return
			}
			await world.pause(READY_EVERY)
		}
		fail("the stage did not answer again")
	}
	/** The rewind step itself, as the CLI runs it, and what it said. */
	const rewound = async (ask: Parameters<typeof rewind>[0]) => {
		const lines: Array<string> = []
		const done = await rewind(ask, {
			...world,
			say: (line) => {
				lines.push(line)
				say(`      ${line}`)
			},
		})
		return done ? lines : fail("the rewind was not done")
	}

	let made: Made | undefined
	let note = ""
	let passed = true
	const step = async (name: string, work: () => Promise<void>) => {
		if (!passed) {
			return
		}
		try {
			await work()
			say(`PASS  ${name}`)
		} catch (error) {
			passed = false
			say(`FAIL  ${name}: ${whyOf(error)}`)
		}
	}
	const kept = () => made ?? fail("nothing was seeded")

	await step("1 seed: three issues and a doc", async () => {
		const keys: Array<string> = []
		for (const title of THINGS.issues) {
			const key = fieldOf(await act("IssueFile", { title }), "key")
			keys.push(typeof key === "string" ? key : fail("an issue was filed without a key"))
		}
		const docText = await act("DocCreate", { title: THINGS.doc, markdown: "Kept from before." })
		const doc = fieldOf(docText, "id")
		const stamped = Date.parse(String(fieldOf(docText, "updatedAt")))
		// the stage's own clock, a moment after its last write: a skew between here and there is no matter
		await world.pause(APART)
		made = {
			keys,
			doc: typeof doc === "string" ? doc : fail("the doc was made without an id"),
			at: Number.isFinite(stamped) ? stamped + APART / 2 : world.now() - APART,
		}
	})
	await step("2 moment: after the seed, before every change", async () => {
		const { at } = kept()
		if (at >= world.now()) {
			fail(`the moment ${at} is not in the past`)
		}
		await world.pause(APART)
	})
	await step("3 change: rename, archive, file, rename the doc, make a doc", async () => {
		const [first = "", second = ""] = kept().keys
		await act("IssueRename", { issue: first, title: THINGS.changed })
		await act("IssueArchive", { issue: second })
		const filed = fieldOf(await act("IssueFile", { title: THINGS.after }), "key")
		await act("DocRename", { doc: kept().doc, title: THINGS.docChanged })
		const second2 = fieldOf(
			await act("DocCreate", { title: THINGS.docAfter, markdown: "Made after." }),
			"id",
		)
		made = {
			...kept(),
			after: typeof filed === "string" ? filed : fail("the new issue has no key"),
			docAfter: typeof second2 === "string" ? second2 : fail("the new doc has no id"),
		}
		const m = kept()
		await expect("issue", m.keys[0] ?? "", { title: THINGS.changed, archived: false }, "renamed")
		await expect("issue", m.keys[1] ?? "", { title: THINGS.issues[1], archived: true }, "archived")
		await expect("issue", m.after ?? "", { title: THINGS.after, archived: false }, "filed after")
		await expect("doc", m.doc, { title: THINGS.docChanged, archived: false }, "doc renamed")
	})
	await step("4 rewind to the moment, as the CLI does", async () => {
		note =
			noteIn(await rewound({ at: kept().at })) ??
			fail("the rewind did not say where the undo bookmark is")
		await ready(kept().keys[0] ?? "")
	})
	await step("5 back: every change gone, every earlier thing as it was", async () => {
		const m = kept()
		await expect("issue", m.keys[0] ?? "", { title: THINGS.issues[0], archived: false }, "renamed")
		await expect("issue", m.keys[1] ?? "", { title: THINGS.issues[1], archived: false }, "archived")
		await expect(
			"issue",
			m.keys[2] ?? "",
			{ title: THINGS.issues[2], archived: false },
			"untouched",
		)
		await expect("issue", m.after ?? "", undefined, "filed after")
		await expect("doc", m.doc, { title: THINGS.doc, archived: false }, "doc renamed")
		await expect("doc", m.docAfter ?? "", undefined, "doc made after")
	})
	await step("6 forward: the undo bookmark from the bucket", async () => {
		const bookmark = await world.read(note)
		if (bookmark === "") {
			fail(`${note} is empty`)
		}
		await rewound({ bookmark })
		await ready(kept().keys[0] ?? "")
	})
	await step("7 later: every change made after the moment is back", async () => {
		const m = kept()
		await expect("issue", m.keys[0] ?? "", { title: THINGS.changed, archived: false }, "renamed")
		await expect("issue", m.keys[1] ?? "", { title: THINGS.issues[1], archived: true }, "archived")
		await expect(
			"issue",
			m.keys[2] ?? "",
			{ title: THINGS.issues[2], archived: false },
			"untouched",
		)
		await expect("issue", m.after ?? "", { title: THINGS.after, archived: false }, "filed after")
		await expect("doc", m.doc, { title: THINGS.docChanged, archived: false }, "doc renamed")
		await expect(
			"doc",
			m.docAfter ?? "",
			{ title: THINGS.docAfter, archived: false },
			"doc made after",
		)
	})
	if (passed) {
		const noted = (await world.keys(BOOKMARK_PREFIX)).filter((key) => key.includes("-before-step-"))
		say(
			noted.length > 0
				? `NOTE  8 upgrade: ${noted.length} bookmark(s) noted before a table step: ${noted.join(", ")}`
				: "NOTE  8 upgrade: none noted. One is noted only when a deploy has a table step to run: deploy an older main first, then this one, and run this step again with --upgrade-only.",
		)
	}
	say(passed ? "PASS  all steps" : "FAIL  the rehearsal stopped at the step above")
	return passed
}

/** Only step 8, for a deploy that had a table step. Answers whether a bookmark is there. */
export const upgradeNoted = async (world: RehearsalWorld): Promise<boolean> => {
	const noted = (await world.keys(BOOKMARK_PREFIX)).filter((key) => key.includes("-before-step-"))
	world.say(
		noted.length > 0
			? `PASS  8 upgrade: ${noted.length} bookmark(s) noted before a table step: ${noted.join(", ")}`
			: "FAIL  8 upgrade: no bookmark noted before a table step",
	)
	return noted.length > 0
}
