/** A file's text, or undefined where its bytes are not text. */
export const textOf = (bytes: Uint8Array): string | undefined => {
	try {
		const text = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(bytes)
		return text.includes("\0") ? undefined : text
	} catch {
		return undefined
	}
}
