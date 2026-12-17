// The scenarios that fail on the code as it stands, by the finding they serve. Each pull request
// that fixes a finding deletes its line here, says so in its body, and leaves the scenarios green.
// The suite fails when a failure is not listed here, and when a finding here fails no scenario of
// its own any more: its fix has landed, and the line is past due.

/** A finding still open, by its id, and the sentence of what its scenarios serve. */
export interface Known {
	readonly [finding: string]: string
}

export const known: Known = {
	// a small shape's own middle is still the handles' or a second press's: a press that means
	// to move it resizes it, and a picked tiny stroke or connector takes the second press at the
	// same point for words or a label instead of the carry
	W4: "a small shape is covered by its handles, and a tiny stroke's or connector's second press starts words or a label",
	// a picked stroke of ink takes the second press at the same point as its label's, not a
	// carry, at 100% and closer
	I5: "a picked stroke of ink's second press at the same point starts its label, so the drag does not carry it",
	// a layer drawn on empty canvas is sometimes wrapped in a stacking frame only it fills
	// (#850) before the drag begins, and the frame lays it out instead of the drag carrying it
	D1: "a rectangle drawn on empty canvas is sometimes laid out by the frame that wraps it, so the drag does not carry it",
	// a layer drawn on empty canvas is wrapped in a stacking frame only it fills (#850), so a drag
	// among a frame's flow says where it will drop only when it is let go; the runner's read finds
	// no layer of the seeded card when the acts begin
	D3: "the seeded card's layers are not found when the acts begin, so the drag never says where it will drop",
	// a layer under its own handles is resized by a press that means to carry it; the runner's
	// read finds no seeded divider when the acts begin
	D4: "the seeded divider is not found when the acts begin, so it is never carried",
}
