import { Option, Schema } from "effect"
import { withoutKeys } from "./Scrubbed.ts"
import { digestOf } from "./TextDigest.ts"

// What a guest is not shown of an item they see as it is now: each line with what looks like a key or
// a password has it put as "…", unless a member let that very line be seen. So one written after the
// item was shared is hidden too. A link keeps the digests of the lines let, and none of their words.

/** The lines a guest is not shown whole, as they are shown instead; a yes to them names the digest. */
export interface Hidden {
	readonly lines: ReadonlyArray<string>
	readonly digest: string
	/** what a link that lets them be seen keeps */
	readonly lets: string
}

const Lets = Schema.fromJsonString(Schema.Array(Schema.String))
const read = Schema.decodeUnknownOption(Lets)

/** A way to say a text to a guest of a link that keeps `lets`, and what it hid, or would with none let. */
export const keysHidden = (lets: string | null) => {
	const seen = new Set(Option.getOrElse(read(lets), () => []))
	const found = new Map<string, string>()
	return {
		said: (text: string): string =>
			text
				.split("\n")
				.map((line) => {
					const { text: hidden, keys } = withoutKeys(line)
					if (!keys) {
						return line
					}
					const digest = digestOf(line)
					found.set(digest, hidden.trim())
					return seen.has(digest) ? line : hidden
				})
				.join("\n"),
		hidden: (): Hidden => {
			const kept = Schema.encodeSync(Lets)([...found.keys()].toSorted())
			return { lines: [...new Set(found.values())], digest: digestOf(kept), lets: kept }
		},
	}
}
