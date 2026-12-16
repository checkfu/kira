// The scenarios that fail on the code as it stands, by the finding they serve. Each pull request
// that fixes a finding deletes its line here, says so in its body, and leaves the scenarios green.
// The suite fails when a failure is not listed here, and when a finding here fails no scenario of
// its own any more: its fix has landed, and the line is past due.

export const known: Record<string, string> = {
	// an empty shape is picked only on a band round its line, and a press-drag there marquees
	// (WB-17, c0475d3a); once picked, dragging its middle works only on bare page
	W1: "an empty shape is picked only beside its line, and a drag from its middle marquees",
	// a picked shape lets go of the selection when the press lands on what is under it
	W2: "a picked shape in a frame or over another shape is let go of, and the press starts over",
	// the group a member belongs to is not known at the press
	W3: "a picked group is let go of when the drag starts on a member",
	// the selection's edge bands cover the shape's own edge, and a thin shape's middle (DOM lines
	// over the shapes, and `handleAt` never shipped)
	W4: "the edge handles cover what is picked, so its inside resizes",
	// the hit strokes are in world units inside the plane, so they thin out with the zoom
	W5: "lines and ink thin out with the zoom, and a press beside them misses",
	// a filled ellipse or diamond is found on its whole box
	W6: "a filled ellipse or diamond is its box, and its empty corners hide what is under it",
	// every kind must move from its middle once picked (the sweep shares the findings above)
	I5: "a picked shape must move from its middle: the sweep shares W1, W4 and W5",
	// a layer drawn on empty canvas is wrapped in a stacking frame only it fills (#850), so a drag
	// of it reorders instead of carrying
	D1: "a layer drawn on empty canvas is wrapped in a frame a drag cannot carry",
	// a drag among a frame's flow says where it will drop only when it is let go
	D3: "a drag in a frame says where it will drop only when it is let go",
	// a layer under its own handles is resized by a press that means to carry it
	D4: "a thin layer is covered by its own handles, and a press resizes",
}
