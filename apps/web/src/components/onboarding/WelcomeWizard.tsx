import type { EnvironmentConnectionPresentation } from "@aprende/client-runtime/connection";
import { useAtomValue } from "@effect/atom-react";
import type { EnvironmentId, ServerConfig, ServerProvider } from "@aprende/contracts";
import {
  isAtomCommandInterrupted,
  squashAtomCommandFailure,
} from "@aprende/client-runtime/state/runtime";
import { isManagedDriverAllowed, ProviderDriverKind } from "@aprende/contracts";
import { Atom } from "effect/reactivity";
import { ArrowRightIcon, CheckIcon, ChevronRightIcon, LinkIcon, MonitorIcon } from "lucide-react";
import { useEffect, useRef, useState } from "react";

import { useCopyToClipboard } from "../../hooks/useCopyToClipboard";
import { PRIVACY_POLICY_URL } from "../../legalLinks";
import { completeOnboarding } from "../../onboarding/firstRun";
import {
  getOnboardingProviderState,
  type OnboardingProviderState,
  resolveOnboardingProviderInstallCommand,
  resolveOnboardingProviderLoginCommand,
  selectOnboardingProvidersByDriver,
} from "../../onboarding/providerReadiness.logic";
import { useEnvironments, usePrimaryEnvironmentId } from "../../state/environments";
import { resolveOnboardingSetup } from "../../onboarding/targetEnvironment.logic";
import { serverEnvironment } from "../../state/server";
import { useAtomCommand } from "../../state/use-atom-command";
import { connectPairing } from "../../connection/onboarding";
import { getProviderStatusMessage } from "../chat/ProviderStatusBanner";
import { ProviderInstanceIcon } from "../chat/ProviderInstanceIcon";
import { useNewNotebook } from "../learning/useNewNotebook";
import { AppLogo } from "../AppMark";
import { Alert, AlertDescription } from "../ui/alert";
import { Button } from "../ui/button";
import { CommandBlock } from "../CommandBlock";
import { Collapsible, CollapsiblePanel, CollapsibleTrigger } from "../ui/collapsible";
import { Input } from "../ui/input";
import { ScrollArea } from "../ui/scroll-area";
import { WizardPanel, WizardSteps, WizardPopup, WizardHeader } from "../ui/wizard";
import { Dialog } from "../ui/dialog";
import { toastManager } from "../ui/toast";
import { cn } from "../../lib/utils";

type WelcomeStep = "connect" | "tutor" | "topic";

const STEP_LABELS: Record<WelcomeStep, string> = {
  connect: "Connect",
  tutor: "Your tutor",
  topic: "What to learn",
};

/**
 * First-run setup: pair this browser when it has no aprende of its own, show the tutor apps the
 * learner already has, then start their first notebook from what they want to learn. Notebooks are
 * created only where aprende runs, so a paired browser's setup ends at the tutor step.
 */
export function WelcomeWizard({
  localAvailable,
  onDone,
}: {
  readonly localAvailable: boolean;
  /** Setup is finished without a notebook; the learner lands on the notebooks home. */
  readonly onDone: () => void | Promise<void>;
}) {
  const steps: ReadonlyArray<WelcomeStep> = localAvailable
    ? ["tutor", "topic"]
    : ["connect", "tutor"];
  const [step, setStep] = useState<WelcomeStep>(steps[0]!);
  const primaryEnvironmentId = usePrimaryEnvironmentId();
  const [pairedIds, setPairedIds] = useState<readonly EnvironmentId[]>([]);
  const tutorEnvironmentIds = localAvailable
    ? primaryEnvironmentId === null
      ? []
      : [primaryEnvironmentId]
    : pairedIds;
  const tutorReady = useTutorReady(localAvailable ? primaryEnvironmentId : null);
  const newNotebook = useNewNotebook();
  const [topic, setTopic] = useState("");
  const [starting, setStarting] = useState(false);
  const completionErrorToastIdRef = useRef<ReturnType<typeof toastManager.add> | null>(null);

  const markComplete = async () => {
    try {
      await completeOnboarding();
    } catch {
      const errorToast = {
        type: "error",
        title: "Could not finish setup",
        description: "Your settings could not be saved. Try again.",
      } as const;
      if (completionErrorToastIdRef.current === null) {
        completionErrorToastIdRef.current = toastManager.add(errorToast);
      } else {
        toastManager.update(completionErrorToastIdRef.current, errorToast);
      }
      return false;
    }
    if (completionErrorToastIdRef.current !== null) {
      toastManager.close(completionErrorToastIdRef.current);
      completionErrorToastIdRef.current = null;
    }
    return true;
  };

  const finish = async () => {
    if (starting) return;
    setStarting(true);
    const completed = await markComplete();
    setStarting(false);
    if (completed) await onDone();
  };

  // Opening the session navigates away from setup; on failure the learner stays here to retry.
  const start = async (topic: string) => {
    if (starting) return;
    setStarting(true);
    if (await markComplete()) await newNotebook(topic);
    setStarting(false);
  };

  const stageIndex = steps.indexOf(step);
  return (
    <Dialog
      open
      disablePointerDismissal
      onOpenChange={(_, event) => {
        event.cancel();
        if (event.reason === "close-press" || event.reason === "escape-key") void finish();
      }}
    >
      <WizardPopup
        bottomStickOnMobile={false}
        initialFocus={() => document.getElementById("onboarding-pairing-url") ?? true}
      >
        <WizardHeader
          title="Set up aprende"
          identity={
            <div className="flex items-center gap-2" role="img" aria-label="aprende">
              <AppLogo className="size-6 shrink-0" aria-hidden />
              <span className="text-2xl font-medium tracking-tight text-muted-foreground">
                aprende
              </span>
            </div>
          }
        >
          <WizardSteps
            steps={steps.map((entry) => STEP_LABELS[entry])}
            currentStep={stageIndex}
            isStepDisabled={(index) => starting || index >= stageIndex}
            onStepChange={(index) => {
              if (starting || index > stageIndex) return;
              setStep(steps[index]!);
            }}
          />
        </WizardHeader>

        <WizardPanel>
          {step === "connect" ? (
            <ConnectStep
              onContinue={(environmentIds) => {
                setPairedIds(environmentIds);
                setStep("tutor");
              }}
            />
          ) : step === "tutor" ? (
            <TutorStep
              environmentIds={tutorEnvironmentIds}
              finishes={!localAvailable}
              finishing={starting}
              onContinue={localAvailable ? () => setStep("topic") : () => void finish()}
            />
          ) : (
            <TopicStep
              topic={topic}
              onTopicChange={setTopic}
              tutorReady={tutorReady}
              starting={starting}
              onStart={(topic) => void start(topic)}
              onLookAround={() => void finish()}
            />
          )}
        </WizardPanel>
      </WizardPopup>
    </Dialog>
  );
}

/** Only for a browser with no aprende of its own: it pairs with the learner's computer. */
function ConnectStep({
  onContinue,
}: {
  readonly onContinue: (environmentIds: readonly EnvironmentId[]) => void;
}) {
  const { environments } = useEnvironments();
  const [pairingOpen, setPairingOpen] = useState(environments.length === 0);
  const [isPairing, setIsPairing] = useState(false);
  const { ready, environmentIds, skippedIds } = resolveOnboardingSetup(
    environments,
    new Set(environments.map((environment) => environment.environmentId)),
  );
  const skippedLabels = environments
    .filter((environment) => skippedIds.includes(environment.environmentId))
    .map((environment) => environment.label);
  return (
    <>
      <h1 className="text-2xl font-semibold tracking-tight text-foreground">
        Connect to your computer
      </h1>
      <p className="mt-2.5 text-sm leading-relaxed text-muted-foreground">
        Your tutor and your notebooks live on the computer where aprende runs.
      </p>
      {environments.length > 0 ? (
        <ul className="mt-5 space-y-2">
          {environments.map((environment) => (
            <li
              key={environment.environmentId}
              className="flex items-center gap-3 rounded-lg border border-border bg-background px-3 py-3"
            >
              <MonitorIcon className="size-4 shrink-0 text-muted-foreground" />
              <span className="min-w-0 flex-1 text-sm font-medium break-words">
                {environment.label}
              </span>
              <span className="shrink-0 text-xs text-muted-foreground">
                {!environment.entry.enabled && environment.connection.phase !== "unsupported"
                  ? "Off"
                  : CONNECTION_LABELS[environment.connection.phase]}
              </span>
            </li>
          ))}
        </ul>
      ) : null}
      <div className="mt-4 rounded-lg border border-border bg-background">
        <Collapsible open={pairingOpen} onOpenChange={setPairingOpen}>
          <CollapsibleTrigger
            disabled={isPairing}
            render={
              <Button
                variant="ghost"
                size="sm-multiline"
                className="min-h-14 w-full justify-start"
              />
            }
          >
            <LinkIcon className="size-4 text-muted-foreground" />
            <span className="flex-1 text-left">Add a computer</span>
            <ChevronRightIcon
              className={cn("size-4 text-muted-foreground", pairingOpen && "rotate-90")}
            />
          </CollapsibleTrigger>
          <CollapsiblePanel>
            <div className="px-3 pb-3">
              <PairingForm
                isPairing={isPairing}
                setIsPairing={setIsPairing}
                onPaired={(environmentId) => onContinue([environmentId])}
              />
            </div>
          </CollapsiblePanel>
        </Collapsible>
      </div>
      {skippedLabels.length > 0 ? (
        <p className="mt-4 text-xs text-muted-foreground">
          Not connected: {skippedLabels.join(", ")}.
        </p>
      ) : null}
      <div className="mt-6 flex flex-col-reverse gap-4 sm:flex-row sm:items-center sm:justify-between sm:gap-6">
        <p className="min-w-0 text-xs leading-relaxed text-muted-foreground">
          To read more about how your data is used, see our{" "}
          <a
            className="underline underline-offset-2 hover:text-foreground"
            href={PRIVACY_POLICY_URL}
            target="_blank"
            rel="noreferrer noopener"
          >
            privacy policy
          </a>
          .
        </p>
        <Button
          className="shrink-0 self-end"
          disabled={!ready || isPairing}
          onClick={() => onContinue(environmentIds)}
        >
          Continue
          <ArrowRightIcon className="size-3.5" />
        </Button>
      </div>
    </>
  );
}

const CONNECTION_LABELS: Record<EnvironmentConnectionPresentation["phase"], string> = {
  connected: "Connected",
  connecting: "Connecting…",
  reconnecting: "Reconnecting…",
  unsupported: "Client not supported",
  error: "Connection failed",
  offline: "Offline",
  available: "Not connected",
};

function PairingForm({
  isPairing,
  setIsPairing,
  onPaired,
}: {
  readonly isPairing: boolean;
  readonly setIsPairing: (value: boolean) => void;
  readonly onPaired: (environmentId: EnvironmentId) => void;
}) {
  const connectPairingEnvironment = useAtomCommand(connectPairing, { reportFailure: false });
  const [pairingUrl, setPairingUrl] = useState("");
  const [errorMessage, setErrorMessage] = useState("");
  const mountedRef = useRef(true);

  // oxlint-disable-next-line aprende/no-unreasoned-state-sync -- tracks mount so a pairing request that settles after unmount does not set state
  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const submit = async () => {
    if (isPairing || pairingUrl.trim().length === 0) return;
    setIsPairing(true);
    setErrorMessage("");
    const result = await connectPairingEnvironment({ pairingUrl: pairingUrl.trim() });
    if (!mountedRef.current) return;
    setIsPairing(false);
    if (result._tag === "Success") {
      onPaired(result.value);
      return;
    }
    if (isAtomCommandInterrupted(result)) return;
    const cause = squashAtomCommandFailure(result);
    setErrorMessage(cause instanceof Error ? cause.message : "Pairing failed.");
  };

  return (
    <form
      className="space-y-3"
      onSubmit={(event) => {
        event.preventDefault();
        void submit();
      }}
    >
      <div>
        <label className="block text-sm text-muted-foreground" htmlFor="onboarding-pairing-url">
          Pairing link
        </label>
        <Input
          id="onboarding-pairing-url"
          autoFocus
          aria-invalid={errorMessage.length > 0}
          aria-describedby={errorMessage ? "onboarding-pairing-error" : undefined}
          className="mt-2"
          size="lg"
          autoCapitalize="none"
          autoComplete="off"
          autoCorrect="off"
          spellCheck={false}
          nativeInput
          readOnly={isPairing}
          placeholder="https://your-computer:5230/pair#token=…"
          value={pairingUrl}
          onChange={(event) => setPairingUrl(event.currentTarget.value)}
          onKeyDown={(event) => {
            if (event.key === "Enter" && (event.nativeEvent.isComposing || event.keyCode === 229)) {
              event.preventDefault();
            }
          }}
        />
      </div>
      {errorMessage ? (
        <Alert id="onboarding-pairing-error" variant="error">
          <AlertDescription>{errorMessage}</AlertDescription>
        </Alert>
      ) : null}
      <Collapsible>
        <div className="flex items-center justify-between gap-3">
          <CollapsibleTrigger
            type="button"
            className="group flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground"
          >
            <ChevronRightIcon className="size-3.5 group-data-panel-open:rotate-90" />
            Need a pairing link?
          </CollapsibleTrigger>
          <Button type="submit" disabled={isPairing || pairingUrl.trim().length === 0}>
            {isPairing ? "Pairing..." : "Pair"}
          </Button>
        </div>
        <CollapsiblePanel>
          <p className="pt-3 text-sm text-muted-foreground">
            On the computer where you learn, start aprende or run{" "}
            <code className="font-mono">npx aprende serve</code>, then run:
          </p>
          <CommandBlock command="npx aprende pair" className="mt-2" />
          <p className="mt-2 text-xs leading-relaxed text-muted-foreground">
            On a tailnet, run <code className="font-mono">npx aprende pair --tailscale</code>{" "}
            instead.
          </p>
        </CollapsiblePanel>
      </Collapsible>
    </form>
  );
}

const TUTOR_DRIVERS = ["claudeAgent", "codex"] as const;
type TutorDriver = (typeof TUTOR_DRIVERS)[number];

interface TutorSetup {
  readonly driver: TutorDriver;
  readonly command: string;
}

function TutorStep({
  environmentIds,
  finishes,
  finishing,
  onContinue,
}: {
  readonly environmentIds: readonly EnvironmentId[];
  readonly finishes: boolean;
  readonly finishing: boolean;
  readonly onContinue: () => void;
}) {
  const { environments } = useEnvironments();
  return (
    <>
      <h1 className="text-2xl font-semibold tracking-tight text-foreground">Your tutor</h1>
      <p className="mt-2.5 text-sm leading-relaxed text-muted-foreground">
        The tutor runs in Claude Code or Codex on your computer, signed in with your own account.
      </p>
      <ScrollArea scrollFade className="mt-5 h-auto max-h-[min(32rem,55dvh)]">
        <div className="space-y-5 pr-3">
          {environmentIds.length === 0 ? (
            <p className="text-sm text-muted-foreground">Looking for your tutor apps…</p>
          ) : (
            environmentIds.map((environmentId) => (
              <TutorList
                key={environmentId}
                environmentId={environmentId}
                onThisComputer={!finishes}
                machineLabel={
                  environmentIds.length > 1
                    ? (environments.find(
                        (environment) => environment.environmentId === environmentId,
                      )?.label ?? "Computer")
                    : null
                }
              />
            ))
          )}
        </div>
      </ScrollArea>
      <div className="mt-6 flex justify-end">
        <Button autoFocus disabled={finishing} onClick={onContinue}>
          {finishes ? "Finish" : "Continue"}
          <ArrowRightIcon className="size-3.5" />
        </Button>
      </div>
    </>
  );
}

function TutorList({
  environmentId,
  onThisComputer,
  machineLabel,
}: {
  readonly environmentId: EnvironmentId;
  readonly onThisComputer: boolean;
  readonly machineLabel: string | null;
}) {
  const providers = useAtomValue(serverEnvironment.providersValueAtom(environmentId));
  const refreshProviders = useAtomCommand(serverEnvironment.refreshProviders, {
    reportFailure: false,
  });
  const serverConfig = useAtomValue(serverEnvironment.configValueAtom(environmentId));
  const [setup, setSetup] = useState<TutorSetup | null>(null);
  const [checkedFrom, setCheckedFrom] = useState<OnboardingProviderState | null>(null);

  // oxlint-disable-next-line aprende/no-unreasoned-state-sync -- asks the environment to check its tutor apps again when setup shows them
  useEffect(() => {
    void refreshProviders({ environmentId, input: {} });
  }, [environmentId, refreshProviders]);

  const byDriver = selectOnboardingProvidersByDriver(providers);
  const tutors = allowedTutors(serverConfig);
  const setupState = setup === null ? null : getOnboardingProviderState(byDriver.get(setup.driver));
  const unchanged = checkedFrom !== null && checkedFrom === setupState;
  return (
    <section>
      {machineLabel === null ? null : <h2 className="mb-2 text-sm font-medium">{machineLabel}</h2>}
      <div className="space-y-1.5">
        {tutors.map((driver) => {
          const provider = byDriver.get(driver);
          return (
            <TutorRow
              key={driver}
              driver={driver}
              provider={provider}
              setupOpen={setup?.driver === driver}
              setupAvailable={serverConfig !== null}
              onShowSetup={() => {
                if (provider === undefined || serverConfig === null) return;
                setCheckedFrom(null);
                setSetup({
                  driver,
                  command: provider.installed
                    ? resolveOnboardingProviderLoginCommand(
                        provider,
                        serverConfig.settings,
                        serverConfig.environment.platform.os,
                      )
                    : resolveOnboardingProviderInstallCommand(
                        driver,
                        serverConfig.environment.platform.os,
                      ),
                });
              }}
            />
          );
        })}
      </div>
      {setup !== null ? (
        <TutorSetupCommand
          setup={setup}
          computer={onThisComputer ? "this computer" : (machineLabel ?? "that computer")}
          checkResult={
            !unchanged
              ? null
              : setupState === "signIn"
                ? "Still not signed in."
                : setupState === "install"
                  ? "Still not found."
                  : null
          }
          onCheckAgain={async () => {
            const before = setupState;
            setCheckedFrom(null);
            const result = await refreshProviders({ environmentId, input: {} });
            if (result._tag !== "Failure") setCheckedFrom(before);
          }}
          onClose={() => {
            setSetup(null);
            void refreshProviders({ environmentId, input: {} });
          }}
        />
      ) : null}
    </section>
  );
}

const allowedTutors = (serverConfig: ServerConfig | null) =>
  TUTOR_DRIVERS.filter((driver) =>
    isManagedDriverAllowed(serverConfig?.managedPolicy, ProviderDriverKind.make(driver)),
  );

const NO_PROVIDERS = Atom.make<ReadonlyArray<ServerProvider> | null>(null);

function useTutorReady(environmentId: EnvironmentId | null) {
  const providers = useAtomValue(
    environmentId === null ? NO_PROVIDERS : serverEnvironment.providersValueAtom(environmentId),
  );
  const serverConfig = useAtomValue(serverEnvironment.configValueAtom(environmentId));
  const byDriver = selectOnboardingProvidersByDriver(providers);
  return allowedTutors(serverConfig).some(
    (driver) => getOnboardingProviderState(byDriver.get(driver)) === "ready",
  );
}

const TUTOR_NAMES: Record<TutorDriver, string> = { claudeAgent: "Claude Code", codex: "Codex" };

function TutorRow({
  driver,
  provider,
  setupOpen,
  setupAvailable,
  onShowSetup,
}: {
  readonly driver: TutorDriver;
  readonly provider: ServerProvider | undefined;
  readonly setupOpen: boolean;
  readonly setupAvailable: boolean;
  readonly onShowSetup: () => void;
}) {
  const name = TUTOR_NAMES[driver];
  const state = getOnboardingProviderState(provider);
  const problem =
    provider === undefined
      ? null
      : state === "install"
        ? "Not found. Already installed? Set its path in Settings, under Tutor."
        : state === "signIn"
          ? "Not signed in."
          : state === "disabled"
            ? "Turned off."
            : state === "attention"
              ? `${getProviderStatusMessage(provider)} Check it in Settings, under Tutor.`
              : null;

  return (
    <div className="flex items-center gap-3 rounded-lg border border-border bg-background px-4 py-4">
      <ProviderInstanceIcon
        driverKind={ProviderDriverKind.make(driver)}
        displayName={name}
        iconClassName="size-5"
      />
      <div className="min-w-0 flex-1">
        <span className="block text-sm font-medium text-foreground">{name}</span>
        {problem === null ? null : (
          <p className="mt-0.5 text-xs leading-relaxed break-words text-muted-foreground">
            {problem}
          </p>
        )}
      </div>
      <div className="shrink-0">
        {state === "ready" ? (
          <span className="inline-flex items-center gap-1.5 text-xs font-medium text-primary">
            <CheckIcon className="size-3.5" />
            Ready
          </span>
        ) : state === "checking" ? (
          <span className="text-xs text-muted-foreground">Checking…</span>
        ) : state === "install" || state === "signIn" ? (
          <Button
            size="xs"
            variant="ghost"
            onClick={onShowSetup}
            disabled={setupOpen || !setupAvailable}
          >
            {state === "signIn" ? "Sign in" : "Install"}
          </Button>
        ) : null}
      </div>
    </div>
  );
}

/** The install or sign-in command, for the learner to run in their own terminal. */
function TutorSetupCommand({
  setup,
  computer,
  checkResult,
  onCheckAgain,
  onClose,
}: {
  readonly setup: TutorSetup;
  readonly computer: string;
  readonly checkResult: string | null;
  readonly onCheckAgain: () => Promise<void>;
  readonly onClose: () => void;
}) {
  const { copyToClipboard, isCopied } = useCopyToClipboard();
  return (
    <div className="mt-4 rounded-lg border border-border/70 bg-background px-3 py-2.5">
      <p className="text-xs text-muted-foreground">
        Run this in a terminal on {computer}, then check again.
      </p>
      <code className="mt-2 block rounded bg-muted px-2 py-1.5 font-mono text-xs break-all">
        {setup.command}
      </code>
      <div className="mt-2 flex items-center justify-end gap-1">
        {checkResult === null ? null : (
          <p className="mr-auto text-xs text-muted-foreground">{checkResult}</p>
        )}
        <Button size="xs" variant="ghost" onClick={() => copyToClipboard(setup.command)}>
          {isCopied ? "Copied" : "Copy"}
        </Button>
        <Button size="xs" variant="ghost" onClick={() => void onCheckAgain()}>
          Check again
        </Button>
        <Button size="xs" variant="ghost-muted" onClick={onClose}>
          Close
        </Button>
      </div>
    </div>
  );
}

function TopicStep({
  topic,
  onTopicChange,
  tutorReady,
  starting,
  onStart,
  onLookAround,
}: {
  readonly topic: string;
  readonly onTopicChange: (topic: string) => void;
  readonly tutorReady: boolean;
  readonly starting: boolean;
  readonly onStart: (topic: string) => void;
  readonly onLookAround: () => void;
}) {
  const canStart = tutorReady && !starting && topic.trim() !== "";
  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        if (canStart) onStart(topic);
      }}
    >
      <h1
        id="onboarding-topic-title"
        className="text-2xl font-semibold tracking-tight text-foreground"
      >
        What do you want to learn?
      </h1>
      <p className="mt-2.5 text-sm leading-relaxed text-muted-foreground">
        Say it in your own words. Your tutor starts from there.
      </p>
      <Input
        aria-labelledby="onboarding-topic-title"
        className="mt-5"
        size="lg"
        autoFocus
        nativeInput
        readOnly={starting}
        placeholder="Organic chemistry for my course in January"
        value={topic}
        onChange={(event) => onTopicChange(event.currentTarget.value)}
        onKeyDown={(event) => {
          if (event.key === "Enter" && (event.nativeEvent.isComposing || event.keyCode === 229)) {
            event.preventDefault();
          }
        }}
      />
      {tutorReady ? null : (
        <p className="mt-3 text-xs leading-relaxed text-muted-foreground">
          No tutor is ready yet. Go back to Your tutor to set one up.
        </p>
      )}
      <div className="mt-6 flex flex-wrap items-center justify-end gap-3">
        <Button type="button" variant="ghost-muted" disabled={starting} onClick={onLookAround}>
          I'll look around first.
        </Button>
        <Button type="submit" disabled={!canStart}>
          {starting ? "Starting…" : "Start"}
          <ArrowRightIcon className="size-3.5" />
        </Button>
      </div>
    </form>
  );
}
