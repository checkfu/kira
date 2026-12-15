/**
 * Whether a date field holds some of a date and not all of it: its parts are part typed, so it
 * has no value, as an empty one has none, yet is not empty. A browser says so as `badInput`.
 */
export const halfTyped = (field: unknown): boolean =>
	typeof field === "object" &&
	field !== null &&
	"validity" in field &&
	typeof field.validity === "object" &&
	field.validity !== null &&
	"badInput" in field.validity &&
	field.validity.badInput === true
