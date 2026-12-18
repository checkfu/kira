// Whether a folder is a clone of a repository: its origin says so, however it is written.

/**
 * A repository's owner and name, from an address as git is given it: https, with or without .git, or
 * over ssh ("git@github.com:owner/name.git"). In lower case, as GitHub reads them. Null for any
 * other address.
 */
export const repoOfAddress = (address: string): string | null => {
	const text = address.trim()
	const found =
		/^(?:https?:\/\/|ssh:\/\/)(?:[^/@]+@)?[^/:]+(?::\d+)?\/(?<repo>[^/]+\/[^/]+?)(?:\.git)?\/?$/iu.exec(
			text,
		) ?? /^[^/@\s]+@[^/:\s]+:(?<repo>[^/\s]+\/[^/\s]+?)(?:\.git)?\/?$/iu.exec(text)
	return found?.groups?.["repo"]?.toLowerCase() ?? null
}
