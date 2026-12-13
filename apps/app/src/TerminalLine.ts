import type { Size } from "@kira/wire/Machine"
import { MAX_KEYS, readToPage } from "@kira/wire/Machine"

/**
 * What a page's terminal decides about its line to Kira, apart from drawing
 * it: how the line stands, what Kira's words change, and what of a person's
 * typing is sent. The element draws and holds the socket; every rule is here.
 *
 * The rule that matters most: someone watching a session that is not their
 * own sends no keys and does not size the terminal. Kira and the machine
 * each hold that rule too; here it means a watcher's page does not even try.
 */

export interface LineState {
	/** Whether the session's machine is reachable. */
	readonly online: boolean
	/** Whether this person may type. */
	readonly steer: boolean
	/** Why the terminal ended, once it has. */
	readonly ended: string | null
}

/** A line before Kira has said anything: nobody types into it. */
export const UNHEARD: LineState = { online: false, steer: false, ended: null }

/** How many times running Kira may refuse a line before the page stops asking. */
export const MAX_REFUSALS = 3

/** What the page does about words Kira sent. */
export interface Heard {
	readonly state: LineState
	/** Clear the screen: the machine came back, and what it sends next is the whole screen again. */
	readonly reset: boolean
	/** Draw the terminal at this size: its owner's, which a watcher cannot change. */
	readonly drawAt: Size | null
}

/** Kira's words on a page's line, and what they change. Words that cannot be read change nothing. */
export const heard = (state: LineState, text: string): Heard => {
	const words = readToPage(text)
	switch (words?._tag) {
		case "state": {
			return {
				state: { ...state, online: words.online, steer: words.steer },
				reset: words.online && !state.online,
				drawAt: null,
			}
		}
		case "sized": {
			return {
				state,
				reset: false,
				drawAt: state.steer ? null : { cols: words.cols, rows: words.rows },
			}
		}
		case "ended": {
			return { state: { ...state, ended: words.reason }, reset: false, drawAt: null }
		}
		case undefined: {
			return { state, reset: false, drawAt: null }
		}
	}
}

/**
 * What is sent of what a person typed: nothing from someone who only
 * watches, and from the person steering, their keys in pieces Kira takes (a
 * long paste is several).
 */
export const keysToSend = (
	state: LineState,
	typed: Uint8Array<ArrayBuffer>,
): ReadonlyArray<Uint8Array<ArrayBuffer>> => {
	if (!state.steer || typed.length === 0) {
		return []
	}
	const pieces: Array<Uint8Array<ArrayBuffer>> = []
	for (let from = 0; from < typed.length; from += MAX_KEYS) {
		pieces.push(typed.subarray(from, from + MAX_KEYS))
	}
	return pieces
}

/** Whether the page fits the terminal to itself: only the person steering does, or anyone while it is away. */
export const fitsToPage = (state: LineState): boolean => state.steer || !state.online

/** What the page does when its line closes. */
export interface Closed {
	readonly state: LineState
	readonly refusals: number
	/** Whether to dial again in a moment. */
	readonly again: boolean
}

/**
 * A line closed. One that ended is left alone; one Kira keeps refusing is
 * one this person may no longer open, and the page stops asking.
 */
export const closed = (state: LineState, refusals: number): Closed => {
	if (state.ended !== null) {
		return { state, refusals, again: false }
	}
	return refusals + 1 > MAX_REFUSALS
		? {
				state: {
					...state,
					online: false,
					steer: false,
					ended: "This session's terminal can't be opened any more.",
				},
				refusals: refusals + 1,
				again: false,
			}
		: { state: { ...state, online: false }, refusals: refusals + 1, again: true }
}

/**
 * What was kept of a terminal, as it is written into one to be read: each line ends as a
 * terminal ends lines. Kept text has line feeds alone, which would draw as a staircase.
 */
export const keptToDraw = (kept: string): string => kept.replaceAll(/\r?\n/gu, "\r\n")
