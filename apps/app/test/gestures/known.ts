// The scenarios that fail on the code as it stands, by the finding they serve. Each pull request
// that fixes a finding deletes its line here, says so in its body, and leaves the scenarios green.
// The suite fails when a failure is not listed here, and when a finding here fails no scenario of
// its own any more: its fix has landed, and the line is past due.

/** A finding still open, by its id, and the sentence of what its scenarios serve. */
export interface Known {
	readonly [finding: string]: string
}

export const known: Known = {
	// a small shape's own corners still reach its middle at a finger's zoom, so a press that
	// means to move it takes the corner instead; the edge bands themselves lie outside now
	W4: "the handles cover a small or thin shape, so its middle resizes",
	// every kind must move from its middle once picked: the sweep shares the findings above
	I5: "a picked shape must move from its middle: the sweep shares W1 and W4",
	// a layer drawn on empty canvas is wrapped in a stacking frame only it fills (#850), so a drag
	// of it reorders instead of carrying
	D1: "a layer drawn on empty canvas is wrapped in a frame a drag cannot carry",
	// a drag among a frame's flow says where it will drop only when it is let go
	D3: "a drag in a frame says where it will drop only when it is let go",
	// a layer under its own handles is resized by a press that means to carry it
	D4: "a thin layer is covered by its own handles, and a press resizes",
}
