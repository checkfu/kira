import {
	ACT_ADDRESS_AT,
	ACT_BODY_MOST,
	ACT_BOUNDARY_AT,
	ACT_RUN_HEADER,
	ACT_SECRET_HEADER,
	ACT_STEP_HEADER,
	filledInput,
	piecesOf,
} from "@kira/board/AutomationActWire"
import { actOf } from "@kira/board/AutomationActs"
import type { Graph } from "@kira/board/AutomationGraph"
import type { Board } from "@kira/board/Board"
import { AUTOMATION_ACT_PATH } from "@kira/board/HookSecret"
import { answering, makeDoor } from "@kira/board/Door"
import type { DoorCall } from "@kira/board/Door"
import * as Clock from "effect/Clock"
import * as Effect from "effect/Effect"
import { HttpServerRequest } from "effect/http/HttpServerRequest"
import * as HttpServerResponse from "effect/http/HttpServerResponse"
import * as Result from "effect/Result"
import type * as Schema from "effect/Schema"
import { headerOf, notFound, readDelivery, signedBy } from "./SignedDoor.ts"

type Json = typeof Schema.Json.Type

/**
 * An automation's act step, called by the agent service as the run reaches it:
 *
 *   POST /api/automation/act/<automation>      the values the step fills in, up to 4 KB
 *
 * The caller proves itself with a header, never the address: the proof is the HMAC-SHA256 of
 * "act:<automation>", keyed by a key made from the one the server holds to the agent service. It is
 * checked, in constant time, before anything else is read, and a miss is answered as not found.
 * (It names the automation alone, not a version: a run keeps the graph it started with, so a
 * version's proof still has to work for the runs that version has going.)
 *
 * What the request carries is only values. Which command, and the shape of its input, are the run's
 * own version's: the run, the step and the change key come in headers; the body is one piece for
 * each templated string of the input, framed by a boundary only Kira's graph knows
 * (AutomationActWire.ts). The pieces go back into their strings, and the whole is read strictly by
 * the command's own schema, by the door, as the version's bot acting for the run's person: its
 * gate, its holds, its record of what it changed and who for, all as for any bot call.
 *
 * The run must be this automation's, running, and not a dry one; the step an act step of its version.
 * The change key is the Idempotency-Key header, so a retry answers what the first did and acts once.
 */
export const ACT_PATH = AUTOMATION_ACT_PATH

const ID = /^[^/]{1,600}$/u
const STEP = /^[a-z][a-z0-9_]{0,39}$/u
const RUN = /^[A-Za-z0-9_.:-]{1,200}$/u

const encoder = new TextEncoder()

/** The key proofs are made with: from the one held to the agent service, so no new setting is needed. */
export const actKeyOf = (hostKey: string) =>
	Effect.promise(async () => {
		const hash = await crypto.subtle.digest("SHA-256", encoder.encode(`kira-act:${hostKey}`))
		return [...new Uint8Array(hash)].map((byte) => byte.toString(16).padStart(2, "0")).join("")
	})

/** An automation's proof, as the header carries it: "sha256=" and the HMAC-SHA256 of its id. */
export const actProofOf = (actKey: string, automation: string) =>
	Effect.promise(async () => {
		const key = await crypto.subtle.importKey(
			"raw",
			encoder.encode(actKey),
			{ name: "HMAC", hash: "SHA-256" },
			false,
			["sign"],
		)
		const sign = await crypto.subtle.sign("HMAC", key, encoder.encode(`act:${automation}`))
		return `sha256=${[...new Uint8Array(sign)].map((byte) => byte.toString(16).padStart(2, "0")).join("")}`
	})

type Node = Graph["nodes"][string]

/** A header set or a body, as the graph holds it: a record of values. */
const isRecord = (value: unknown): value is { readonly [key: string]: Json } =>
	typeof value === "object" && value !== null && !Array.isArray(value)

/** Whether a node is an act step's request, still holding its placeholders. */
const isAct = (node: Node) => node["type"] === "http" && node["url"] === ACT_ADDRESS_AT

/** Whether a node's own request, or the one a loop runs for each item, is an act step's. */
const holdsAct = (node: Node) => isAct(node) || (isRecord(node["do"]) && isAct(node["do"]))

/** Whether a graph holds an act step, on its own or in a loop. */
export const hasActs = (nodes: Graph["nodes"]) => Object.values(nodes).some(holdsAct)

/**
 * The graph with each act step's request given what it needs to reach the route: the address, the
 * proof (a header), and a boundary made now. The boundary is new each time the graph is sent.
 */
export const withActs = (
	graph: Graph,
	given: { readonly address: string; readonly proof: string; readonly boundary: string },
): Graph => {
	const filled = (node: Node): Node => {
		const body = node["body"]
		return {
			...node,
			url: given.address,
			headers: {
				...(isRecord(node["headers"]) ? node["headers"] : {}),
				[ACT_SECRET_HEADER]: given.proof,
			},
			body: typeof body === "string" ? body.replaceAll(ACT_BOUNDARY_AT, given.boundary) : body,
		}
	}
	return {
		...graph,
		nodes: Object.fromEntries(
			Object.entries(graph.nodes).map(([id, node]) => [
				id,
				isAct(node)
					? filled(node)
					: isRecord(node["do"]) && isAct(node["do"])
						? { ...node, do: filled(node["do"]) }
						: node,
			]),
		),
	}
}

/** Where the route is, from the door's address. */
export const actAddressOf = (door: string, automation: string) =>
	`${door.replace(/\/+$/u, "")}${ACT_PATH}${encodeURIComponent(automation)}`

/** A fresh boundary: 32 hex digits no value could have guessed. */
export const newBoundary = Effect.sync(() =>
	[...crypto.getRandomValues(new Uint8Array(16))]
		.map((byte) => byte.toString(16).padStart(2, "0"))
		.join(""),
)

const decoded = (part: string): string | undefined => {
	try {
		return decodeURIComponent(part)
	} catch {
		return undefined
	}
}

const json = (status: number, body: Json) =>
	HttpServerResponse.text(JSON.stringify(body), { status, contentType: "application/json" })

export const makeAutomationAct = (board: Board, actKey: string) => {
	const door = makeDoor(board, true)
	return (path: string) =>
		Effect.gen(function* () {
			const part = path.slice(ACT_PATH.length)
			const id = ID.test(part) ? decoded(part) : undefined
			const request = yield* HttpServerRequest
			const proof = headerOf(request, ACT_SECRET_HEADER)
			// the proof first: every other answer is given only to a caller that holds it
			if (
				id === undefined ||
				proof === undefined ||
				!(yield* signedBy(actKey, encoder.encode(`act:${id}`), proof))
			) {
				return notFound()
			}
			const read = yield* readDelivery(ACT_BODY_MOST)
			if ("refused" in read) {
				return read.refused
			}
			const at = yield* Clock.currentTimeMillis
			const run = headerOf(request, ACT_RUN_HEADER)
			const step = headerOf(request, ACT_STEP_HEADER)
			const key = headerOf(request, "idempotency-key")?.trim()
			if (
				run === undefined ||
				!RUN.test(run) ||
				step === undefined ||
				!STEP.test(step) ||
				key === undefined ||
				key === "" ||
				key.length > 200
			) {
				return json(400, { refused: "An action names its run and step, and carries a change key." })
			}
			if (board.automations.get(id)?.on !== true) {
				return notFound()
			}
			const acting = board.automations.actingFor(run, id, step)
			if (acting === undefined) {
				return json(409, {
					refused: "That is not a run of this automation that is going, or not an action step.",
				})
			}
			const pieces = piecesOf(new TextDecoder().decode(read.body))
			const input = pieces === undefined ? undefined : filledInput(acting.input, pieces)
			if (input === undefined) {
				return json(400, {
					refused: "What the action fills in did not arrive as the version wrote it.",
				})
			}
			const made = answering((): DoorCall => {
				const seed = [...crypto.getRandomValues(new Uint8Array(10))]
					.map((byte) => byte.toString(16).padStart(2, "0"))
					.join("")
				const admitted = board.bots.admit(acting.person, acting.bot, "mcp", at)
				return {
					// a run started from outside (a webhook, a form, a stranger's words) marks what it
					// writes as from outside, as a bot that has read outside words does: only a mark,
					// nothing is refused for it
					actor: acting.outside ? { ...admitted, outside: true } : admitted,
					inRun: run,
					link: (where) => where,
					newId: (type) => `${type}_${seed}`,
				}
			})
			if (Result.isFailure(made)) {
				return json(422, { refused: made.failure.refused, reason: made.failure.reason })
			}
			const command = actOf(acting.command)
			if (command === undefined) {
				return json(422, { refused: `${acting.command} is not something an automation can do.` })
			}
			const done = answering(() => door.act({ command, input, key }, made.success))
			if (Result.isFailure(done)) {
				// held for a person's yes: it runs when they answer, so the step says it waits and the run
				// goes on, rather than failing a step whose command may still be done
				return done.failure.refused === "NeedsApproval"
					? json(200, {
							held: true,
							done: `Waiting for a person's yes in their inbox, then it runs. ${done.failure.reason}`,
						})
					: json(422, { refused: done.failure.refused, reason: done.failure.reason })
			}
			return json(200, JSON.parse(JSON.stringify(done.success)))
		})
}
