import * as Domain from "@alchemy.run/domain"
import { Email } from "../Email.ts"

/** Work goes only to an active person (AssigneeIsAPerson). */
export class NotActive extends Domain.Rejection(
	"NotActive",
	{ email: Email },
	{ description: "That person hasn't joined the workspace." },
) {}
