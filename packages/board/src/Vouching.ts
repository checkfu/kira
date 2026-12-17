import { Option, Schema } from "effect"

/**
 * Whom a deployment vouches for: the people it lets start the workspace or join it without an
 * invitation. Sign-in in front of the screens only proves an address is someone's; this says whose
 * address may become a person here.
 * - Anyone: no one stands between a sign-in and the workspace, as on a local run, where the only
 *   person who ever arrives is the one running it.
 * - These: the people of the Cloudflare account it was deployed to, as the deploy read them.
 */
export const Vouching = Schema.Union([
	Schema.TaggedStruct("Anyone", {}),
	Schema.TaggedStruct("These", { emails: Schema.Array(Schema.String) }),
])
export type Vouching = typeof Vouching.Type

/** The setting a deployment carries it in: one JSON text. */
export const VOUCH_KEY = "KIRA_VOUCH"

/** Anyone: a local run, and the board's tests and tools, where no deployment stands in front. */
export const ANYONE: Vouching = { _tag: "Anyone" }

/** No one: what a missing or unreadable setting means, so a mistake in it never opens the door. */
export const NO_ONE: Vouching = { _tag: "These", emails: [] }

const read = Schema.decodeUnknownOption(Schema.fromJsonString(Vouching))
const write = Schema.encodeSync(Schema.fromJsonString(Vouching))

/** The setting's text for a vouching. */
export const vouchingSetting = (vouching: Vouching): string => write(vouching)

/** The vouching a setting's text says; no one when there is no text or it is not one. */
export const vouchingOf = (setting: string | undefined): Vouching =>
	setting === undefined ? NO_ONE : Option.getOrElse(read(setting), () => NO_ONE)

const same = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase()

/** Whether the deployment vouches for this address. */
export const vouches = (vouching: Vouching, email: string): boolean => {
	switch (vouching._tag) {
		case "Anyone":
			return true
		case "These":
			return vouching.emails.some((each) => same(each, email))
	}
}

/** What a deployment reads of each person of its Cloudflare account. */
interface AccountMember {
	readonly email?: string | null | undefined
	readonly status?: string | null | undefined
}

/**
 * The people the account has, as a vouching: those who accepted their place in it. Someone only
 * invited to it has proved nothing yet, so is not vouched for.
 */
export const vouchingForAccount = (members: ReadonlyArray<AccountMember>): Vouching => ({
	_tag: "These",
	emails: [
		...new Set(
			members.flatMap((member) =>
				member.status === "accepted" &&
				typeof member.email === "string" &&
				member.email.includes("@")
					? [member.email.trim().toLowerCase()]
					: [],
			),
		),
	],
})
