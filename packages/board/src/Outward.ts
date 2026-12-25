import { Schema } from "effect"

// Changes inside kira apply at once and can be undone. Whatever leaves kira is an outward action,
// and this one pure function decides every one: from the policy on the thing that holds it, and
// whether the actor is marked (its words may be from outside), it answers run, ask or refuse.
// Marking never turns an ask into a run. Who acts is an agent's session or an automation's run;
// a person's own click is the yes, so it never comes here.

/**
 * A policy, as stored and sent:
 * - "off": refused, always;
 * - "each": a person's yes first, every time;
 * - "ask": runs when clean, waits for a yes when marked (allow unless marked);
 * - "always": runs, marked or not.
 * A stored "ask" means allow unless marked: it kept the meaning it had before "each" and "off"
 * came, so what is stored still reads the same and nothing was rewritten. Of the answers, only an
 * automation's own (AutomationGet) carries a policy, so a page from before "each" and "off" fails
 * to read only an automation that holds one, never a list.
 */
export const OutwardPolicy = Schema.Literals(["off", "each", "ask", "always"])
export type OutwardPolicy = typeof OutwardPolicy.Type

/** What a policy answers for one outward action. */
export type Answer = "run" | "ask" | "refuse"

/** The whole table: four policies, marked or clean. */
export const answer = (policy: OutwardPolicy, marked: boolean): Answer => {
	switch (policy) {
		case "off":
			return "refuse"
		case "each":
			return "ask"
		case "ask":
			return marked ? "ask" : "run"
		case "always":
			return "run"
	}
}

/**
 * How much a bot that lives in kira does without asking, as its person chose:
 * - "careful": a yes first for each call out, but those set to always run;
 * - "usual": what it writes is marked as from outside, so what waits for a marked actor waits;
 * - "reviewed": as usual, but a call to an app that would wait is looked at by a second model first,
 *   and runs if that finds it safe and asked for (BotReviews.ts);
 * - "free": what it writes counts as its person's, until it reads something from outside.
 * None of them lets it do what its person turned off.
 */
export const BotMode = Schema.Literals(["careful", "usual", "reviewed", "free"])
export type BotMode = typeof BotMode.Type

/**
 * What a policy answers for a call of a bot in a mode. "review" stands only where a clean bot would
 * have asked every time: the reviewer never overrides "off", and never answers for a marked one.
 */
export const modeAnswer = (
	mode: BotMode,
	policy: OutwardPolicy,
	marked: boolean,
): Answer | "review" =>
	mode === "reviewed" && policy === "each" && !marked
		? "review"
		: answer(policy, marked || mode === "careful")

/** The kinds of outward action, each named where it goes out. */
type OutwardKind =
	/** a call to an outside tool */
	| "call"
	/** a push, a rewind, or opening, closing, reopening, readying or drafting a pull request */
	| "write"
	| "merge"
	/** an automation's outward step */
	| "step"
	/** kira's reply on a messenger */
	| "reply"

/** The policy each kind of action starts with, before a person changes it. */
export const startingPolicy = (
	kind: OutwardKind,
	how: {
		readonly readOnly?: boolean
		readonly fixed?: boolean
		/** an app action's effect, when the action is an API one with a snapshot that says */
		readonly effect?: "read" | "write" | "destructive"
	} = {},
): OutwardPolicy => {
	switch (kind) {
		case "call":
			return how.readOnly === true ? "ask" : "each"
		case "write":
			return "ask"
		case "merge":
			return "each"
		case "step":
			// an app action starts by what it does to the app: a read may go ahead, a write waits
			// for each run, something destructive waits for a yes every time
			if (how.effect === "read") {
				return "always"
			}
			if (how.effect === "write") {
				return "each"
			}
			if (how.effect === "destructive") {
				return "ask"
			}
			return how.fixed === true ? "always" : "ask"
		case "reply":
			return "ask"
	}
}

/** The strictest of several policies: what one step that holds them all answers to. */
export const strictest = (policies: ReadonlyArray<OutwardPolicy>): OutwardPolicy =>
	OutwardPolicy.literals.find((policy) => policies.includes(policy)) ?? "always"

/** A policy in words, for a person picking one. */
export const POLICY_WORDS: Readonly<Record<OutwardPolicy, string>> = {
	off: "Off",
	each: "Ask every time",
	ask: "Allow unless marked",
	always: "Always allow",
}
