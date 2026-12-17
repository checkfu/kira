// A session on a repository the agent service could not clone says why in git's own words: for a
// repository that does not exist, or is private, that is "could not read Username": a login prompt
// that no one is there to answer, which reads as a sign-in that failed. The page says what it means.

const NO_ACCESS = /^Could not clone (?<where>\S+?): .*could not read (?:Username|Password) for/isu

/** What a session's failure says: a clone that could not read the repository, in plain words; anything else as it was. */
export const failureSaid = (text: string): string => {
	const where = NO_ACCESS.exec(text)?.groups?.["where"]
	return where === undefined
		? text
		: `kira could not open ${where}. The address may be wrong, or the repository is private and kira has no access to it yet. Check the address in the workspace's Settings.`
}
