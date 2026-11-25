// What a failed operation call rejects with: the hub's error, with its issues by field.
import type { ErrorOut, IssueOut } from "./wire.gen";

export class CallFailed extends Error {
  readonly code: string;
  /** Each problem at its place in the arguments or settings; empty unless `code` is
   * `invalid_arguments`. */
  readonly issues: readonly IssueOut[];
  constructor(
    error: Pick<ErrorOut, "code" | "message"> &
      Partial<Pick<ErrorOut, "issues">>,
  ) {
    super(error.message);
    this.name = "CallFailed";
    this.code = error.code;
    this.issues = error.issues ?? [];
  }
}
