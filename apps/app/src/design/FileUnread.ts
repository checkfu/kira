import type { AsyncResult } from "effect/reactivity"
import { readFailed, refusedAs } from "../kira.ts"

// What a design's or a whiteboard's page has in place of its canvas while it has none to draw.
// A file that is gone and a read that failed are said in words: a blank canvas reads as an
// empty file, and a person would start drawing on nothing.

/**
 * Why there is no canvas to draw, from the file's read and its canvas's:
 * - "none": the board says there is no such file;
 * - "failed": a read failed for any other reason, and can be tried again;
 * - "loading": nothing has failed, the answer is not here yet.
 */
export const unread = (
	file: AsyncResult.AsyncResult<unknown, unknown>,
	canvas: AsyncResult.AsyncResult<unknown, unknown>,
): "none" | "failed" | "loading" =>
	refusedAs(file, "NotFound") || refusedAs(canvas, "NotFound")
		? "none"
		: readFailed(file) || readFailed(canvas)
			? "failed"
			: "loading"
