/** Each place a text may hold a secret, given to `hide` as what comes before the secret, and the secret. */
const hiding =
	(hideKey: (block: string) => string, hide: (value: string) => string) =>
	(text: string): string =>
		text
			.replaceAll(
				/-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?(?:-----END [A-Z ]*PRIVATE KEY-----|$)/gu,
				(block) => hideKey(block),
			)
			.replaceAll(
				/([\w-]*(?:key|token|secret|passw(?:or)?d|credential)[\w-]*["']?\s*[=:]\s*)("[^"]*"|'[^']*'|[^\s"']+)/giu,
				(_all, before: string, value: string) => `${before}${hide(value)}`,
			)
			.replaceAll(
				/(--[\w-]*(?:key|token|secret|passw(?:or)?d)[\w-]*\s+)("[^"]*"|'[^']*'|[^\s"']+)/giu,
				(_all, before: string, value: string) => `${before}${hide(value)}`,
			)
			.replaceAll(/\b(bearer|basic)\s+[\w.~+/=-]{8,}/giu, "$1 [hidden]")
			.replaceAll(/:\/\/([^\s/@]+)@/gu, (_all, value: string) => `://${hide(value)}@`)
			.replaceAll(
				/\b(?:sk|pk|rk|ghp|gho|ghs|github_pat|xox[a-z]|AKIA|eyJ)[\w.-]{12,}/gu,
				"[hidden]",
			)

/** A text with what looks like a secret taken out: a value given to a name that says it is one, a
 * sign-in in a header or an address, and the long tokens services hand out. It knows the usual
 * shapes and no others, so what is left is still for the machine's own person alone. */
export const withoutSecrets = hiding(
	() => "[hidden]",
	() => "[hidden]",
)

/** What a shell would run, or go on after, in a value; or a value that is the path of something to run. */
const RUNS = /[\s`;|&<>]|\$[({]|^["']?[./~]/u

/**
 * The same, of what a person is asked to allow. A name such as `token` is the asker's to pick, so a
 * value that a shell could run is shown: a yes is for what the card says. Of a key only its long lines
 * go, as a command may stand between them.
 */
export const withoutPlainSecrets = hiding(
	(block) => block.replaceAll(/(?<![\w+/=.-])[\w+][\w+/=]{39,}/gu, "[hidden]"),
	(value) => (RUNS.test(value) ? value : "[hidden]"),
)
