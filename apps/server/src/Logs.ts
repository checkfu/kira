import * as Arr from "effect/Array"
import * as Formatter from "effect/Formatter"
import * as UrlParams from "effect/http/UrlParams"
import * as Layer from "effect/Layer"
import * as Logger from "effect/Logger"
import * as Predicate from "effect/Predicate"

/**
 * One log call as one line of JSON, so each field can be asked for by name where the logs are
 * kept. The fields given beside the words and the ones annotated around the work sit side by
 * side: `session` is `session` however it got there.
 */
const logLine: Logger.Logger<unknown, string> = Logger.make((options) => {
	const { annotations, cause, level, timestamp } = Logger.formatStructured.log(options)
	const said: ReadonlyArray<unknown> = Arr.ensure(options.message)
	const [words, ...beside] = said
	const errors = beside.filter((each) => each instanceof Error)
	const fields = beside.flatMap((each) =>
		Predicate.isObject(each) && !(each instanceof Error) ? Object.entries(each) : [],
	)
	return Formatter.formatJson({
		...annotations,
		...Object.fromEntries(fields),
		...(errors.length === 0 ? {} : { error: errors.map(String).join("\n") }),
		...(cause === undefined ? {} : { cause }),
		// last, so no field takes their place
		message: String(words),
		level,
		timestamp,
	})
})

/**
 * What kira's server logs to: a line of JSON at the console's own level, so an error is one where
 * the logs are read, and an event on the span it was logged in. No span, and no error of a call out,
 * says what a query held: a sign-in's code comes in one, and a signed address is one.
 */
export const jsonLogs = Layer.mergeAll(
	Logger.layer([Logger.withLeveledConsole(logLine), Logger.tracerLogger]),
	Layer.succeed(UrlParams.CurrentRedactedNames)([/^/u]),
)
