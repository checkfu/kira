import type { Delivery } from "@kira/board/Automations"
import type { Board } from "@kira/board/Board"
import type { WebhookVerification } from "@kira/board/AutomationDefinition"
import {
	AUTOMATION_HOOK_MOST,
	AUTOMATION_HOOK_PATH,
	digestOf,
	HOOK_SECRET_HEADER,
	sameDigest,
	WATCH_DELIVERY_MOST,
} from "@kira/board/HookSecret"
import { secretsIn } from "@kira/board/SecretRefs"
import * as Clock from "effect/Clock"
import { Result } from "effect"
import * as Effect from "effect/Effect"
import * as Option from "effect/Option"
import * as Schema from "effect/Schema"
import { HttpServerRequest } from "effect/http/HttpServerRequest"
import { answer, headerOf, notFound, readDelivery } from "./SignedDoor.ts"
import { CHECKED, saidOf, signedDelivery, WHY_NO_KEY, WHY_NO_SECRET } from "./WebhookVerify.ts"
import type { SignatureSaid, SigningKeyRefused } from "./WebhookVerify.ts"

/**
 * An automation's webhook:
 *
 *   POST /api/hooks/automation/<automation>/<secret>     anything, up to 256 KB
 *
 * The door hands the secret on in a header of its own, out of the path (`handedHook`).
 *
 * The address is the secret: its digest is compared with the automation's kept ones in constant
 * time, before the body is read. An address that is wrong or retired more than ten minutes ago is
 * answered the same, as not found, and leaves nothing behind. The address works while the
 * automation is off too: the delivery is then kept as a sample alone, checked by the newest
 * version's check — the one the person is testing — and a sample starts no run. A good delivery
 * to one that is on starts a run marked outside, keyed by the delivery's own id when its scheme
 * signs one, else (where nothing is checked) by the sender's Idempotency-Key, else by the body's
 * digest, so the same delivery twice starts one run. A header beside a signature is not signed,
 * so with a check in force it names nothing. An id that names the delivery, and a sender's key,
 * hold for as long as triggers are kept; a body alone only for the ten minutes a sender might
 * retry in, so the same body later starts a run again.
 */
/*
 * This door keeps its own path matching, where the other route files use HttpRouter (SRV-7): it takes
 * calls from anyone on the web, and the secret is part of the address, so the address is compared by its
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

/** The most characters a delivery's own id may take, and a sender's key too. */
const NAMED_MOST = 200

/** The id an event's JSON carries at its top. */
const EventId = Schema.fromJsonString(Schema.Struct({ id: Schema.String }))
const decodeEventId = Schema.decodeUnknownOption(EventId)

/**
 * The id of an event the reference payments provider sent, taken from the body it signed: the
 * JSON of an event carries it at the top, and its form has it as a field of its own. A retried
 * delivery of one event carries the same id.
 */
const eventIdIn = (body: string): string | undefined => {
	const found = Option.match(decodeEventId(body), {
		onSome: ({ id }) => id,
		onNone: () => {
			const said = /(?:^|&)id=([A-Za-z0-9_.%~-]{1,200})(?:&|$)/u.exec(body)?.[1]
			return said === undefined ? undefined : decoded(said)
		},
	})
	return found === undefined || found === "" || found.length > NAMED_MOST ? undefined : found
}

/** A delivery's own id, read where the check in force says its scheme sends it signed: the id header
 * of the reference signing scheme that signs it with the body, or the event's id in the body the
 * reference payments provider signs. Undefined where the scheme carries none, so the delivery is
 * keyed by its body: the reference code host's id header and a sender's own key sit beside the
 * signature, outside it, and a replay could change either to be taken for a new delivery. */
const deliveryIdOf = (
	verification: WebhookVerification | undefined,
	request: HttpServerRequest,
	body: string,
): string | undefined => {
	const said = (name: string): string | undefined => {
		const taken = headerOf(request, name)?.trim()
		return taken === undefined || taken === "" || taken.length > NAMED_MOST ? undefined : taken
	}
	switch (verification?._tag) {
		case "StandardWebhooks":
			return said("webhook-id")
		case "Stripe":
			return eventIdIn(body)
		default:
			return undefined
	}
}

export const makeAutomationHook = (board: Board) => (path: string) =>
	Effect.gen(function* () {
		const handed = headerOf(yield* HttpServerRequest, HOOK_SECRET_HEADER)
		const address = path.slice(AUTOMATION_HOOK_PATH.length)
		// for minutes after a deploy the door may still be the one from before it: it leaves the secret in the path
		const parts = SHAPE.exec(handed === undefined ? address : `${address}/${handed}`)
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
				named !== undefined && named !== "" && named.length <= NAMED_MOST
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
		// whatever its being on would do, so a draft can take its fields from one. A sample is
		// checked by the newest version's check, the one the person is testing, and a run by the
		// live version's, so a new secret heard well is not refused once it is turned on.
		const automation = board.automations.get(id)
		const live = board.automations.triggerOf(id)
		const draft = board.automations.latestTriggerOf(id)
		const checkOf = (trigger: typeof live) => {
			const verification = trigger?.kind === "webhook" ? trigger.verification : undefined
			return verification === undefined || verification._tag === "None" ? undefined : verification
		}
		const liveCheck = checkOf(live)
		const draftCheck = checkOf(draft)
		const headers = headersWithoutSecrets(read.request, [liveCheck, draftCheck])
		// what a check says of the delivery, or a refusal where the person gave no secret yet. It
		// fails only where the secret makes no key, said once for the whole delivery
		const signedBy = (
			verification: WebhookVerification,
		): Effect.Effect<SignatureSaid, SigningKeyRefused> =>
			verification._tag === "None"
				? Effect.succeed(CHECKED)
				: Effect.gen(function* () {
						const name = secretsIn(verification.secretRef)[0]
						const kept =
							name === undefined ? undefined : board.webhookVerifySecrets.valueOf(id, name)
						if (kept === undefined) {
							return { _tag: "Refused", why: WHY_NO_SECRET } as const
						}
						return saidOf(
							yield* signedDelivery(
								verification,
								kept,
								{ of: (called) => headerOf(read.request, called) },
								read.body,
								Math.floor(at / 1000),
							),
						)
					})
		// how a delivery names itself, where the check in force reads one: a sender's retry carries
		// the same id, so it is kept as the one sample and starts the one run
		const on = automation?.on === true
		const governing = on ? liveCheck : draftCheck
		const deliveryId = deliveryIdOf(governing, read.request, text)
		// the check in force decides what the sample says; a run, what the live version's allows
		const unchecked: Effect.Effect<SignatureSaid, SigningKeyRefused> = Effect.succeed(CHECKED)
		const governingSaid = yield* Effect.result(
			governing === undefined ? unchecked : signedBy(governing),
		)
		if (Result.isFailure(governingSaid)) {
			board.webhookSamples.kept(id, at, headers, text, WHY_NO_KEY, deliveryId ?? null)
			return answer(401, WHY_NO_KEY)
		}
		// a run comes from what the live version's check says; where it is the one in force, that stands
		const liveSaid =
			on && liveCheck !== undefined && liveCheck !== governing
				? yield* Effect.result(signedBy(liveCheck))
				: governingSaid
		if (Result.isFailure(liveSaid)) {
			board.webhookSamples.kept(id, at, headers, text, WHY_NO_KEY, deliveryId ?? null)
			return answer(401, WHY_NO_KEY)
		}
		const liveWhy = liveSaid.success._tag === "Refused" ? liveSaid.success.why : null
		if (liveWhy !== null) {
			board.webhookSamples.kept(id, at, headers, text, liveWhy, deliveryId ?? null)
			return answer(401, liveWhy)
		}
		const governingWhy = governingSaid.success._tag === "Refused" ? governingSaid.success.why : null
		board.webhookSamples.kept(id, at, headers, text, governingWhy, deliveryId ?? null)
		// a sample alone starts nothing: a run only comes from one delivered to an automation on
		if (on) {
			// a sender's own key rides beside the signature, so it is believed only where nothing is signed
			const named =
				liveCheck === undefined ? headerOf(read.request, "idempotency-key")?.trim() : undefined
			const delivery: Delivery =
				deliveryId !== undefined
					? { _tag: "Named", key: deliveryId }
					: named !== undefined && named !== "" && named.length <= NAMED_MOST
						? { _tag: "Named", key: named }
						: { _tag: "Carried", digest: yield* digestOf(text) }
			const admitted = board.automations.delivered(id, delivery, text, at)
			return admitted.outcome === "off" ? notFound() : answer(202, "Accepted")
		}
		// off: a delivery the check in force refuses is answered so, that the sender stops and the
		// sample says why; one that checks, or whose start checks nothing, is heard
		return governingWhy === null ? answer(202, "Accepted") : answer(401, governingWhy)
	})

/** Headers that name a secret of their own: none of them is kept with a sample. */
const SECRET_HEADERS = /authorization|cookie|signature|secret|token|api[-_]?key|apikey/iu

/**
 * Headers that say where a delivery came from: no sample keeps where its sender stands. Every `cf-`
 * header is Cloudflare's own about the request it carried (the sender's address and country, the
 * request's ray), and the forwarding headers are a proxy's.
 */
const CLIENT_IP =
	/^(?:cf-.*|cdn-loop|(?:x-)?(?:forwarded|forwarded-for|real-ip|client-ip|true-client-ip|originating-ip|cluster-client-ip))$/iu

/** A delivery's headers, without their secrets or where it came from, as the JSON a sample keeps.
 * The header a check signs in is left out whatever name it was given, not only where its name
 * says so: the value it carries proves the sender, and is no use said again. */
const headersWithoutSecrets = (
	request: HttpServerRequest,
	checks: ReadonlyArray<WebhookVerification | undefined>,
): string => {
	// the header a signature comes in, and the one a shared token is sent in: each carries the
	// proof of the sender, and is no use said again
	const signed = new Set(
		checks.flatMap((check) =>
			check?._tag === "Header" || check?._tag === "SharedToken" ? [check.header.toLowerCase()] : [],
		),
	)
	const said: Record<string, string> = {}
	for (const [name, value] of Object.entries(request.headers)) {
		const lower = name.toLowerCase()
		if (!SECRET_HEADERS.test(name) && !CLIENT_IP.test(lower) && !signed.has(lower)) {
			said[name] = value
		}
	}
	return JSON.stringify(said)
}
