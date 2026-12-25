/** What brings a machine's connector up to date, in words. Connecting it again does not. */
export const UPDATE_CONNECTOR =
	"In its kira folder, run git pull and bun install, then start it again."

/** Whether one version came before another. */
export const isBefore = (version: string, other: string): boolean => {
	const [a, b] = [version, other].map((each) => each.split(".").map(Number))
	const differs = a?.findIndex((part, index) => part !== b?.[index]) ?? -1
	return differs !== -1 && (a?.[differs] ?? 0) < (b?.[differs] ?? 0)
}
