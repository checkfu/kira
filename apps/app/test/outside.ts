import { Layer } from "effect"
import { FetchHttpClient } from "effect/http"
import { MachinesOnline } from "../src/Code.ts"
import { filePickerLayer } from "../src/ui/uicontext/components/FilePicker.core.ts"

// What a record's page asks for outside the board: which machines are online (its code chips)
// and the system's file picker. Neither is used by a test that doesn't press them.

/** A world's services, with the two a record's page needs from outside the board. */
export const withOutside = <A, E>(layer: Layer.Layer<A, E>) =>
	Layer.mergeAll(
		MachinesOnline.layer.pipe(Layer.provide(FetchHttpClient.layer)),
		filePickerLayer({}),
	).pipe(Layer.provideMerge(layer))
