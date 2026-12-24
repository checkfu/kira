import * as Effect from "effect/Effect"

/** The bytes of a part: the bucket takes them all the same size, but for the last. */
export const PART = 8 * 1024 ** 2

/** What writing a large object needs of the bucket. */
interface LargeBucket<Part, E, R> {
	readonly put: (key: string, bytes: Uint8Array) => Effect.Effect<unknown, E, R>
	readonly createMultipartUpload: (key: string) => Effect.Effect<
		{
			readonly uploadPart: (number: number, bytes: Uint8Array) => Effect.Effect<Part, E, R>
			readonly complete: (parts: Array<Part>) => Effect.Effect<unknown, E, R>
			readonly abort: () => Effect.Effect<void, E, R>
		},
		E,
		R
	>
}

/** Bytes gathered as they come, and given back in stretches of a size. */
const gathered = () => {
	let held: Array<Uint8Array> = []
	let size = 0
	return {
		size: () => size,
		add: (bytes: Uint8Array) => {
			held.push(bytes)
			size += bytes.byteLength
		},
		/** The first `length` of them, which go. */
		take: (length: number) => {
			const out = new Uint8Array(length)
			const over: Array<Uint8Array> = []
			let at = 0
			for (const each of held) {
				const fits = each.subarray(0, length - at)
				out.set(fits, at)
				at += fits.byteLength
				if (fits.byteLength < each.byteLength) {
					over.push(each.subarray(fits.byteLength))
				}
			}
			held = over
			size -= length
			return out
		},
	}
}

/**
 * Writes text of any length under a key as `next` gives it, until it gives undefined: about a part of
 * it is held at a time. The object is there once all of it is written, and not before: writing that
 * stops half way leaves nothing. Answers how many bytes it came to.
 */
export const writeLarge = <Part, E, R>(
	bucket: LargeBucket<Part, E, R>,
	key: string,
	next: Effect.Effect<string | undefined>,
): Effect.Effect<number, E, R> =>
	Effect.gen(function* () {
		const encoder = new TextEncoder()
		const bytes = gathered()
		/** Reads on until there is more than a part, so what is left at the end is never nothing. */
		const fill = Effect.gen(function* () {
			while (bytes.size() <= PART) {
				const text = yield* next
				if (text === undefined) {
					return false
				}
				bytes.add(encoder.encode(text))
			}
			return true
		})
		if (!(yield* fill)) {
			const all = bytes.take(bytes.size())
			yield* bucket.put(key, all)
			return all.byteLength
		}
		const upload = yield* bucket.createMultipartUpload(key)
		return yield* Effect.gen(function* () {
			const parts: Array<Part> = []
			do {
				parts.push(yield* upload.uploadPart(parts.length + 1, bytes.take(PART)))
			} while (yield* fill)
			const last = bytes.take(bytes.size())
			const before = parts.length * PART
			parts.push(yield* upload.uploadPart(parts.length + 1, last))
			yield* upload.complete(parts)
			return before + last.byteLength
		}).pipe(
			// one that cannot be let go is dropped by the bucket itself in a week
			Effect.onError(() => Effect.ignore(upload.abort())),
		)
	})
