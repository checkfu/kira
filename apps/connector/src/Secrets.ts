/** A text with what looks like a secret taken out: a value given to a name that says it is one, a
 * sign-in in a header or an address, and the long tokens services hand out. It knows the usual
 * shapes and no others, so what is left is still for the machine's own person alone. */
export const withoutSecrets = (text: string): string =>
	text
		.replaceAll(
			/-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?(?:-----END [A-Z ]*PRIVATE KEY-----|$)/gu,
			"[hidden]",
		)
		.replaceAll(
			/([\w-]*(?:key|token|secret|passw(?:or)?d|credential)[\w-]*["']?\s*[=:]\s*)(?:"[^"]*"|'[^']*'|[^\s"']+)/giu,
			"$1[hidden]",
		)
		.replaceAll(
			/(--[\w-]*(?:key|token|secret|passw(?:or)?d)[\w-]*\s+)(?:"[^"]*"|'[^']*'|[^\s"']+)/giu,
			"$1[hidden]",
		)
		.replaceAll(/\b(bearer|basic)\s+[\w.~+/=-]{8,}/giu, "$1 [hidden]")
		.replaceAll(/(:\/\/)[^\s/@]+@/gu, "$1[hidden]@")
		.replaceAll(/\b(?:sk|pk|rk|ghp|gho|ghs|github_pat|xox[a-z]|AKIA|eyJ)[\w.-]{12,}/gu, "[hidden]")
