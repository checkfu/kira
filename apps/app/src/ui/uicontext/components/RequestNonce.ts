/** The global object, as far as a random source goes: a phone's engine may have none. */
type RandomPlatform = object & {
	readonly crypto?:
		| { readonly getRandomValues?: (bytes: Uint8Array<ArrayBuffer>) => Uint8Array<ArrayBuffer> }
		| undefined
}

/** The platform's random source, where it has one: a phone's JavaScript engine may not. Read on each call. */
const platformRandom = () => {
	const platform: RandomPlatform = globalThis
	return platform.crypto
}

/** A request prefix for a new instance or a history snapshot. Updates can derive IDs from the Model. */
export const makeRequestNonce = () => {
	const bytes = new Uint8Array(16)
	const random = platformRandom()
	if (random?.getRandomValues !== undefined) {
		random.getRandomValues(bytes)
	} else {
		for (let i = 0; i < bytes.length; i += 1) {
			bytes[i] = Math.floor(Math.random() * 256)
		}
	}
	return Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("")
}
