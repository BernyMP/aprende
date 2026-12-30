import type {
  OrchestrationV2ProviderFailureClass,
  ProviderInstanceId,
  ServerProvider,
} from "@aprende/contracts";

/** Only a provider's explicit HTTP authentication failure belongs with the sign-in
 * banner. A local error, quota notice or a different failure still needs its own help. */
export function isTutorSignInFailure(
  kind: OrchestrationV2ProviderFailureClass | null | undefined,
  message: string | null | undefined,
) {
  return kind === "provider_error" && !!message && /\b401\s+Unauthorized\b/iu.test(message);
}

/** An unrelated ready account can start a new goal but cannot resume this one. */
export function isReconnectedTutor(
  provider: ServerProvider | null | undefined,
  instanceId: ProviderInstanceId,
) {
  return (
    !!provider &&
    provider.instanceId === instanceId &&
    provider.enabled &&
    provider.status === "ready" &&
    provider.auth.status === "authenticated"
  );
}
