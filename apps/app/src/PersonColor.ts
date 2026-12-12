/**
 * One person's color where several people are shown at once (carets in a doc, pointers on a
 * canvas): fixed by who they are, so a person keeps theirs everywhere.
 */
export const personColor = (email: string): string => {
	let hash = 0
	for (let i = 0; i < email.length; i++) {
		hash = (hash * 31 + email.charCodeAt(i)) >>> 0
	}
	return `hsl(${hash % 360} 65% 45%)`
}
