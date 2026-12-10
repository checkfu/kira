import * as Domain from "@alchemy.run/domain"
import { Email } from "../Email.ts"

export class NotAMember extends Domain.Rejection("NotAMember", { email: Email }) {}
