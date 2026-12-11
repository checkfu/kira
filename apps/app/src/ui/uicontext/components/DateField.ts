import { makeSegmentField } from "./dates/SegmentField.ts"

// DateField: a date typed part by part (month, day and year in the locale's order), with the arrow
// keys, paste of ISO or written dates, a clear button, min and max, days that can't be picked, and
// an error that says what's wrong. The caller owns the value, an ISO day or null.
//
//   DateField(h, {
//     props: { label: "Due date", value: model.due, today: model.today, min: "2026-01-01" },
//     onEmit: { Committed: ({ value }) => Msg.ChangedDue({ value }), RequestedOpen: () => undefined },
//   })

export { DateFieldProps, SegmentFieldEvents as DateFieldEvents } from "./dates/SegmentField.ts"
export {
	DateRange,
	IsoDate,
	IsoTime,
	UnavailableDates,
	formatDate,
	parseDate,
} from "./dates/DateMath.ts"

export const DateField = makeSegmentField("DateField", "date")
