/** An address told from another; undefined for one that is no address. */
export const wholeAddress = (text: string, base: string): string | undefined =>
	URL.canParse(text, base) ? new URL(text, base).href : undefined
