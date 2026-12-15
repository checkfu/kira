import { Schema } from "effect"

// Where a session starts from, when it is not the project's base branch: a branch its person names,
// or a pull request's own branch. A name reaches git on a machine as one argument, never as part of
// a command line a shell reads, and the machine checks it again before it does: so what a name may
// be is narrow, and it can never look like an option.

/** The longest branch name taken. */
export const REF_NAME_MOST = 200

/**
 * What git itself refuses in a branch name (`git check-ref-format --branch`): control characters
 * and a space, `~ ^ : ? * [ \\`, and so `@{` and `..` below. Nothing else is: `+`, `@` and `#` are real
 * branch names' characters.
 */
const GIT_REFUSES = /[~^:?*[\\]/u
/** A space, or a control character before or after the printed ones. */
const isUnprinted = (letter: string) => letter <= " " || letter === "\u007F"
/**
 * What Kira refuses beyond git: quotes and the characters a shell reads. Names go as arguments and
 * never into a command line, so these are a second wall, not the first; no real branch has one.
 */
const SHELL_READS = /["'`$;|&<>()!]/u

/**
 * Whether `name` is a branch name safe to hand to git as an argument: what `git check-ref-format
 * --branch` allows (no `..`, no `@{`, not `@` alone, no part empty or beginning with a dot or ending
 * `.lock`, no trailing slash or dot), never beginning with a dash, at most `REF_NAME_MOST` long, and
 * without the quotes and shell characters above. The server and the machine both run this one.
 */
export const isRefName = (name: string): boolean =>
	name.length > 0 &&
	name.length <= REF_NAME_MOST &&
	!name.startsWith("-") &&
	name !== "@" &&
	!GIT_REFUSES.test(name) &&
	!Array.from(name).some(isUnprinted) &&
	!SHELL_READS.test(name) &&
	!name.includes("..") &&
	!name.includes("@{") &&
	!name.endsWith("/") &&
	!name.endsWith(".") &&
	name.split("/").every((part) => part !== "" && !part.startsWith(".") && !part.endsWith(".lock"))

export const RefName = Schema.String.check(
	Schema.makeFilter((name) => isRefName(name) || "Not a branch name this can start from"),
)

/** A pull request's number: what the code host numbers them with. */
const PullNumber = Schema.Int.check(
	Schema.isGreaterThanOrEqualTo(1),
	Schema.isLessThanOrEqualTo(10_000_000),
)

/**
 * Where a session starts from, as it is kept: a branch (its work branches off the tip the machine
 * fetches), or a pull request (its own branch is worked on; `fork`: its head is in another repository,
 * so it is someone else's code).
 */
export const SessionBase = Schema.Union([
	Schema.Struct({ kind: Schema.Literal("branch"), name: RefName }),
	Schema.Struct({
		kind: Schema.Literal("pull"),
		number: PullNumber,
		branch: RefName,
		fork: Schema.Boolean,
	}),
])
export type SessionBase = typeof SessionBase.Type

/**
 * Whose code a session starts from: its own team's, or someone else's. Only a pull request from a
 * fork is someone else's; a pull request whose host did not say is taken for one (see StartFrom). The
 * one thing that decides what a session may be given of the project: its secrets and its access.
 */
export const trustOf = (base: SessionBase | null): "own" | "foreign" =>
	base !== null && base.kind === "pull" && base.fork ? "foreign" : "own"

/** A start in words, as a chip or a line says it. */
export const baseWords = (base: SessionBase): string =>
	base.kind === "branch"
		? base.name
		: `pull request #${base.number} (${base.branch}${base.fork ? ", from a fork" : ""})`
