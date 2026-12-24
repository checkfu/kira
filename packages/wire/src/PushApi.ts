import { Effect, Schema } from "effect"
import { HttpApi, HttpApiEndpoint, HttpApiGroup } from "effect/http-api"
import { PushDeviceShown } from "@kira/board/Push"
import { CodeRefused, listOf } from "./CodeApi.ts"

/**
 * What a page asks about notices on a person's devices while kira is closed, declared once: the
 * server answers from this and the page calls through it.
 */

/**
 * The push services browsers use. The server calls the address a page gives it, so it calls these and
 * nothing else: any other address would have it call wherever a member liked.
 */
const PUSH_SERVICES =
	/^(?:fcm\.googleapis\.com|updates\.push\.services\.mozilla\.com|(?:[a-z0-9-]+\.)+push\.apple\.com|(?:[a-z0-9-]+\.)+notify\.windows\.com)$/u

/** Whether an address is one of a browser's push service, over https and its own port. */
export const isPushAddress = (text: string): boolean => {
	const url = URL.canParse(text) ? new URL(text) : undefined
	return (
		url !== undefined &&
		url.protocol === "https:" &&
		url.port === "" &&
		url.username === "" &&
		url.password === "" &&
		PUSH_SERVICES.test(url.hostname)
	)
}

/** A device's id, made from its address: the same browser turned on twice is one device. */
export const pushDeviceId = (endpoint: string): Effect.Effect<string> =>
	Effect.map(
		Effect.promise(() => crypto.subtle.digest("SHA-256", new TextEncoder().encode(endpoint))),
		(hash) =>
			Array.from(new Uint8Array(hash).slice(0, 16), (byte) =>
				byte.toString(16).padStart(2, "0"),
			).join(""),
	)

/** So many bytes in base64url, as a browser gives a subscription's keys. */
const bytesOf = (letters: number) =>
	Schema.String.check(Schema.isPattern(new RegExp(`^[A-Za-z0-9_-]{${letters}}={0,2}$`, "u")))

/** A device as its page turns it on: the browser's own subscription, and how its notices are to be. */
export const PushDeviceGiven = Schema.Struct({
	endpoint: Schema.String.check(
		Schema.isMaxLength(2048),
		Schema.makeFilter((text: string) =>
			isPushAddress(text) ? undefined : "an address of a browser's push service",
		),
	),
	p256dh: bytesOf(87),
	auth: bytesOf(22),
	label: Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(80)),
	details: Schema.Boolean,
})
export type PushDeviceGiven = typeof PushDeviceGiven.Type

/** What Settings shows of them. */
export const PushListed = Schema.Struct({
	/** the key a browser subscribes with; null where this deployment cannot send any */
	publicKey: Schema.NullOr(Schema.String),
	devices: listOf(PushDeviceShown),
})
export type PushListed = typeof PushListed.Type

const PushGroup = HttpApiGroup.make("push")
	.add(HttpApiEndpoint.get("list", "/api/push", { success: PushListed, error: CodeRefused }))
	.add(
		/** Turns notices on for the device asking, or changes how: its id is made from its address. */
		HttpApiEndpoint.put("turnOn", "/api/push/devices", {
			payload: PushDeviceGiven,
			success: Schema.Struct({ id: Schema.String }),
			error: CodeRefused,
		}),
	)
	.add(
		HttpApiEndpoint.delete("turnOff", "/api/push/devices/:id", {
			params: { id: Schema.String },
			success: Schema.Void,
			error: CodeRefused,
		}),
	)

/** Everything the app asks kira's server about notices on devices. */
export class PushApi extends HttpApi.make("kira-push").add(PushGroup) {}
