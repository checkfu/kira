import { Layer } from "effect"
import { filePickerLayer } from "../src/ui/uicontext/components/FilePicker.core.ts"

// What a record's page asks for outside the board: the system's file picker.
// It is not used by a test that doesn't press it.

/** A world's services, with what a record's page needs from outside the board. */
export const withOutside = <A, E>(layer: Layer.Layer<A, E>) =>
	filePickerLayer({}).pipe(Layer.provideMerge(layer))
