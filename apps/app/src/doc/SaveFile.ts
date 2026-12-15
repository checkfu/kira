import { Effect, Schema } from "effect"
import { AppCommand } from "../AppCommand.ts"
import { fileSrc } from "./Pictures.ts"

/**
 * Downloads a stored file, as a click on a link marked so does. Its address is the server's and no
 * page of the app: followed as a link, it would open the app's own "There's no such page".
 */
export const SaveFile = AppCommand.make(
	"doc/SaveFile",
	{ args: { file: Schema.String } },
	({ file }) =>
		Effect.sync(() => {
			const link = document.createElement("a")
			link.href = fileSrc(file)
			// the name is the server's to say
			link.download = ""
			link.click()
		}),
)
