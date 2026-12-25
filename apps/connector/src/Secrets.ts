/** A text with what looks like a secret taken out: a value given to a name that says it is one, a
 * sign-in in a header or an address, and the long tokens services hand out. It knows the usual
 * shapes and no others, so what is left is still for the machine's own person alone. A name is read
 * from its first letter and is under 200 long: tried at each letter of a long word, such as a file an
 * agent printed in base64, it held up every session on the machine. */
export const withoutSecrets = (text: string): string =>
	text
		.replaceAll(
			/-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?(?:-----END [A-Z ]*PRIVATE KEY-----|$)/gu,
			"[hidden]",
		)
		.replaceAll(
			/((?<![\w-])(?![\w-]{200})[\w-]*(?:key|token|secret|passw(?:or)?d|credential)[\w-]*["']?\s*[=:]\s*)(?:"[^"]*"|'[^']*'|[^\s"']+)/giu,
			"$1[hidden]",
		)
		.replaceAll(
			/((?<![\w-])(?![\w-]{200})--[\w-]*(?:key|token|secret|passw(?:or)?d)[\w-]*\s+)(?:"[^"]*"|'[^']*'|[^\s"']+)/giu,
			"$1[hidden]",
		)
		.replaceAll(/\b(bearer|basic)\s+[\w.~+/=-]{8,}/giu, "$1 [hidden]")
		.replaceAll(/(:\/\/)[^\s/@]+@/gu, "$1[hidden]@")
		.replaceAll(/\b(?:sk|pk|rk|ghp|gho|ghs|github_pat|xox[a-z]|AKIA|eyJ)[\w.-]{12,}/gu, "[hidden]")

/** Whether a value can only be a key: long, and letters and digits mixed as no word or path has them. */
const isRandom = (value: string): boolean =>
	/^AKIA(?=[A-Z]*\d)[A-Z\d]{16}$/u.test(value) ||
	(!/^[./~]/u.test(value) &&
		value
			.split(/[-_./~]/u)
			.some((part) => part.length >= 16 && (part.match(/[a-z]\d|\d[a-z]/giu) ?? []).length >= 3))

/** Each place a key is given in: what says it is one, then the key, with nothing in it a shell acts on. */
const GIVEN = [
	/((?<![\w-])(?![\w-]{200})[\w-]*(?:key|token|secret|passw(?:or)?d|credential)[\w-]*["']?\s*[=:]\s*["']?)([\w+/=.~-]{20,})(?=$|[\s"',;)}&|])/giu,
	/((?<![\w-])(?![\w-]{200})--[\w-]*(?:key|token|secret|passw(?:or)?d)[\w-]*\s+["']?)([\w+/=.~-]{20,})(?=$|[\s"',;)}&|])/giu,
	/(\bauthorization["']?\s*:\s*["']?bearer\s+)([\w+/=.~-]{20,})(?=$|[\s"',;)}&|])/giu,
	/(:\/\/(?:[\w.-]+:)?)([\w+.~-]{20,})(?=@)/gu,
]

/** A name for what is run or opened, whatever else it says it is. */
const NAMES_A_PROGRAM = /cmd|command|exec|program|script|helper|hook|shell|path|file|bin/iu

/** How often a text holds some words. */
const times = (text: string, words: string): number => text.split(words).length - 1

/**
 * What a person is asked to allow, with only the keys in it taken out. A yes is for what the card says,
 * so whatever might run is shown, and what is in doubt is shown: they are who the key belongs to. A key
 * goes only where it is given to something that names it, looks like nothing else, and is not used again,
 * by itself or by its name, as what runs could be made of it. Of a private key its long lines go.
 */
export const withoutKeys = (text: string): string =>
	GIVEN.reduce(
		(left, given) =>
			left.replaceAll(given, (all: string, before: string, value: string) => {
				const name = /^([\w-]+)["']?\s*[=:]/u.exec(before)?.[1]
				const again = times(text, value) > 1 || (name !== undefined && times(text, name) > 1)
				return again || NAMES_A_PROGRAM.test(before) || !isRandom(value) ? all : `${before}[hidden]`
			}),
		text.replaceAll(
			/-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?(?:-----END [A-Z ]*PRIVATE KEY-----|$)/gu,
			(block) =>
				block.replaceAll(/(?<=\n|\\n)[A-Za-z\d+/]{60,76}(?=\r?\n|\\n)/gu, (line) =>
					isRandom(line) ? "[hidden]" : line,
				),
		),
	)

/** Each place a value of any kind is given to what says it is a secret. An unquoted one ends where a shell would end it. */
const GIVEN_PLAIN = [
	/((?<![\w-])(?![\w-]{200})([\w-]*(?:key|token|secret|passw(?:or)?d|credential)[\w-]*)["']?\s*[=:]\s*)("[^"]*"|'[^']*'|[^\s"'`;|&<>()]+)/giu,
	/((?<![\w-])(?![\w-]{200})(--[\w-]*(?:key|token|secret|passw(?:or)?d)[\w-]*)\s+)("[^"]*"|'[^']*'|[^\s"'`;|&<>()]+)/giu,
	/(\b(authorization)["']?\s*:\s*["']?(?:bearer|basic)\s+)([\w.~+/=-]{8,})/giu,
	/((:\/\/))([^\s/@"'`;|&<>()]+)(?=@)/gu,
]

/** Whether a shell would make something else of a value, or it is the path of something to run. */
const isMadeOf = (value: string): boolean =>
	/^["']?[./~]/u.test(value) || (!value.startsWith("'") && /[$`\\]/u.test(value))

/**
 * The same, where others read the ask too: everybody in a workspace can open a coding session. So a plain
 * value given to a name that says it is a secret goes as well, and a long token wherever it stands. What a
 * shell would run is shown all the same, and so is a value whose name or self is used again.
 */
export const withoutSecretsGiven = (text: string): string => {
	const words = new Map<string, number>()
	for (const word of text.split(/[\s"'`;|&<>()=]+/u)) {
		words.set(word, (words.get(word) ?? 0) + 1)
	}
	/** every name but where something is given to it */
	const used = new Set(
		Array.from(text.matchAll(/(?<!\w)\w+(?!\w|["']?\s*[=:])/gu), ([name]) => name),
	)
	return GIVEN_PLAIN.reduce(
		(left, given) =>
			left.replaceAll(given, (all: string, before: string, name: string, value: string) => {
				const isUsed = used.has(name) || (words.get(value.replaceAll(/^["']|["']$/gu, "")) ?? 0) > 1
				return isUsed || NAMES_A_PROGRAM.test(name) || isMadeOf(value) ? all : `${before}[hidden]`
			}),
		withoutKeys(text),
	).replaceAll(/\b(?:sk|pk|rk|ghp|gho|ghs|github_pat|xox[a-z]|AKIA|eyJ)[\w.-]{12,}/gu, (word) =>
		isRandom(word) ? "[hidden]" : word,
	)
}
