import { Layer } from "effect"
import { FetchHttpClient } from "effect/http"
import { MachinesOnline, RefreshCode } from "./Code.ts"
import { KiraLayer } from "./Kira.ts"
import { GetDoor } from "./settings/Door.ts"
import { filePickerLayer } from "./ui/uicontext/components/FilePicker.core.ts"

/**
 * Every service the app's screens ask for, as the browser provides them. `app.run` takes exactly
 * these: a screen that asks for one more does not compile until it is here.
 */
export const Services = Layer.mergeAll(
	KiraLayer,
	GetDoor.layer,
	RefreshCode.layer,
	MachinesOnline.layer,
	// a browser has no system pickers: files come by a drop, a paste or the browser's own file
	// field, and a pick asked for anyway is answered "unavailable" rather than left unanswered
	filePickerLayer({}),
).pipe(Layer.provideMerge(FetchHttpClient.layer))
