import { assert, describe, it } from "vitest"
import {
	mentionablesOf,
	mentionedBotsOf,
	mentionRuns,
	saidIn,
	shownMentions,
	storedMentions,
	typedMentions,
} from "../src/Mentions.ts"
import { insertNamed, mentionsIn, namingAt } from "../src/ui/uicontext/components/Mention.ts"
import { personOffered } from "../src/ui/uicontext/components/MentionMenu.ts"

const ADA = { email: "ada@example.com", name: "Ada" }
const BOB = { email: "bob@example.com", name: "Bob" }
const CLAUDE = `agent_${"c".repeat(32)}`
const GONE = `agent_${"d".repeat(32)}`
const bots = [
	{ id: CLAUDE, client: "Claude", owner: ADA.email, connected: true, connectedAt: 1 },
	{ id: GONE, client: "Codex", owner: BOB.email, connected: false, connectedAt: 2 },
]
const AGAIN = `agent_${"e".repeat(32)}`
const named = [ADA, BOB, ...mentionedBotsOf([ADA, BOB], bots)]

describe("mentions", () => {
	const dees = [
		{ name: "Dee", email: "first@example.com" },
		{ name: "Dee", email: "second@example.com" },
	]

	it("sends to the second person picked even when two people have the same name", () => {
		const actors = mentionablesOf(dees, true)
		const offered = actors.map(personOffered)
		const second = offered[1] ?? assert.fail("no second person")
		const draft = insertNamed("Hi @De", 6, second.text).text
		assert.strictEqual(storedMentions(draft, mentionsIn(draft, actors)), "Hi @second@example.com ")
		assert.notStrictEqual(second.label, offered[0]?.label)
		assert.strictEqual(storedMentions("Hi @Dee", actors), "Hi @Dee")
	})

	it("keeps the recipient of a message edited after another Dee joins", () => {
		const was = "Thanks @second@example.com"
		const draft = typedMentions(was, dees, true)
		assert.strictEqual(storedMentions(draft + "!", mentionablesOf(dees, true)), was + "!")
	})

	it("distinguishes the person named here from a broadcast", () => {
		const actors = mentionablesOf([{ name: "here", email: "h@example.com" }], true)
		assert.strictEqual(storedMentions("@here", actors), "@here")
		const chosen = personOffered(actors[0] ?? assert.fail("no person"))
		assert.strictEqual(storedMentions(chosen.text, actors), "@h@example.com")
	})

	it("does not add an address to an Inbox excerpt because a bot is listed under its owner", () => {
		const actors = [ADA, { email: CLAUDE, name: "Ada", via: "Claude" }]
		assert.strictEqual(saidIn("Check with @ada@example.com", actors), "Check with @Ada")
	})

	it("does not move a former member's mention to the active member of that name on edit", () => {
		const people = [
			...dees,
			{ email: "former@example.com", name: "Bob", state: "removed" as const },
			BOB,
		]
		const stored = "Originally @former@example.com"
		const edited = typedMentions(stored, people) + " helped"
		assert.strictEqual(storedMentions(edited, mentionablesOf(people)), stored + " helped")
	})

	it("stands each bot under Bots and each person under People", () => {
		const groups = mentionablesOf(named).map((actor) => personOffered(actor).group)
		assert.deepStrictEqual(groups, ["People", "People", "Bots"])
	})

	it("offers members and connected bots, each bot with whose it is", () => {
		assert.deepStrictEqual(mentionablesOf(named), [
			{ id: ADA.email, name: "Ada", kind: "person" },
			{ id: BOB.email, name: "Bob", kind: "person" },
			{ id: CLAUDE, name: "Claude · Ada's", kind: "agent" },
		])
	})

	it("stores a typed name as the email or the bot's id, and shows it by name again", () => {
		const typed = "@Claude · Ada's can you help @Bob with this?"
		const stored = storedMentions(typed, mentionablesOf(named))
		assert.strictEqual(stored, `@${CLAUDE} can you help @${BOB.email} with this?`)
		assert.strictEqual(typedMentions(stored, named), typed)
		assert.deepStrictEqual(
			mentionRuns(stored, named).flatMap((run) => (run._tag === "Mention" ? [run.name] : [])),
			["Claude · Ada's", "Bob"],
		)
	})

	// SEEN: one person's app, connected four times, was offered four times: "… 2", "… 3", "… 4"
	it("offers a person's app connected more than once by one name, naming the latest", () => {
		const twice = [
			ADA,
			...mentionedBotsOf(
				[ADA],
				[
					{ id: AGAIN, client: "Claude", owner: ADA.email, connected: true, connectedAt: 9 },
					...bots,
				],
			),
		]
		assert.deepStrictEqual(
			mentionablesOf(twice).map((each) => [each.name, each.id]),
			[
				["Ada", ADA.email],
				["Claude · Ada's", AGAIN],
			],
		)
		assert.strictEqual(storedMentions("@Claude · Ada's", mentionablesOf(twice)), `@${AGAIN}`)
		const edited = typedMentions(`@${CLAUDE} hi`, twice) + " there"
		assert.strictEqual(storedMentions(edited, mentionablesOf(twice)), `@${CLAUDE} hi there`)
		// a mention stored of the earlier connection still reads by the name
		assert.strictEqual(shownMentions(`@${CLAUDE} hi`, twice), "@Claude · Ada's hi")
	})

	it("does not expand the name at the start of a pasted address", () => {
		const actors = mentionablesOf(named)
		const text = "Ask @Ada@elsewhere.example and @Ada.team+leads@example.com, then @Bob."
		const found = mentionsIn(text, actors)
		assert.deepStrictEqual(
			found.map(({ id }) => id),
			[BOB.email],
		)
		assert.strictEqual(
			storedMentions(text, actors),
			`Ask @Ada@elsewhere.example and @Ada.team+leads@example.com, then @${BOB.email}.`,
		)
	})

	it("leaves a bot that is no longer connected as the text it was stored as", () => {
		const stored = `@${GONE} are you there?`
		assert.deepStrictEqual(mentionRuns(stored, named), [{ _tag: "Text", text: stored }])
	})
})

describe("calling a whole channel", () => {
	it("is offered in a channel, under Everyone, and nowhere else", () => {
		assert.deepStrictEqual(mentionablesOf(named, true).slice(-2), [
			{ id: "channel", name: "channel", kind: "system" },
			{ id: "here", name: "here", kind: "system" },
		])
		assert.deepStrictEqual(mentionablesOf(named, true).slice(0, -2), mentionablesOf(named))
		assert.deepStrictEqual(
			mentionablesOf(named, true)
				.slice(-2)
				.map((actor) => personOffered(actor)),
			[
				{
					id: "channel",
					group: "Everyone",
					label: "channel",
					detail: "Every member",
					figure: { _tag: "Face", agent: false },
					text: "@channel",
				},
				{
					id: "here",
					group: "Everyone",
					label: "here",
					detail: "Talking here today",
					figure: { _tag: "Face", agent: false },
					text: "@here",
				},
			],
		)
	})

	it("does not show an address starting with channel as a broadcast", () => {
		const text = "Ask @channel+help@example.com"
		assert.deepStrictEqual(mentionRuns(text, named, true), [{ _tag: "Text", text }])
	})

	it("is stored as the word and shown as a mention, in a channel", () => {
		const stored = storedMentions("@here and @Bob: @channel", mentionablesOf(named, true))
		assert.strictEqual(stored, `@here and @${BOB.email}: @channel`)
		assert.deepStrictEqual(mentionRuns("hi @channel, @here", named, true), [
			{ _tag: "Text", text: "hi " },
			{ _tag: "Mention", name: "channel", email: "channel" },
			{ _tag: "Text", text: ", " },
			{ _tag: "Mention", name: "here", email: "here" },
		])
		// elsewhere they are words, and a longer word or an address is no call
		assert.deepStrictEqual(mentionRuns("hi @channel", named), [
			{ _tag: "Text", text: "hi @channel" },
		])
		assert.deepStrictEqual(mentionRuns("@channels a@here.example @hereafter", named, true), [
			{ _tag: "Text", text: "@channels a@here.example @hereafter" },
		])
		assert.strictEqual(typedMentions("hi @channel", named, true), "hi @channel")
	})
})

describe("a name being typed", () => {
	const names = ["Ada", "Ada Lovelace", "Check build"]
	const query = (draft: string) => namingAt(draft, null, names)?.query ?? null

	it("goes on past the space inside a name, in any case", () => {
		assert.strictEqual(query("@Check b"), "Check b")
		assert.strictEqual(query("so @check "), "check ")
		assert.strictEqual(query("@Ada Lo"), "Ada Lo")
	})

	it("ends at a space no name has, after a whole name, and on the next line", () => {
		assert.strictEqual(query("@Check this"), null)
		assert.strictEqual(query("@Ada "), null)
		assert.strictEqual(query("@Check build "), null)
		assert.strictEqual(query("@Check\nb"), null)
		assert.strictEqual(query("a@Check b"), null)
	})

	it("is replaced whole by the name picked", () => {
		assert.deepStrictEqual(insertNamed("so @Check b now", 11, "@Check build"), {
			text: "so @Check build now",
			caret: 16,
		})
	})

	it("is read back in the order the words have them", () => {
		const actors = [
			{ id: "a", name: "Ada", kind: "person" as const },
			{ id: "b", name: "Bob", kind: "person" as const },
		]
		assert.deepStrictEqual(
			mentionsIn("@Bob what did @Ada say, @Bob?", actors).map((actor) => actor.id),
			["b", "a"],
		)
	})

	// KIR-861: "Bingo · andrew's" named the same bot two ways and said whose it was to its own person
	it("names a reader's own bot by its app alone, and adds whose it is where that tells them apart", () => {
		const own = { id: CLAUDE, client: "Bingo", owner: ADA.email, connected: true, connectedAt: 1 }
		const theirs = { id: AGAIN, client: "Codex", owner: BOB.email, connected: true, connectedAt: 2 }
		const sameName = {
			id: GONE,
			client: "Bingo",
			owner: BOB.email,
			connected: true,
			connectedAt: 3,
		}
		const names = (reader: string | undefined, all: typeof bots) =>
			mentionedBotsOf([ADA, BOB], all, reader).map((each) => each.name)
		// the reader's own: the app's name; someone else's: with whose it is
		assert.deepStrictEqual(names(ADA.email, [own, theirs]), ["Codex · Bob's", "Bingo"])
		assert.deepStrictEqual(names(BOB.email, [own, theirs]), ["Codex", "Bingo · Ada's"])
		// two people's bots of one name: each says whose it is, to everyone
		assert.deepStrictEqual(names(ADA.email, [own, sameName]), ["Bingo · Bob's", "Bingo · Ada's"])
		// no reader known: as it always was
		assert.deepStrictEqual(names(undefined, [own]), ["Bingo · Ada's"])
	})
})
