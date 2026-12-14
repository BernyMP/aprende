import {
  AuthOrchestrationOperateScope,
  AuthOrchestrationReadScope,
  AuthSettingsWriteScope,
  AuthTerminalOperateScope,
  type AuthEnvironmentScope,
} from "./auth.ts";
import { ORCHESTRATION_V2_WS_METHODS } from "./orchestrationV2.ts";
import { WS_METHODS } from "./rpc.ts";

/** Incremental client enforcement; the server still authorizes every request. */
export const CLIENT_GUARDED_RPC_SCOPES = {
  [WS_METHODS.serverRunStorageCleanup]: AuthSettingsWriteScope,
  [WS_METHODS.serverCheckOtlpEndpoint]: AuthSettingsWriteScope,
  [WS_METHODS.serverRefreshProviders]: AuthOrchestrationReadScope,
  [WS_METHODS.projectsCreateFromThread]: AuthOrchestrationOperateScope,

  [WS_METHODS.learningAnswer]: AuthOrchestrationOperateScope,
  [WS_METHODS.learningRevealHint]: AuthOrchestrationOperateScope,
  [WS_METHODS.learningSubmitSolution]: AuthOrchestrationOperateScope,
  [WS_METHODS.learningSubmitSequence]: AuthOrchestrationOperateScope,
  // Runs the tutor's check command on the learner's machine, like their own terminal.
  [WS_METHODS.learningRunCheck]: AuthOrchestrationOperateScope,
  // A practice terminal is an interactive shell in the problem's folder.
  [WS_METHODS.learningTerminalOpen]: AuthTerminalOperateScope,
  [WS_METHODS.learningTerminalWrite]: AuthTerminalOperateScope,
  [WS_METHODS.learningTerminalResize]: AuthTerminalOperateScope,
  [WS_METHODS.learningTerminalClose]: AuthTerminalOperateScope,
  [WS_METHODS.learningSetTutorPrompt]: AuthSettingsWriteScope,
  [WS_METHODS.learningSetProfile]: AuthSettingsWriteScope,
  [WS_METHODS.learningGradeSprintCard]: AuthOrchestrationOperateScope,
  [WS_METHODS.learningSnoozeReview]: AuthOrchestrationOperateScope,
  [WS_METHODS.learningEditProposition]: AuthOrchestrationOperateScope,
  [WS_METHODS.learningDeletePropositions]: AuthOrchestrationOperateScope,
  [WS_METHODS.learningRestorePropositions]: AuthOrchestrationOperateScope,
  [WS_METHODS.learningMergePropositions]: AuthOrchestrationOperateScope,
  [WS_METHODS.learningUnmergeProposition]: AuthOrchestrationOperateScope,
  [WS_METHODS.learningEditOutline]: AuthOrchestrationOperateScope,
  [WS_METHODS.learningResolveProposal]: AuthOrchestrationOperateScope,
  [WS_METHODS.learningUndoMapChange]: AuthOrchestrationOperateScope,
  [WS_METHODS.learningSetLessonTopic]: AuthOrchestrationOperateScope,
  [WS_METHODS.learningSetSessionMode]: AuthOrchestrationOperateScope,
  [WS_METHODS.learningSetOpeningContext]: AuthOrchestrationOperateScope,
  [WS_METHODS.learningSetNotebookGoal]: AuthOrchestrationOperateScope,
  [ORCHESTRATION_V2_WS_METHODS.stopWorkflow]: AuthOrchestrationOperateScope,
  // Force stop kills agent processes, as Stop on a terminal does.
  [ORCHESTRATION_V2_WS_METHODS.forceStopThread]: AuthOrchestrationOperateScope,
} as const;
export type ClientGuardedRpcTag = keyof typeof CLIENT_GUARDED_RPC_SCOPES;

export function clientRpcRequiredScopes(method: string): readonly AuthEnvironmentScope[] {
  return Object.hasOwn(CLIENT_GUARDED_RPC_SCOPES, method)
    ? [CLIENT_GUARDED_RPC_SCOPES[method as ClientGuardedRpcTag]]
    : [];
}
