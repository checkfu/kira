import { makeBoard } from "@kira/board/Board"
import type { Definition } from "@kira/board/Automations"
import { HOOK_OVERLAP } from "@kira/board/Automations"
import {
	AUTOMATION_HOOK_MOST,
	digestOf,
	MAIL_ADDRESS,
	mailAddressWith,
	mailSecretIn,
} from "@kira/board/HookSecret"
import { person } from "@kira/board/Values"
import { assert, describe, it } from "@effect/vitest"
import * as Effect from "effect/Effect"
import { TestClock } from "effect/testing"
import { makeAutomationMail, NO_SUCH_ADDRESS, TOO_LONG } from "../src/AutomationMail.ts"
import { mailOf } from "../src/MailRead.ts"
import { memory } from "../../../packages/board/test/sqlite.ts"

// An email to an automation: its address is the secret. A wrong, retired or off one is sent back and
// leaves nothing; a good one starts one run marked outside, however many times it is delivered.

const ADA = "ada@example.com"
const BOT = `agent_${"c".repeat(32)}`
const SECRET = "a".repeat(32)
const TO = `kira+${SECRET}@example.com`

const started = (trigger: Definition["trigger"]): Definition => ({
	trigger,
	start: "triage",
	steps: { triage: { kind: "agent", prompt: "Triage {{trigger.body.subject}}", next: null } },
	bot: BOT,
	budget: 100,
})

const setUp = (trigger: Definition["trigger"] = { kind: "email" }) =>
	Effect.gen(function* () {
		const board = makeBoard(memory())
		board.people.join(ADA, "Ada", person(ADA, 1))
		board.bots.connect(BOT, "Claude", person(ADA, 2))
		board.automations.create({ id: "a1", title: "Triage" }, person(ADA, 3), "a1")
		const saved = board.automations.saveDraft("a1", 0, started(trigger), person(ADA, 4), "d1")
		board.automations.turnOn("a1", 1, saved.digest, {}, person(ADA, 5), "on")
		board.automations.makeHook("a1", yield* digestOf(SECRET), person(ADA, 6), "h1")
		const take = makeAutomationMail(board)
		const send = (raw: string, to = TO) =>
			Effect.flatMap(mailOf(to, new TextEncoder().encode(raw)), take)
		return { board, send }
	})

const message = (id: string | null, text = "The card was declined.") =>
	[
		"From: =?utf-8?Q?Zo=C3=AB?= <zoe@example.net>",
		`To: ${TO}`,
		"Subject: =?utf-8?B?Q2FyZCBkZWNsaW5lZCDinIk=?=",
		...(id === null ? [] : [`Message-ID: <${id}@example.net>`]),
		"MIME-Version: 1.0",
		'Content-Type: multipart/mixed; boundary="b1"',
		"",
		"--b1",
		"Content-Type: text/plain; charset=utf-8",
		"",
		text,
		"--b1",
		"Content-Type: application/pdf",
		'Content-Disposition: attachment; filename="receipt.pdf"',
		"Content-Transfer-Encoding: base64",
		"",
		"SECRETFILE",
		"--b1--",
		"",
	].join("\r\n")

describe("an email to an automation", () => {
	it.effect("starts one run marked outside, with its words; sent again it starts none", () =>
		Effect.gen(function* () {
			const { board, send } = yield* setUp()
			assert.deepStrictEqual(yield* send(message("m1")), { _tag: "Taken" })
			const [run, ...more] = board.automations.runs("a1")
			assert.isEmpty(more)
			assert.isTrue(run?.outside)
			assert.deepStrictEqual(run?.cause, { kind: "email" })
			const { started } = board.automations.runRead(run?.id ?? "")
			assert.deepStrictEqual(started.kind === "input" ? JSON.parse(started.words) : started, {
				from: "zoe@example.net",
				name: "Zoë",
				subject: "Card declined ✉",
				text: "The card was declined.",
				attachments: ["receipt.pdf"],
			})
			// the same message, in capitals as some mail programs send an address on, much later
			yield* TestClock.adjust("2 hours")
			assert.deepStrictEqual(yield* send(message("m1"), TO.toUpperCase()), { _tag: "Taken" })
			assert.lengthOf(board.automations.runs("a1"), 1)
			// the same words in another message are a new thing that happened
			assert.deepStrictEqual(yield* send(message("m2")), { _tag: "Taken" })
			assert.lengthOf(board.automations.runs("a1"), 2)
		}),
	)

	it.effect("with no Message-ID, the same email within ten minutes starts one run", () =>
		Effect.gen(function* () {
			const { board, send } = yield* setUp()
			yield* send(message(null))
			yield* send(message(null))
			assert.lengthOf(board.automations.runs("a1"), 1)
		}),
	)

	it.effect("sends back a wrong, retired or off address the same, and leaves nothing", () =>
		Effect.gen(function* () {
			const { board, send } = yield* setUp()
			for (const to of [
				`kira+${"b".repeat(32)}@example.com`,
				"kira@example.com",
				`kira+${"a".repeat(64)}@example.com`,
			]) {
				assert.deepStrictEqual(yield* send(message("m1"), to), NO_SUCH_ADDRESS)
			}
			board.automations.makeHook("a1", yield* digestOf("c".repeat(32)), person(ADA, 7), "h2")
			// the one before still works for a while, then not
			assert.deepStrictEqual(yield* send(message("m2")), { _tag: "Taken" })
			yield* TestClock.adjust(HOOK_OVERLAP + 10)
			assert.deepStrictEqual(yield* send(message("m3")), NO_SUCH_ADDRESS)
			board.automations.turnOff("a1", person(ADA, 8), "off")
			const now = `kira+${"c".repeat(32)}@example.com`
			assert.deepStrictEqual(yield* send(message("m4"), now), NO_SUCH_ADDRESS)
			assert.lengthOf(board.automations.runs("a1"), 1)
		}),
	)

	it.effect("is not for an automation started by something else, and not over its size", () =>
		Effect.gen(function* () {
			const hooked = yield* setUp({ kind: "webhook" })
			assert.deepStrictEqual(yield* hooked.send(message("m1")), NO_SUCH_ADDRESS)
			assert.isEmpty(hooked.board.automations.runs("a1"))
			const { board, send } = yield* setUp()
			assert.deepStrictEqual(yield* send(message("m1", "x".repeat(AUTOMATION_HOOK_MOST))), TOO_LONG)
			assert.isEmpty(board.automations.runs("a1"))
		}),
	)

	it("puts the secret after a + in the workspace's address, and reads it back", () => {
		const address = mailAddressWith("kira@example.com", SECRET)
		assert.strictEqual(address, TO)
		assert.strictEqual(mailSecretIn(address), SECRET)
		assert.strictEqual(mailSecretIn("kira@example.com"), undefined)
		for (const [given, right] of [
			["", true],
			["kira@example.com", true],
			["example.com", false],
			["kira+x@example.com", false],
		] as const) {
			assert.strictEqual(MAIL_ADDRESS.test(given), right, given)
		}
	})

	it.effect("reads the words of one that came only as a page", () =>
		Effect.gen(function* () {
			const mail = yield* mailOf(
				TO,
				new TextEncoder().encode(
					"From: zoe@example.net\r\nSubject: Hi\r\nContent-Type: text/html\r\n\r\n<style>p{}</style><p>One &amp; two</p><p>a &lt; b</p>\r\n",
				),
			)
			assert.strictEqual(mail.words.text, "One & two\na < b")
			assert.strictEqual(mail.id, null)
		}),
	)

	it.effect("reads a page of a million letters made to be slow at once", () =>
		Effect.gen(function* () {
			const page = (words: string) =>
				mailOf(
					TO,
					new TextEncoder().encode(
						`From: zoe@example.net\r\nSubject: Hi\r\nContent-Type: text/html\r\n\r\n${words}`,
					),
				)
			const from = performance.now()
			const open = yield* page(`<p>One</p>${"<style>".repeat(150_000)}`)
			const tags = yield* page(`<p>One</p>${"<br ".repeat(250_000)}`)
			assert.strictEqual(open.words.text, "One")
			assert.isTrue(tags.words.text.startsWith("One\n<br <br"))
			assert.isBelow(performance.now() - from, 2000)
		}),
	)
})
