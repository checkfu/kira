/**
 * What looks like a secret: what stands before it, then the secret. A value given to a name that says it is
 * one, a sign-in in a header or an address, and the long tokens services hand out. A name is read from its
 * first letter and is under 200 long: tried at each letter of a long word, such as a file an agent printed
 * in base64, it held up every session on the machine.
 */
const SECRETS = [
	/()(-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?(?:-----END [A-Z ]*PRIVATE KEY-----|$))/gu,
	/((?<![\w-])(?![\w-]{200})[\w-]*(?:key|token|secret|passw(?:or)?d|credential)[\w-]*["']?\s*[=:]\s*)("[^"]*"|'[^']*'|[^\s"']+)/giu,
	/((?<![\w-])(?![\w-]{200})--[\w-]*(?:key|token|secret|passw(?:or)?d)[\w-]*\s+)("[^"]*"|'[^']*'|[^\s"']+)/giu,
	/(\b(?:bearer|basic)\s+)([\w.~+/=-]{8,})/giu,
	/(:\/\/)([^\s/@]+)(?=@)/gu,
	/()(\b(?:sk|pk|rk|ghp|gho|ghs|github_pat|xox[a-z]|AKIA|eyJ)[\w.-]{12,})/gu,
]

/** A text with what looks like a secret taken out. It knows the usual shapes and no others, so what is
 * left is still for the machine's own person alone. */
export const withoutSecrets = (text: string): string =>
	SECRETS.reduce((left, secret) => left.replaceAll(secret, "$1[hidden]"), text)

/** Words given where a secret is that are none: hidden wherever they stand, a text could not be read. */
const PLAIN = new Set([
	..."true false null none undefined auto default test bearer basic hidden".split(" "),
])

/** The secrets in some texts, as they may stand again without what says they are one. */
const secretsIn = (texts: ReadonlyArray<string>): ReadonlySet<string> => {
	const found = new Set<string>()
	for (const text of texts) {
		SECRETS.reduce(
			(left, secret) =>
				left.replaceAll(secret, (_all: string, before: string, value: string) => {
					const bare = value.replaceAll(/^["']|["']$/gu, "")
					// a value with no quotes was read to the next space: a shell ends it sooner. Of a sign-in
					// in an address, what comes after the name
					const first = /^[^;|&<>()`,]+/u.exec(bare)?.[0] ?? ""
					for (const word of [bare, before === "://" ? bare.slice(bare.indexOf(":") + 1) : first]) {
						if (word.length >= 4 && !PLAIN.has(word.toLowerCase())) {
							found.add(word)
						}
					}
					return `${before}[hidden]`
				}),
			text,
		)
	}
	return found
}

const withoutWords = (text: string, words: ReadonlySet<string>): string =>
	text.replaceAll(/"[^"]*"|'[^']*'|[^\s"'`;|&<>()=,]+/gu, (said) => {
		const quote = /^["']/u.exec(said)?.[0]
		const bare = quote === undefined ? said : said.slice(1, -1)
		if (words.has(bare)) {
			return "[hidden]"
		}
		return quote === undefined
			? said.replaceAll(/[^:@/]+/gu, (part) =>
					words.has(part)
						? "[hidden]"
						: part.replaceAll(/[\w-]+/gu, (word) =>
								words.has(word)
									? "[hidden]"
									: // `-pvalue`, as some programs take one
										/^-\w/u.test(word) && words.has(word.slice(2))
										? `${word.slice(0, 2)}[hidden]`
										: word,
							),
				)
			: `${quote}${withoutWords(bare, words)}${quote}`
	})

/**
 * Takes the secrets of some texts that are said together out of each, wherever they stand again too: a
 * command may give one to a name and then use it. For everybody's eyes only, as it may hide too much.
 */
export const hidingIn = (texts: ReadonlyArray<string>): ((text: string) => string) => {
	const secrets = secretsIn(texts)
	return (text) =>
		secrets.size === 0 ? withoutSecrets(text) : withoutWords(withoutSecrets(text), secrets)
}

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
