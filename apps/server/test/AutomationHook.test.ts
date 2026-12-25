import { createHmac } from "node:crypto"
import { makeBoard } from "@kira/board/Board"
import type { Definition } from "@kira/board/Automations"
import { HOOK_OVERLAP } from "@kira/board/Automations"
import { actorOf } from "@kira/board/Bots"
import { digestOf, HOOK_SECRET_HEADER } from "@kira/board/HookSecret"
import { asking } from "@kira/board/Refused"
import { person } from "@kira/board/Values"
import { assert, describe, it } from "@effect/vitest"
import * as Effect from "effect/Effect"
import * as HttpServerRequest from "effect/http/HttpServerRequest"
import { TestClock } from "effect/testing"
import {
	AUTOMATION_HOOK_MOST,
	AUTOMATION_HOOK_PATH,
	makeAutomationHook,
} from "../src/AutomationHook.ts"
import {
	WHY_MISSING_HEADER,
	WHY_NO_KEY,
	WHY_NO_SECRET,
	WHY_SIGNATURE,
} from "../src/WebhookVerify.ts"
import { memory } from "../../../packages/board/test/sqlite.ts"

// An automation's webhook: the address is the secret. Wrong, retired or off, it is not found,
// and nothing is left behind; a good delivery starts one run, marked outside, with its body.

const ADA = "ada@example.com"
const BOT = `agent_${"c".repeat(32)}`
const MAX = `agent_${"d".repeat(32)}`
const OLD = "a".repeat(64)
const NEW = "b".repeat(64)

const hooked: Definition = {
	trigger: { kind: "webhook" },
	start: "triage",
	steps: { triage: { kind: "agent", prompt: "Triage {{trigger.body.title}}", next: null } },
	bot: BOT,
	budget: 100,
}

const setUp = () =>
	Effect.gen(function* () {
		const sql = memory()
		const board = makeBoard(sql)
		board.people.join(ADA, "Ada", person(ADA, 1))
		board.bots.connect(BOT, "Claude", person(ADA, 2))
		board.automations.create({ id: "a1", title: "Triage" }, person(ADA, 3), "a1")
		const saved = board.automations.saveDraft("a1", 0, hooked, person(ADA, 4), "d1")
		board.automations.turnOn("a1", 1, saved.digest, {}, person(ADA, 5), "on")
		board.automations.makeHook("a1", yield* digestOf(OLD), person(ADA, 6), "h1")
		const hook = makeAutomationHook(board)
		const send = (path: string, body: string, headers: Record<string, string> = {}) =>
			hook(path).pipe(
				Effect.provideService(
					HttpServerRequest.HttpServerRequest,
					HttpServerRequest.fromWeb(
						new Request(`https://kira.internal${path}`, { method: "POST", headers, body }),
					),
				),
			)
		return { board, send, sql }
	})

describe("an automation's webhook", () => {
	it.effect("takes its secret from the door's header, where the path has none", () =>
		Effect.gen(function* () {
			const { board, send } = yield* setUp()
			const to = (secret: string) =>
				send(`${AUTOMATION_HOOK_PATH}a1`, "{}", { [HOOK_SECRET_HEADER]: secret })
			assert.strictEqual((yield* send(`${AUTOMATION_HOOK_PATH}a1`, "{}")).status, 404)
			assert.strictEqual((yield* to(NEW)).status, 404)
			assert.strictEqual((yield* to(OLD)).status, 202)
			assert.lengthOf(board.automations.runs("a1"), 1)
			assert.notInclude(JSON.stringify(board.webhookSamples.of("a1")), OLD)
		}),
	)

	it.effect("starts one run for a delivery, marked outside, with what was delivered", () =>
		Effect.gen(function* () {
			const { board, send } = yield* setUp()
			const body = JSON.stringify({ title: "Card declined" })
			assert.strictEqual((yield* send(`${AUTOMATION_HOOK_PATH}a1/${OLD}`, body)).status, 202)
			// the same body again is the same delivery
			assert.strictEqual((yield* send(`${AUTOMATION_HOOK_PATH}a1/${OLD}`, body)).status, 202)
			const runs = board.automations.runs("a1")
			assert.deepStrictEqual(
				runs.map((run) => [run.cause.kind, run.outside]),
				[["webhook", true]],
			)
			assert.strictEqual(board.automations.work().start.length, 0)
			// a sender's own key makes two bodies one delivery, or one body two
			yield* send(`${AUTOMATION_HOOK_PATH}a1/${OLD}`, body, { "idempotency-key": "x1" })
			yield* send(`${AUTOMATION_HOOK_PATH}a1/${OLD}`, "{}", { "idempotency-key": "x1" })
			assert.strictEqual(board.automations.runs("a1").length, 2)
		}),
	)

	// With no key of its own, a delivery is known by what it carried. That holds for a sender's
	// retry, minutes at most; the same words much later are a new thing that happened.
	it.effect(
		"takes the same body again as news after ten minutes, and keeps the first in the list",
		() =>
			Effect.gen(function* () {
				const { board, send } = yield* setUp()
				const body = JSON.stringify({ title: "Build failed" })
				assert.strictEqual((yield* send(`${AUTOMATION_HOOK_PATH}a1/${OLD}`, body)).status, 202)
				// a retry nine minutes on is the same delivery still
				yield* TestClock.adjust("9 minutes")
				assert.strictEqual((yield* send(`${AUTOMATION_HOOK_PATH}a1/${OLD}`, body)).status, 202)
				assert.strictEqual(board.automations.runs("a1").length, 1)
				// eleven minutes after the first, it is news: a second run
				yield* TestClock.adjust("2 minutes")
				assert.strictEqual((yield* send(`${AUTOMATION_HOOK_PATH}a1/${OLD}`, body)).status, 202)
				assert.strictEqual(board.automations.runs("a1").length, 2)
				// and the first delivery is still listed, beside the second
				assert.deepStrictEqual(
					board.automations.triggers("a1").map((kept) => [kept.outcome, kept.run]),
					[
						["admitted", "a1.2"],
						["admitted", "a1.1"],
					],
				)
				// a sender's own key is the same delivery however long after, whatever it carries
				yield* send(`${AUTOMATION_HOOK_PATH}a1/${OLD}`, body, { "idempotency-key": "x1" })
				yield* TestClock.adjust("1 hour")
				yield* send(`${AUTOMATION_HOOK_PATH}a1/${OLD}`, "{}", { "idempotency-key": "x1" })
				assert.strictEqual(board.automations.runs("a1").length, 3)
			}),
	)

	it.effect(
		"answers the same for a wrong secret, an unknown automation, and a malformed path",
		() =>
			Effect.gen(function* () {
				const { board, send } = yield* setUp()
				const wrong = yield* send(`${AUTOMATION_HOOK_PATH}a1/${NEW}`, "{}")
				const unknown = yield* send(`${AUTOMATION_HOOK_PATH}a9/${OLD}`, "{}")
				const malformed = yield* send(`${AUTOMATION_HOOK_PATH}a1/not-a-secret`, "{}")
				assert.deepStrictEqual([wrong.status, unknown.status, malformed.status], [404, 404, 404])
				// nothing was kept of any of them
				assert.deepStrictEqual(board.automations.triggers("a1"), [])
				assert.deepStrictEqual(board.webhookSamples.of("a1"), [])
			}),
	)

	// the address works before the automation is turned on: the delivery is kept as a sample, and
	// a sample alone starts nothing
	it.effect("keeps a delivery to one that is off as a sample, and starts no run", () =>
		Effect.gen(function* () {
			const { board, send } = yield* setUp()
			board.automations.turnOff("a1", person(ADA, 7), "off")
			const body = JSON.stringify({ title: "Before it was on" })
			assert.strictEqual((yield* send(`${AUTOMATION_HOOK_PATH}a1/${OLD}`, body)).status, 202)
			assert.deepStrictEqual(board.automations.runs("a1"), [])
			const samples = board.webhookSamples.of("a1")
			assert.strictEqual(samples.length, 1)
			assert.strictEqual(samples[0]?.body, body)
			assert.strictEqual(samples[0]?.note, null)
			assert.deepStrictEqual(JSON.parse(samples[0]?.headers ?? "{}"), {
				"content-type": "text/plain;charset=UTF-8",
			})
		}),
	)

	it.effect("keeps the last five deliveries only", () =>
		Effect.gen(function* () {
			const { board, send } = yield* setUp()
			board.automations.turnOff("a1", person(ADA, 7), "off")
			for (const n of [1, 2, 3, 4, 5, 6]) {
				yield* send(`${AUTOMATION_HOOK_PATH}a1/${OLD}`, JSON.stringify({ n }))
			}
			const samples = board.webhookSamples.of("a1")
			assert.deepStrictEqual(
				samples.map((sample) => sample.body),
				[6, 5, 4, 3, 2].map((n) => JSON.stringify({ n })),
			)
		}),
	)

	// a trigger that asks for a signature: one that doesn't carry it is refused, and is kept as a
	// sample that says why; one that carries it starts a run as it always did
	it.effect("refuses an unsigned delivery as not signed, and takes a signed one", () =>
		Effect.gen(function* () {
			const { board, send } = yield* setUp()
			const SECRET = "kira-signing-secret"
			// the secret the trigger names is one of Ada's, so the draft has no problem at save
			board.secrets.added(
				{
					name: "SIGNING",
					site: "https://sender.example",
					header: "authorization",
					before: "Bearer ",
				},
				{ vault: "vlt_signing", credential: "crd_signing" },
				person(ADA, 6),
			)
			const saved = board.automations.saveDraft(
				"a1",
				1,
				{
					...hooked,
					trigger: {
						kind: "webhook",
						verification: { _tag: "GitHub", secretRef: "{{secrets.SIGNING}}" },
					},
				},
				person(ADA, 6),
				"d2",
			)
			board.automations.turnOn("a1", 2, saved.digest, {}, person(ADA, 7), "on2")
			board.webhookVerifySecrets.keptFor("a1", "SIGNING", SECRET)
			const body = JSON.stringify({ title: "Signed" })
			const unsigned = yield* send(`${AUTOMATION_HOOK_PATH}a1/${OLD}`, body)
			assert.strictEqual(unsigned.status, 401)
			// what it was refused for is kept with the sample of it
			assert.strictEqual(board.automations.runs("a1").length, 0)
			assert.strictEqual(board.webhookSamples.of("a1")[0]?.note, WHY_MISSING_HEADER)
			const mac = createHmac("sha256", SECRET).update(body).digest("hex")
			const signed = yield* send(`${AUTOMATION_HOOK_PATH}a1/${OLD}`, body, {
				"x-hub-signature-256": `sha256=${mac}`,
			})
			assert.strictEqual(signed.status, 202)
			assert.strictEqual(board.automations.runs("a1").length, 1)
			// the signed delivery is a sample too, with nothing to explain
			assert.strictEqual(board.webhookSamples.of("a1")[0]?.note, null)
			// no value kept for the secret: the check cannot pass, and says so
			board.webhookVerifySecrets.dropped("a1", "SIGNING")
			const unkept = yield* send(`${AUTOMATION_HOOK_PATH}a1/${OLD}`, body, {
				"x-hub-signature-256": `sha256=${mac}`,
			})
			assert.strictEqual(unkept.status, 401)
			assert.strictEqual(board.webhookSamples.of("a1")[0]?.note, WHY_NO_SECRET)
		}),
	)

	// SEEN: a delivery under a secret that makes no key was answered 500 as a fault, where 401 was
	// owed. A shared token is taken as it is sent: it proves the sender holds it and nothing more.
	it.effect(
		"takes a shared token as it is sent, and answers 401 where the secret makes no key",
		() =>
			Effect.gen(function* () {
				const { board, send } = yield* setUp()
				const tokened: Definition = {
					...hooked,
					trigger: {
						kind: "webhook",
						verification: {
							_tag: "SharedToken",
							secretRef: "{{secrets.TOKEN}}",
							header: "X-Webhook-Token",
						},
					},
				}
				// the secret the trigger names is one of Ada's, so the draft has no problem at save
				board.secrets.added(
					{ name: "TOKEN", site: "https://sender.example", header: "authorization", before: "" },
					{ vault: "vlt_t", credential: "crd_t" },
					person(ADA, 6),
				)
				// the token is kept first: a draft naming a secret nobody keeps has a problem
				board.webhookVerifySecrets.keptFor("a1", "TOKEN", "shared-token-9c1d")
				const saved = board.automations.saveDraft("a1", 1, tokened, person(ADA, 6), "d2")
				assert.deepStrictEqual(saved.problems, [])
				board.automations.turnOn("a1", 2, saved.digest, {}, person(ADA, 7), "on2")
				const body = JSON.stringify({ title: "Tokened" })
				const path = `${AUTOMATION_HOOK_PATH}a1/${OLD}`
				// another token is a mismatch, a missing one is that, and the right one is heard
				assert.strictEqual((yield* send(path, body, { "x-webhook-token": "another" })).status, 401)
				assert.strictEqual(board.webhookSamples.of("a1")[0]?.note, WHY_SIGNATURE)
				assert.strictEqual((yield* send(path, body, {})).status, 401)
				assert.strictEqual(board.webhookSamples.of("a1")[0]?.note, WHY_MISSING_HEADER)
				assert.strictEqual(
					(yield* send(path, body, { "X-Webhook-Token": "shared-token-9c1d" })).status,
					202,
				)
				assert.strictEqual(board.automations.runs("a1").length, 1)
				// a secret that decodes to no bytes makes no key: refused as one, and never a fault
				const standard: Definition = {
					...hooked,
					trigger: {
						kind: "webhook",
						verification: { _tag: "StandardWebhooks", secretRef: "{{secrets.S}}" },
					},
				}
				board.secrets.added(
					{ name: "S", site: "https://sender.example", header: "authorization", before: "" },
					{ vault: "vlt_s", credential: "crd_s" },
					person(ADA, 8),
				)
				board.webhookVerifySecrets.keptFor("a1", "S", "whsec_")
				const newer = board.automations.saveDraft("a1", 2, standard, person(ADA, 8), "d3")
				board.automations.turnOn("a1", 3, newer.digest, {}, person(ADA, 9), "on3")
				const unkeyed = yield* send(path, body, {
					"webhook-id": "msg_1",
					// fresh by the door's clock, which the test's reads as zero: the key is all that fails
					"webhook-timestamp": "0",
					"webhook-signature": "v1,AAAA",
				})
				assert.strictEqual(unkeyed.status, 401)
				assert.strictEqual(board.webhookSamples.of("a1")[0]?.note, WHY_NO_KEY)
			}),
	)

	it.effect("keeps the address before working ten minutes after a new one is made", () =>
		Effect.gen(function* () {
			const { board, send } = yield* setUp()
			yield* TestClock.setTime(1_000_000)
			board.automations.makeHook("a1", yield* digestOf(NEW), person(ADA, 1_000_000), "h2")
			assert.strictEqual((yield* send(`${AUTOMATION_HOOK_PATH}a1/${OLD}`, "1")).status, 202)
			assert.strictEqual((yield* send(`${AUTOMATION_HOOK_PATH}a1/${NEW}`, "2")).status, 202)
			yield* TestClock.setTime(1_000_000 + HOOK_OVERLAP + 1)
			assert.strictEqual((yield* send(`${AUTOMATION_HOOK_PATH}a1/${OLD}`, "3")).status, 404)
			assert.strictEqual((yield* send(`${AUTOMATION_HOOK_PATH}a1/${NEW}`, "4")).status, 202)
		}),
	)

	// the door turns a heavy delivery away by the length it says; the workspace weighs the bytes
	it.effect("refuses a delivery past the most that says it is small", () =>
		Effect.gen(function* () {
			const { board, send } = yield* setUp()
			const big = "x".repeat(AUTOMATION_HOOK_MOST + 1)
			const answer = yield* send(`${AUTOMATION_HOOK_PATH}a1/${OLD}`, big, {
				"content-length": "10",
			})
			assert.strictEqual(answer.status, 413)
			assert.deepStrictEqual(board.automations.runs("a1"), [])
		}),
	)

	it.effect("refuses a delivery past the most before reading it all", () =>
		Effect.gen(function* () {
			const { board, send } = yield* setUp()
			const big = "x".repeat(AUTOMATION_HOOK_MOST + 1)
			assert.strictEqual((yield* send(`${AUTOMATION_HOOK_PATH}a1/${OLD}`, big)).status, 413)
			assert.deepStrictEqual(board.automations.runs("a1"), [])
		}),
	)

	// a bot's watch has an address of the same shape: only the digest of its secret is kept, and what is
	// delivered is kept as words from outside, however often it is sent
	it.effect(
		"starts a bot's watch with a delivery, and answers a wrong address as it answers none",
		() =>
			Effect.gen(function* () {
				const { board, send, sql } = yield* setUp()
				const WATCH = `watch_${"1".repeat(12)}`
				board.hosted.make(
					{ id: MAX, name: "Max", emoji: "🦊", instructions: "" },
					person(ADA, 3),
					null,
				)
				board.hosted.made(MAX, { agent: "agent_host_1", vault: "vlt_1", keyDigest: "d1" }, 4)
				board.watches.add(
					{ id: WATCH, bot: MAX, prompt: "See what came.", kind: "hook" },
					person(ADA, 7),
				)
				// no address made yet: nothing to find
				assert.strictEqual(
					(yield* send(`${AUTOMATION_HOOK_PATH}${WATCH}/${OLD}`, "{}")).status,
					404,
				)
				board.watches.makeAddress(WATCH, yield* digestOf(OLD), person(ADA, 8))
				yield* TestClock.setTime(100_000)
				const body = JSON.stringify({ alert: "disk full" })
				assert.strictEqual(
					(yield* send(`${AUTOMATION_HOOK_PATH}${WATCH}/${NEW}`, body)).status,
					404,
				)
				assert.strictEqual(
					(yield* send(`${AUTOMATION_HOOK_PATH}${WATCH}/${OLD}`, body)).status,
					202,
				)
				// the same body again is the same delivery; a sender's own key names it too
				assert.strictEqual(
					(yield* send(`${AUTOMATION_HOOK_PATH}${WATCH}/${OLD}`, body)).status,
					202,
				)
				yield* send(`${AUTOMATION_HOOK_PATH}${WATCH}/${OLD}`, "{}", { "idempotency-key": "x1" })
				yield* send(`${AUTOMATION_HOOK_PATH}${WATCH}/${OLD}`, "{}", { "idempotency-key": "x1" })
				// two deliveries: the repeated body is one, and the repeated key is one
				assert.strictEqual(sql.all("SELECT id FROM bot_watch_hits").length, 2)
				assert.strictEqual(board.watches.wake(100_001).length, 1)
				const retry = yield* send(`${AUTOMATION_HOOK_PATH}${WATCH}/${OLD}`, "{}", {
					"idempotency-key": "x1",
				})
				assert.strictEqual(retry.status, 202)
				assert.strictEqual(sql.all("SELECT id FROM bot_watch_hits").length, 0)
				// a new address ends the old at once
				board.watches.makeAddress(WATCH, yield* digestOf(NEW), person(ADA, 9))
				assert.strictEqual(
					(yield* send(`${AUTOMATION_HOOK_PATH}${WATCH}/${OLD}`, body)).status,
					404,
				)
			}),
	)

	// The address is made once, at the webhook draft's first save, and only where none was: the
	// page no longer makes one just by being opened, so two viewers cannot retire each other's.
	it.effect("makes the address where none was, the once, and never where one stands", () =>
		Effect.gen(function* () {
			const { board } = yield* setUp()
			// a1 was given an address when it was set up; a2 has none yet
			board.automations.create({ id: "a2", title: "Second" }, person(ADA, 7), "a2")
			const digest = yield* digestOf(OLD)
			assert.strictEqual(
				board.automations.makeHookIfNone("a2", digest, person(ADA, 8), "h-none"),
				true,
			)
			assert.deepStrictEqual(board.automations.hookDigests("a2", 10), [digest])
			assert.strictEqual(
				board.automations.makeHookIfNone("a2", digest, person(ADA, 9), "h-none"),
				false,
			)
			assert.strictEqual(
				board.automations.makeHookIfNone("a2", yield* digestOf(NEW), person(ADA, 9), "h-none2"),
				false,
			)
			assert.deepStrictEqual(board.automations.hookDigests("a2", 10), [digest])
			// one that stands is left alone
			assert.strictEqual(
				board.automations.makeHookIfNone("a1", yield* digestOf(NEW), person(ADA, 9), "h-none3"),
				false,
			)
			// a bot makes none, where none was: the person who turns it on makes one
			board.automations.create({ id: "a3", title: "Third" }, person(ADA, 9), "a3")
			const bot = actorOf(ADA, BOT, "mcp", 10)
			// (flipped: an address made would be the failure of this effect)
			const refusal = yield* Effect.flip(
				asking(() => board.automations.makeHookIfNone("a3", digest, bot, "h-bot")),
			)
			assert.strictEqual(refusal.tag, "PeopleOnly")
			// and where an address stands, a bot asking makes none and says none
			assert.strictEqual(board.automations.makeHookIfNone("a1", digest, bot, "h-bot2"), false)
		}),
	)

	// A sample is checked by the newest version's check, the one the person is testing; a run by
	// the live version's, so a new secret heard well is not refused once it is turned on.
	it.effect("checks a sample by the draft's check and a run by the live one", () =>
		Effect.gen(function* () {
			const { board, send } = yield* setUp()
			const OLD_SECRET = "the-secret-it-was-turned-on-with"
			const NEW_SECRET = "the-secret-the-draft-asks-for-now"
			board.secrets.added(
				{ name: "SIGNING", site: "https://sender.example", header: "authorization", before: "" },
				{ vault: "vlt_s", credential: "crd_s" },
				person(ADA, 6),
			)
			const checked: Definition = {
				...hooked,
				trigger: {
					kind: "webhook",
					verification: { _tag: "GitHub", secretRef: "{{secrets.SIGNING}}" },
				},
			}
			const saved = board.automations.saveDraft("a1", 1, checked, person(ADA, 6), "d2")
			board.automations.turnOn("a1", 2, saved.digest, {}, person(ADA, 7), "on2")
			board.webhookVerifySecrets.keptFor("a1", "SIGNING", OLD_SECRET)
			const body = JSON.stringify({ title: "Turned on" })
			const signFor = (secret: string) => ({
				"x-hub-signature-256": `sha256=${createHmac("sha256", secret).update(body).digest("hex")}`,
			})
			// on, the live version's secret decides the run: the new one does not open it yet
			assert.strictEqual(
				(yield* send(`${AUTOMATION_HOOK_PATH}a1/${OLD}`, body, signFor(NEW_SECRET))).status,
				401,
			)
			assert.strictEqual(board.automations.runs("a1").length, 0)
			assert.strictEqual(board.webhookSamples.of("a1")[0]?.note, WHY_SIGNATURE)
			// turned off, the draft's check decides what the sample says: the new secret is heard
			board.automations.turnOff("a1", person(ADA, 8), "off")
			const newer = board.automations.saveDraft("a1", 2, checked, person(ADA, 8), "d3")
			assert.strictEqual(newer.to, 3)
			board.webhookVerifySecrets.keptFor("a1", "SIGNING", NEW_SECRET)
			assert.strictEqual(
				(yield* send(`${AUTOMATION_HOOK_PATH}a1/${OLD}`, body, signFor(NEW_SECRET))).status,
				202,
			)
			assert.deepStrictEqual(board.automations.runs("a1"), [])
			assert.strictEqual(board.webhookSamples.of("a1")[0]?.note, null)
			// and one the draft's check refuses says so
			const older = board.webhookSamples.of("a1").length
			assert.strictEqual(
				(yield* send(`${AUTOMATION_HOOK_PATH}a1/${OLD}`, body, signFor(OLD_SECRET))).status,
				401,
			)
			assert.strictEqual(board.webhookSamples.of("a1").length, older + 1)
			assert.strictEqual(board.webhookSamples.of("a1")[0]?.note, WHY_SIGNATURE)
			// turned on again, the newest version is the live one: its secret now starts the run
			board.automations.turnOn("a1", 3, newer.digest, {}, person(ADA, 9), "on3")
			assert.strictEqual(
				(yield* send(`${AUTOMATION_HOOK_PATH}a1/${OLD}`, body, signFor(NEW_SECRET))).status,
				202,
			)
			assert.strictEqual(board.automations.runs("a1").length, 1)
		}),
	)

	// A sender's retry names the delivery it repeats, where its scheme carries one: one run, one
	// sample, however many times the delivery is sent.
	it.effect("takes a delivery again by what its scheme signs as the same one", () =>
		Effect.gen(function* () {
			const { board, send } = yield* setUp()
			const SECRET = "kira-signing-secret"
			board.secrets.added(
				{ name: "SIGNING", site: "https://sender.example", header: "authorization", before: "" },
				{ vault: "vlt_s", credential: "crd_s" },
				person(ADA, 6),
			)
			const saved = board.automations.saveDraft(
				"a1",
				1,
				{
					...hooked,
					trigger: {
						kind: "webhook",
						verification: { _tag: "GitHub", secretRef: "{{secrets.SIGNING}}" },
					},
				},
				person(ADA, 6),
				"d2",
			)
			board.automations.turnOn("a1", 2, saved.digest, {}, person(ADA, 7), "on2")
			board.webhookVerifySecrets.keptFor("a1", "SIGNING", SECRET)
			const sign = (body: string) => ({
				"x-hub-signature-256": `sha256=${createHmac("sha256", SECRET).update(body).digest("hex")}`,
			})
			// the reference code host signs the body and nothing else: the X-GitHub-Delivery header
			// beside it is anyone's to change, so a delivery is known by what is signed
			const first = JSON.stringify({ n: 1 })
			const second = JSON.stringify({ n: 2 })
			yield* send(`${AUTOMATION_HOOK_PATH}a1/${OLD}`, first, {
				...sign(first),
				"x-github-delivery": "d-1",
			})
			// a retry of the same body is the one delivery, whatever id it claims this time
			yield* send(`${AUTOMATION_HOOK_PATH}a1/${OLD}`, first, {
				...sign(first),
				"x-github-delivery": "d-2",
			})
			assert.strictEqual(board.automations.runs("a1").length, 1)
			// other signed words under an id seen before are another delivery
			yield* send(`${AUTOMATION_HOOK_PATH}a1/${OLD}`, second, {
				...sign(second),
				"x-github-delivery": "d-1",
			})
			assert.strictEqual(board.automations.runs("a1").length, 2)
		}),
	)

	it.effect("keeps a sender's address of origin and its check's header out of a sample", () =>
		Effect.gen(function* () {
			const { board, send } = yield* setUp()
			const SECRET = "kira-signing-secret"
			board.secrets.added(
				{ name: "SIGNING", site: "https://sender.example", header: "authorization", before: "" },
				{ vault: "vlt_s", credential: "crd_s" },
				person(ADA, 6),
			)
			const saved = board.automations.saveDraft(
				"a1",
				1,
				{
					...hooked,
					trigger: {
						kind: "webhook",
						verification: {
							_tag: "Header",
							secretRef: "{{secrets.SIGNING}}",
							header: "X-Kira-Sign",
							algorithm: "sha256",
						},
					},
				},
				person(ADA, 6),
				"d2",
			)
			board.automations.turnOn("a1", 2, saved.digest, {}, person(ADA, 7), "on2")
			board.webhookVerifySecrets.keptFor("a1", "SIGNING", SECRET)
			const body = JSON.stringify({ title: "Where from" })
			const mac = createHmac("sha256", SECRET).update(body).digest("hex")
			const answer = yield* send(`${AUTOMATION_HOOK_PATH}a1/${OLD}`, body, {
				"x-kira-sign": mac,
				"x-forwarded-for": "203.0.113.7",
				"real-ip": "203.0.113.8",
				// what Cloudflare adds to every request it carries: where the sender stands
				"cf-connecting-ip": "203.0.113.9",
				"cf-connecting-ipv6": "2001:db8::9",
				"cf-ipcountry": "NL",
				"cf-ray": "8a1b2c3d4e5f-AMS",
				"x-said": "kept",
			})
			assert.strictEqual(answer.status, 202)
			assert.deepStrictEqual(JSON.parse(board.webhookSamples.of("a1")[0]?.headers ?? "{}"), {
				"x-said": "kept",
				"content-type": "text/plain;charset=UTF-8",
			})
		}),
	)
})
