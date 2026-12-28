/**
 * The agents' service kira is tested against: the commit it is released from, which the service
 * says in `checkfu-release-revision` on /health, and the name that release goes by. The one line
 * to change when kira is moved to another release, after `tools/agents-canary.ts` passed on it.
 * `cli` is the version of its installer, the `checkfu` package, that a deploy runs with the
 * deployer's Cloudflare login: it moves with the release, once that installer has deployed it.
 */
export const AGENTS_SERVICE = { revision: "5792b038b5", release: "v0.0.10", cli: "0.0.8" } as const

/** How a service's reported revision stands against the pin. */
type PinCheck =
	| { readonly _tag: "Pinned" }
	| { readonly _tag: "Differs"; readonly reported: string }
	| { readonly _tag: "Unsaid" }

/** Shorter than this, a revision names too many commits to be told from another. */
const REVISION_LEAST = 7

/** Whether the service's revision is the pinned one: the same commit, however long each says it. */
export const pinCheck = (reported: string | null | undefined): PinCheck => {
	const said = reported?.trim().toLowerCase() ?? ""
	if (said === "") {
		return { _tag: "Unsaid" }
	}
	const pinned = AGENTS_SERVICE.revision
	return said.length >= REVISION_LEAST &&
		(said.startsWith(pinned) || (pinned.length >= REVISION_LEAST && pinned.startsWith(said)))
		? { _tag: "Pinned" }
		: { _tag: "Differs", reported: said }
}

/** What is said of a service that is not the pinned release: names both, or says it names none. */
export const pinWords = (check: PinCheck): string | undefined => {
	switch (check._tag) {
		case "Pinned":
			return undefined
		case "Differs":
			return `The agents' service is at ${check.reported}; kira is tested against ${AGENTS_SERVICE.revision} (${AGENTS_SERVICE.release}).`
		case "Unsaid":
			return `The agents' service does not say which release it is; kira is tested against ${AGENTS_SERVICE.revision} (${AGENTS_SERVICE.release}).`
	}
}

/** The header a service's /health carries its release's commit in. */
const REVISION_HEADER = "checkfu-release-revision"

/** The revision a service at this address says it was released from; null when it says none or cannot be read. */
export const revisionAt = async (
	address: string,
	get: (url: string) => Promise<{ readonly headers: { get: (name: string) => string | null } }>,
): Promise<string | null> => {
	try {
		const answer = await get(`${address.replace(/\/+$/u, "")}/health`)
		return answer.headers.get(REVISION_HEADER)
	} catch {
		return null
	}
}
