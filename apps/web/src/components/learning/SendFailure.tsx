import { LearningError } from "@aprende/contracts";
import {
  type AtomCommandResult,
  isAtomCommandInterrupted,
  squashAtomCommandFailure,
} from "@aprende/client-runtime/state/runtime";
import * as Schema from "effect/Schema";
import { useState } from "react";

import { Button } from "../ui/button";

const isLearningError = Schema.is(LearningError);

/**
 * A card's last send to the tutor, when it failed. `attempt` runs a send and remembers what was
 * being sent if it fails, so the card can say so and offer exactly that again. The card keeps the
 * learner's work either way: drafts are cleared only by a send that succeeded.
 */
export function useSendFailure<Sent>() {
  const [failed, setFailed] = useState<{
    readonly sent: Sent;
    /** The server's reason when it answered with a refusal, rather than not being reached. */
    readonly refusal?: string;
  } | null>(null);
  const attempt = async <A, E>(sent: Sent, send: () => Promise<AtomCommandResult<A, E>>) => {
    setFailed(null);
    const result = await send();
    if (result._tag === "Failure" && !isAtomCommandInterrupted(result)) {
      const error = squashAtomCommandFailure(result);
      setFailed(isLearningError(error) ? { sent, refusal: error.message } : { sent });
    }
    return result;
  };
  return { failed, attempt };
}

/** Says a send failed and that nothing was lost, with the way to send it again. */
export function SendFailure<Sent>(props: {
  readonly failed: { readonly sent: Sent; readonly refusal?: string } | null;
  readonly onRetry: (sent: Sent) => void;
  /** What happened, when it was not an answer on its way to the tutor. */
  readonly message?: string;
}) {
  const { failed } = props;
  if (failed === null) return null;
  return (
    <p role="alert" className="flex flex-wrap items-center gap-x-3 gap-y-2 text-foreground text-sm">
      <span>
        {failed.refusal ??
          props.message ??
          "That did not reach your tutor. Your answer is still here."}
      </span>
      <Button type="button" size="sm" variant="outline" onClick={() => props.onRetry(failed.sent)}>
        Retry
      </Button>
    </p>
  );
}
