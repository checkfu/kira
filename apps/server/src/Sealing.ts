import type { Board } from "@kira/board/Board"
import type { SealedName } from "@kira/board/SealedSecrets"
import * as Clock from "effect/Clock"
import * as Effect from "effect/Effect"
import { Base64 } from "effect/encoding"
import * as Redacted from "effect/Redacted"
import * as Result from "effect/Result"

/**
 * The deployment's own key, which seals what the workspace must keep and read back. The first deploy
 * makes it and every later one keeps it (alchemy.run.ts). It is a setting of the server alone, so the
 * database by itself, or a copy of it, opens nothing.
 */
export const SEALING_KEY = "KIRA_SEALING_KEY"

const encoder = new TextEncoder()
/** Which way of sealing the text was made with, in front of it. */
const FORMAT = "1."
const IV_BYTES = 12

const bytesOf = (hex: string) =>
	Uint8Array.from(hex.match(/../gu) ?? [], (pair) => Number.parseInt(pair, 16))

/** The name is sealed with the value: one secret's text put in another's place does not open. */
const how = (name: SealedName, iv: Uint8Array<ArrayBuffer>) => ({
	name: "AES-GCM",
	iv,
	additionalData: encoder.encode(name),
})

/** Seals and opens the workspace's secrets, or undefined when the setting is not a key. */
export const makeSealing = (
	board: Pick<Board, "sealed">,
	setting: Redacted.Redacted<string> | undefined,
) => {
	const hex = setting === undefined ? "" : Redacted.value(setting)
	if (!/^[0-9a-f]{64}$/u.test(hex)) {
		return undefined
	}
	const key = crypto.subtle.importKey("raw", bytesOf(hex), "AES-GCM", false, ["encrypt", "decrypt"])
	return {
		keep: (name: SealedName, value: string): Effect.Effect<void> =>
			Effect.gen(function* () {
				const sealed = yield* Effect.promise(async () => {
					const iv = crypto.getRandomValues(new Uint8Array(IV_BYTES))
					const text = await crypto.subtle.encrypt(how(name, iv), await key, encoder.encode(value))
					return FORMAT + Base64.encode(new Uint8Array([...iv, ...new Uint8Array(text)]))
				})
				const at = yield* Clock.currentTimeMillis
				yield* Effect.sync(() => {
					board.sealed.keep(name, sealed, at)
				})
			}),
		/**
		 * The secret, or undefined for none. One this deployment's key does not open is none too: its
		 * workspace came from elsewhere, and whoever needs it makes another.
		 */
		read: (name: SealedName): Effect.Effect<string | undefined> =>
			Effect.promise(async () => {
				const sealed = board.sealed.read(name)
				if (sealed === undefined || !sealed.startsWith(FORMAT)) {
					return undefined
				}
				try {
					const bytes = new Uint8Array(
						Result.getOrThrow(Base64.decode(sealed.slice(FORMAT.length))),
					)
					const text = await crypto.subtle.decrypt(
						how(name, bytes.slice(0, IV_BYTES)),
						await key,
						bytes.slice(IV_BYTES),
					)
					return new TextDecoder().decode(text)
				} catch {
					return undefined
				}
			}),
	}
}
export type Sealing = NonNullable<ReturnType<typeof makeSealing>>
