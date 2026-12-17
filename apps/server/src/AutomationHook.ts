import type { Delivery } from "@kira/board/Automations"
import type { Board } from "@kira/board/Board"
import { NO_SIGNATURE_CHECK } from "@kira/board/AutomationDefinition"
import {
	AUTOMATION_HOOK_MOST,
	AUTOMATION_HOOK_PATH,
	digestOf,
	sameDigest,
	WATCH_DELIVERY_MOST,
} from "@kira/board/HookSecret"
import { secretsIn } from "@kira/board/SecretRefs"
import * as Clock from "effect/Clock"
import * as Effect from "effect/Effect"
import type { HttpServerRequest } from "effect/http/HttpServerRequest"
import { answer, headerOf, notFound, readDelivery } from "./SignedDoor.ts"
import { signedDelivery } from "./WebhookVerify.ts"

/**
 * An automation's webhook:
 *
 *   POST /api/hooks/automation/<automation>/<secret>     anything, up to 256 KB
 *
 * The address is the secret: its digest is compared with the automation's kept ones in constant
 * time, before the body is read. An address that is wrong, retired more than ten minutes ago, or
 * whose automation is off is answered the same, as not found, and leaves nothing behind. A good
 * one starts a run marked outside, keyed by the sender's Idempotency-Key, or by the body's digest
 * when it sends none, so the same delivery twice starts one run. A key holds for as long as
 * triggers are kept; a body alone only for the ten minutes a sender might retry in, so the same
 * body later starts a run again.
 */
/*
 * This door keeps its own path matching, where the other route files use HttpRouter (SRV-7): it takes
 * calls from anyone on the web, and the secret is part of the path, so the address is compared by its
 * digest in constant time before anything else is read, and every wrong address is answered alike. A
 * router would answer a path that is not a route differently from one that is a wrong secret, and
 * would decode and match path parts before that check. It is left as it is on purpose.
 */
export { AUTOMATION_HOOK_PATH }

export { AUTOMATION_HOOK_MOST }

const SHAPE = /^([^/]{1,600})\/([0-9a-f]{64})$/u

/** A path part as it was before it was encoded; undefined for one that was never encoded right. */
const decoded = (part: string): string | undefined => {
	try {
		return decodeURIComponent(part)
	} catch {
		return undefined
	}
}

export const makeAutomationHook = (board: Board) => (path: string) =>
	Effect.gen(function* () {
		const parts = SHAPE.exec(path.slice(AUTOMATION_HOOK_PATH.length))
		const id = parts?.[1] === undefined ? undefined : decoded(parts[1])
		const secret = parts?.[2]
		if (id === undefined || secret === undefined) {
			return notFound()
		}
		const at = yield* Clock.currentTimeMillis
		const given = yield* digestOf(secret)
		// a bot's watch has an address of this shape, with its own id: its delivery is small, kept as
		// words from outside, and starts the bot in its person's conversation
		if (id.startsWith("watch_")) {
			const kept = board.watches.hookDigest(id)
			if (kept === null || !sameDigest(kept, given)) {
				return notFound()
			}
			const read = yield* readDelivery(WATCH_DELIVERY_MOST)
			if ("refused" in read) {
				return read.refused
			}
			const text = new TextDecoder().decode(read.body)
			const named = headerOf(read.request, "idempotency-key")?.trim()
			const key =
				named !== undefined && named !== "" && named.length <= 200
					? `named:${named}`
					: `body:${yield* digestOf(text)}`
			return board.watches.delivered(id, key, text, at) ? answer(202, "Accepted") : notFound()
		}
		// every kept digest is compared, so how long it takes says nothing of which one matched
		const matches = board.automations
			.hookDigests(id, at)
			.reduce((found, kept) => sameDigest(kept, given) || found, false)
		if (!matches) {
			return notFound()
		}
		const read = yield* readDelivery(AUTOMATION_HOOK_MOST)
		if ("refused" in read) {
			return read.refused
		}
		const text = new TextDecoder().decode(read.body)
		// the address works before the automation is turned on: a delivery is kept as a sample
		// whatever its being on would do, so a draft can take its fields from one
		const automation = board.automations.get(id)
		const trigger = board.automations.triggerOf(id)
		const verification = trigger?.kind === "webhook" ? trigger.verification : NO_SIGNATURE_CHECK
		const headers = headersWithoutSecrets(read.request)
		if (verification !== undefined && verification._tag !== "None") {
			const owner = (automation?.turnedOnBy ?? automation?.createdBy ?? "").toLowerCase()
			const name = secretsIn(verification.secretRef)[0]
			const kept = name === undefined ? undefined : board.webhookVerifySecrets.valueOf(owner, name)
			const good =
				kept !== undefined &&
				(yield* signedDelivery(
					verification,
					kept,
					{ of: (called) => headerOf(read.request, called) },
					read.body,
					Math.floor(at / 1000),
				))
			if (!good) {
				board.webhookSamples.kept(id, at, headers, text, WHY_SIGNATURE)
				return answer(401, "The signature didn't match")
			}
		}
		board.webhookSamples.kept(id, at, headers, text, null)
		// a sample alone starts nothing: a run only comes from one delivered to an automation on
		if (trigger?.kind === "webhook" && automation?.on === true) {
			const named = headerOf(read.request, "idempotency-key")?.trim()
			const delivery: Delivery =
				named !== undefined && named !== "" && named.length <= 200
					? { _tag: "Named", key: named }
					: { _tag: "Carried", digest: yield* digestOf(text) }
			const admitted = board.automations.delivered(id, delivery, text, at)
			return admitted.outcome === "off" ? notFound() : answer(202, "Accepted")
		}
		return answer(202, "Accepted")
	})

/** What a delivery was not taken for, kept beside the sample it is. */
export const WHY_SIGNATURE = "The signature didn't match"

/** Headers that name a secret of their own: none of them is kept with a sample. */
const SECRET_HEADERS = /authorization|cookie|signature|secret|token|api[-_]?key|apikey/iu

/** A delivery's headers, without their secrets, as the JSON a sample keeps. */
const headersWithoutSecrets = (request: HttpServerRequest): string => {
	const said: Record<string, string> = {}
	for (const [name, value] of Object.entries(request.headers)) {
		if (!SECRET_HEADERS.test(name)) {
			said[name] = value
		}
	}
	return JSON.stringify(said)
}
