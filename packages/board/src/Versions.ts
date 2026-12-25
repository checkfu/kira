/** Whether one version came before another. */
export const isBefore = (version: string, other: string): boolean => {
	const [a, b] = [version, other].map((each) => each.split(".").map(Number))
	const differs = a?.findIndex((part, index) => part !== b?.[index]) ?? -1
	return differs !== -1 && (a?.[differs] ?? 0) < (b?.[differs] ?? 0)
}
