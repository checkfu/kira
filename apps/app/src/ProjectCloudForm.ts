import {
	CLOUD_HOSTS_MOST,
	CLOUD_PACKAGES_MOST,
	CLOUD_SETUP_MOST,
	CLOUD_SIZES,
	cloudOf,
	CloudSize,
	isHostName,
	isPackageName,
	NO_CLOUD,
} from "@kira/board/CloudEnvironment"
import type { CloudEnvironment, CloudRead } from "@kira/board/CloudEnvironment"
import { Schema } from "effect"
import { plural } from "./Plural.ts"

// A project's cloud environment as its form holds it: words in boxes, one package or host a line,
// turned into the value the board keeps, or into what is wrong in the person's own terms.

/** The form's boxes, as typed. */
export interface CloudDraft {
	readonly apt: string
	readonly npm: string
	readonly pip: string
	readonly setup: string
	readonly size: CloudSize
	/** the minutes, as typed */
	readonly idle: string
	readonly network: "default" | "listed"
	readonly hosts: string
	/** whether its sessions' agents have a browser on their machine */
	readonly browser: boolean
}

/** The value as the form shows it. */
export const draftOf = (cloud: CloudEnvironment): CloudDraft => ({
	apt: cloud.apt.join("\n"),
	npm: cloud.npm.join("\n"),
	pip: cloud.pip.join("\n"),
	setup: cloud.setup,
	size: cloud.size,
	idle: String(cloud.idleMinutes),
	network: cloud.network._tag === "Listed" ? "listed" : "default",
	hosts: cloud.network._tag === "Listed" ? cloud.network.hosts.join("\n") : "",
	browser: cloud.browser,
})

/** What the form holds before anything is set. */
export const NO_DRAFT: CloudDraft = draftOf(NO_CLOUD)

/** The lines of a box, trimmed, none empty, none twice; a comma parts them too. */
export const linesOf = (text: string): ReadonlyArray<string> => [
	...new Set(
		text
			.split(/[\n,]+/u)
			.map((line) => line.trim())
			.filter((line) => line !== ""),
	),
]

/** A form's value, or what is wrong with it. */
export type CloudFrom =
	| { readonly _tag: "Valid"; readonly cloud: CloudEnvironment }
	| { readonly _tag: "Invalid"; readonly why: string }

const invalid = (why: string): CloudFrom => ({ _tag: "Invalid", why })

/** The size a text names, when it is one of the service's. */
const sizeOf = Schema.decodeUnknownOption(CloudSize)

/**
 * The value a draft makes, checked against the limits the agent service has, in the words a
 * person can act on: the first thing wrong, not all of them.
 */
/** What each manager takes, as the agent service does: its own patterns (an exact version, never a range or a tag). */
const PACKAGE_SAYS = {
	apt: "a Debian package name: lowercase letters, digits and + . -, with no version.",
	npm: "an npm package name: lowercase, with an exact version if any, such as typescript@5.6.2 (no tag or range).",
	pip: "a PyPI package name, with an exact version if any, such as httpie==3.2.4 (no range).",
} as const

export const cloudFrom = (draft: CloudDraft): CloudFrom => {
	const kinds = [
		["apt", "Apt packages", linesOf(draft.apt)],
		["npm", "npm packages", linesOf(draft.npm)],
		["pip", "pip packages", linesOf(draft.pip)],
	] as const
	for (const [manager, label, names] of kinds) {
		if (names.length > CLOUD_PACKAGES_MOST) {
			return invalid(`${label}: at most ${CLOUD_PACKAGES_MOST}.`)
		}
		const bad = names.find((name) => !isPackageName(manager, name))
		if (bad !== undefined) {
			return invalid(`${label}: "${bad}" is not ${PACKAGE_SAYS[manager]}`)
		}
	}
	if (draft.setup.length > CLOUD_SETUP_MOST) {
		return invalid(
			`The setup script is longer than ${CLOUD_SETUP_MOST.toLocaleString("en")} characters.`,
		)
	}
	const size = sizeOf(draft.size)
	if (size._tag === "None") {
		return invalid("Pick one of the machine sizes.")
	}
	const idle = Number(draft.idle)
	if (!Number.isInteger(idle) || idle < 1 || idle > 60) {
		return invalid("Idle minutes: a whole number from 1 to 60.")
	}
	const hosts = linesOf(draft.hosts)
	if (draft.network === "listed") {
		if (hosts.length > CLOUD_HOSTS_MOST) {
			return invalid(`Hosts: at most ${CLOUD_HOSTS_MOST}.`)
		}
		const bad = hosts.find((host) => !isHostName(host))
		if (bad !== undefined) {
			return invalid(`Hosts: "${bad}" is not an exact host name (no wildcard, scheme or path).`)
		}
	}
	return {
		_tag: "Valid",
		cloud: {
			apt: linesOf(draft.apt),
			npm: linesOf(draft.npm),
			pip: linesOf(draft.pip),
			setup: draft.setup,
			size: size.value,
			idleMinutes: idle,
			network: draft.network === "listed" ? { _tag: "Listed", hosts } : { _tag: "Default" },
			browser: draft.browser,
		},
	}
}

/** What a size is, beside its name: "standard-2: 1 vCPU, 6 GiB of memory". */
export const sizeWords = (size: CloudSize): string => `${size}: ${CLOUD_SIZES[size]}`

/**
 * What the project's row says of its cloud environment. `sized`: whether the agent service sets a
 * machine's size; where it doesn't, no size is named.
 */
export const cloudSummary = (read: CloudRead, sized = true): string => {
	switch (read._tag) {
		case "None": {
			return "Not set"
		}
		case "Unreadable": {
			return "Could not be read"
		}
		case "Set": {
			const { cloud } = read.stored
			const packages = cloud.apt.length + cloud.npm.length + cloud.pip.length
			const parts = [
				sized ? cloud.size : null,
				packages === 0 ? null : plural(packages, "package"),
				cloud.setup.trim() === "" ? null : "setup script",
				cloud.network._tag === "Listed" ? "limited network" : null,
				cloud.browser ? "browser" : null,
			].filter((part) => part !== null)
			return parts.length === 0 ? "Set" : parts.join(" · ")
		}
	}
}

/** What the stored text reads as. */
export const readCloud = cloudOf

/** In place of the size and the minutes, where the agent service's release takes neither. */
export const NO_MACHINES =
	"This agent service can't set a machine's size, or when it sleeps. Both can be set once it is updated."

/** What turning the browser on lets the agent reach, in plain words. */
export const BROWSER_NOTE =
	"Off unless you turn it on, and it applies to sessions started after. On, the agent opens pages, clicks and types in a browser on its machine; you can watch it from the session and take it over to sign in. What a page says reaches the agent as words from outside, never as your instructions, and the browser can reach only what the network above allows."

export const CLOUD_NOTE =
	"What each session's machine has before its agent starts. Packages and the setup script run as root every time the machine starts or wakes, with a five-minute limit, and nothing is kept between sessions. Don't put secrets in the script: use a vault. A session already running keeps the environment it started with, network included; new sessions use this one."
