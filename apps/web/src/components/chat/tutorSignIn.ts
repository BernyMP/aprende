import type { OrchestrationV2ProviderFailureClass } from "@aprende/contracts";

/** Only a provider's explicit HTTP authentication failure belongs with the sign-in
 * banner. A local error, quota notice or a different failure still needs its own help. */
export function isTutorSignInFailure(
  kind: OrchestrationV2ProviderFailureClass | null | undefined,
  message: string | null | undefined,
) {
  return kind === "provider_error" && !!message && /\b401\s+Unauthorized\b/iu.test(message);
}
