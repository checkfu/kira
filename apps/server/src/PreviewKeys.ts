import * as Effect from "effect/Effect"
import { Base64Url } from "effect/encoding"
import * as Option from "effect/Option"
import * as Redacted from "effect/Redacted"
import * as Result from "effect/Result"
import * as Schema from "effect/Schema"

/**
 * What lets one person look at one port of one run, signed with a key made from the deployment's own
 * (Sealing.ts). It is kept nowhere: what it says is checked against the board at every use, so it is
 * worth nothing once its run is over, or its person may not look any more.
 */

export const Grant = Schema.Struct({
	/** a key in an address, taken once a browser comes in; or what that browser then holds */
	use: Schema.Literals(["enter", "stay"]),
	session: Schema.String,
	run: Schema.String,
	/** who looks */
	person: Schema.String,
	port: Schema.Int,
	/** the machine's owner opened this port, which is not one kept for the session */
	picked: Schema.Boolean,
	/**
	 * its owner points at something in it: the port of that machine the app is shown at with the
	 * picker in it. The app keeps its own address, so its person stays signed in to it.
	 */
	pick: Schema.optionalKey(Schema.Int),
	/** when it ends */
	until: Schema.Int,
})
export type Grant = typeof Grant.Type
const GrantText = Schema.fromJsonString(Grant)
const writeGrant = Schema.encodeSync(GrantText)
const readGrant = Schema.decodeOption(GrantText)

const utf8 = (text: string): Uint8Array<ArrayBuffer> => new TextEncoder().encode(text)
const bytesOf = (hex: string) =>
	Uint8Array.from(hex.match(/../gu) ?? [], (pair) => Number.parseInt(pair, 16))

/** Signs and reads grants, or undefined where the deployment has no key of its own. */
export const makePreviewKeys = (setting: Redacted.Redacted<string> | undefined) => {
	const hex = setting === undefined ? "" : Redacted.value(setting)
	if (!/^[0-9a-f]{64}$/u.test(hex)) {
		return undefined
	}
	const made = async () =>
		crypto.subtle.deriveKey(
			{ name: "HKDF", hash: "SHA-256", salt: new Uint8Array(), info: utf8("kira previews") },
			await crypto.subtle.importKey("raw", bytesOf(hex), "HKDF", false, ["deriveKey"]),
			{ name: "HMAC", hash: "SHA-256", length: 256 },
			false,
			["sign", "verify"],
		)
	let kept: ReturnType<typeof made> | undefined
	const key = () => (kept ??= made())
	const sign = async (text: string) =>
		new Uint8Array(await crypto.subtle.sign("HMAC", await key(), utf8(text)))

	/**
	 * The name an app is shown at: the same for one person, session and port, so what the app keeps in
	 * a browser is there the next time, and one nobody else could guess.
	 */
	const labelOf = async ({
		session,
		person,
		port,
	}: Pick<Grant, "session" | "person" | "port">): Promise<string> => {
		const signed = await sign(`label ${JSON.stringify([session, person, port])}`)
		const letters = Array.from(signed.slice(0, 10), (byte) => byte.toString(16).padStart(2, "0"))
		return `${port}-${letters.join("")}`
	}
	return {
		labelOf: (of: Pick<Grant, "session" | "person" | "port">) => Effect.promise(() => labelOf(of)),
		write: (grant: Grant) =>
			Effect.promise(async () => {
				const said = Base64Url.encode(writeGrant(grant))
				return `${said}.${Base64Url.encode(await sign(`grant ${said}`))}`
			}),
		/** What it lets, where it was signed here, for this use at this name, and has not ended. */
		read: (text: string, use: Grant["use"], label: string, now: number) =>
			Effect.promise(async () => {
				const [said = "", signature = ""] = text.split(".")
				const signed = Base64Url.decode(signature)
				if (
					Result.isFailure(signed) ||
					!(await crypto.subtle.verify(
						"HMAC",
						await key(),
						new Uint8Array(signed.success),
						utf8(`grant ${said}`),
					))
				) {
					return undefined
				}
				const read = Result.getSuccess(Base64Url.decodeString(said)).pipe(
					Option.flatMap(readGrant),
					Option.getOrUndefined,
				)
				return read?.use === use && read.until > now && (await labelOf(read)) === label
					? read
					: undefined
			}),
	}
}
export type PreviewKeys = NonNullable<ReturnType<typeof makePreviewKeys>>
