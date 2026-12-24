// How the connector is run on a machine: from a clone of this repository, which kira's pages show
// to copy. Updating it is `git pull` there.

/** The connector, run from the clone's folder: `bun connector connect <door>`. */
export const CONNECTOR = "bun connector"

/** This connector's version: `--version` says it, and a tag that releases it, `connector/v<version>`, must name it. */
export const CONNECTOR_VERSION = "0.2.0"

/**
 * The oldest connector this kira takes; one from before it said its version is 0.0.0. Raising it ends
 * what MachineApi keeps for the ones before it.
 */
export const CONNECTOR_OLDEST = "0.0.0"

/** What brings a connector up to date, in words. */
export const UPDATE_CONNECTOR =
	"In its kira folder, run git pull and bun install, then start it again."

const SAID = /^connector=(\d{1,5}\.\d{1,5}\.\d{1,5})$/u
/** This connector's version, as one of the things a connector says of itself on every call. */
export const SAYS_VERSION = `connector=${CONNECTOR_VERSION}`
/** The version among what a connector said of itself. */
export const versionIn = (said: ReadonlyArray<string>): string =>
	said.flatMap((each) => SAID.exec(each)?.[1] ?? [])[0] ?? "0.0.0"

/** Whether one version came before another. */
export const isBefore = (version: string, other: string): boolean => {
	const [a, b] = [version, other].map((each) => each.split(".").map(Number))
	const differs = a?.findIndex((part, index) => part !== b?.[index]) ?? -1
	return differs !== -1 && (a?.[differs] ?? 0) < (b?.[differs] ?? 0)
}

/** Gets that clone, on a computer that has git and Bun 1.4 or newer; the commands after it are run inside. */
export const CLONE_KIRA = "git clone https://github.com/checkfu/kira && cd kira"
