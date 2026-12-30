import {
  isManagedDriverAllowed,
  ProviderDriverKind,
  type EnvironmentId,
  type ServerProvider,
} from "@aprende/contracts";
import { useAtomValue } from "@effect/atom-react";
import { Link } from "@tanstack/react-router";
import { Atom } from "effect/reactivity";
import { ChevronDownIcon, PlugIcon } from "lucide-react";
import { useEffect, useId, useRef, useState } from "react";

import { cn } from "~/lib/utils";
import {
  getOnboardingProviderState,
  resolveOnboardingProviderInstallCommand,
  resolveOnboardingProviderLoginCommand,
  selectOnboardingProvidersByDriver,
} from "~/onboarding/providerReadiness.logic";
import { resolveProjectDefaultProviderModelSelection } from "~/providerInstances";
import { usePrimaryEnvironmentId } from "~/state/environments";
import { serverEnvironment } from "~/state/server";
import { useAtomCommand } from "~/state/use-atom-command";

import { getProviderStatusMessage } from "../chat/ProviderStatusBanner";
import { CommandBlock } from "../CommandBlock";
import { Button } from "../ui/button";

const TUTOR_DRIVERS = ["claudeAgent", "codex"] as const;
type TutorDriver = (typeof TUTOR_DRIVERS)[number];
const TUTOR_NAMES: Record<TutorDriver, string> = { claudeAgent: "Claude Code", codex: "Codex" };
const NO_PROVIDERS = Atom.make<ReadonlyArray<ServerProvider> | null>(null);

const SETUP_ORDER = { signIn: 0, install: 1, disabled: 2 } as const;
type SetupState = keyof typeof SETUP_ORDER;
const needsSetup = (state: string): state is SetupState => Object.hasOwn(SETUP_ORDER, state);

interface SetupTutor {
  readonly driver: TutorDriver;
  readonly state: SetupState;
  readonly provider: ServerProvider;
}

export type TutorReadinessState =
  | { readonly kind: "checking" }
  | { readonly kind: "ready"; readonly name: string }
  /**
   * Installed and signed in as far as anyone knows, but its last check warned, for example when
   * the account check timed out. A session starts on it, as it does when ready.
   */
  | { readonly kind: "attention"; readonly name: string; readonly message: string }
  /** One entry per tutor app this computer may use, the closest to ready first. */
  | { readonly kind: "setup"; readonly tutors: ReadonlyArray<SetupTutor> };

/** Whether a new session can start: the same tutors `sessionTutorSelection` would run. */
export const tutorCanStart = (readiness: TutorReadinessState) =>
  readiness.kind === "ready" || readiness.kind === "attention";

// Each computer's tutor apps are probed once per app session; Check again probes on request.
const probedEnvironments = new Set<EnvironmentId>();

/** Whether a tutor can teach on the computer where a new goal would start. */
export function useTutorReadiness(environmentId: EnvironmentId | null): TutorReadinessState {
  const providers = useAtomValue(
    environmentId === null ? NO_PROVIDERS : serverEnvironment.providersValueAtom(environmentId),
  );
  const serverConfig = useAtomValue(serverEnvironment.configValueAtom(environmentId));
  if (providers === null) return { kind: "checking" };
  const byDriver = selectOnboardingProvidersByDriver(providers);
  // A tutor app the loaded list does not name is not on this computer's menu at all.
  const allowed = TUTOR_DRIVERS.filter((driver) =>
    isManagedDriverAllowed(serverConfig?.managedPolicy, ProviderDriverKind.make(driver)),
  ).flatMap((driver) => {
    const provider = byDriver.get(driver);
    return provider === undefined
      ? []
      : [{ driver, provider, state: getOnboardingProviderState(provider) }];
  });
  const ready = allowed.filter((tutor) => tutor.state === "ready");
  if (ready.length > 0) {
    // With both ready, name the one a new session would use.
    const chosen =
      serverConfig === null
        ? undefined
        : resolveProjectDefaultProviderModelSelection(providers, serverConfig.settings, null);
    const named =
      ready.find((tutor) => tutor.provider.instanceId === chosen?.instanceId) ?? ready[0]!;
    return { kind: "ready", name: TUTOR_NAMES[named.driver] };
  }
  const warned = allowed.find((tutor) => tutor.state === "attention");
  if (warned !== undefined)
    return {
      kind: "attention",
      name: TUTOR_NAMES[warned.driver],
      message: getProviderStatusMessage(warned.provider),
    };
  if (allowed.some((tutor) => tutor.state === "checking")) return { kind: "checking" };
  const preferred = serverConfig?.settings.defaultModelSelection?.instanceId ?? "codex";
  return {
    kind: "setup",
    tutors: allowed
      .flatMap(({ driver, provider, state }): ReadonlyArray<SetupTutor> =>
        needsSetup(state) ? [{ driver, state, provider }] : [],
      )
      .toSorted(
        (left, right) =>
          SETUP_ORDER[left.state] - SETUP_ORDER[right.state] ||
          Number(right.provider.instanceId === preferred) -
            Number(left.provider.instanceId === preferred),
      ),
  };
}

interface SetupControl {
  readonly setupRequest: number;
  readonly onSetupChange: (open: boolean) => void;
}

/** Keep connection steps beside the learner's goal. Only reveal commands on request. */
export function TutorReadiness(
  props: SetupControl & {
    readonly environmentId: EnvironmentId | null;
    readonly className?: string;
  },
) {
  const { environmentId } = props;
  const readiness = useTutorReadiness(environmentId);
  const primaryEnvironmentId = usePrimaryEnvironmentId();
  const refreshProviders = useAtomCommand(serverEnvironment.refreshProviders, {
    reportFailure: false,
  });

  // oxlint-disable-next-line aprende/no-unreasoned-state-sync -- asks the computer to look for its tutor apps once per app session
  useEffect(() => {
    if (environmentId === null || probedEnvironments.has(environmentId)) return;
    probedEnvironments.add(environmentId);
    void refreshProviders({ environmentId, input: {} });
  }, [environmentId, refreshProviders]);

  if (environmentId === null || readiness.kind === "ready" || readiness.kind === "checking") {
    return (
      <p
        role="status"
        className={cn(
          "inline-flex min-w-0 items-center gap-2 text-muted-foreground text-xs",
          props.className,
        )}
      >
        <span
          aria-hidden
          className={cn(
            "size-1.5 shrink-0 rounded-full",
            readiness.kind === "ready" ? "bg-correct" : "bg-muted-foreground/50",
          )}
        />
        <span className="truncate">
          {readiness.kind === "ready"
            ? `${readiness.name} connected`
            : props.setupRequest
              ? "Checking your connection…"
              : "Looking for your tutor…"}
        </span>
      </p>
    );
  }
  const checkAgain = () => refreshProviders({ environmentId, input: {} });
  if (readiness.kind === "attention") {
    return (
      <div
        className={cn(
          "flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1 text-muted-foreground text-xs",
          props.className,
        )}
      >
        <p role="status" className="inline-flex min-w-0 items-center gap-2">
          <span aria-hidden className="size-1.5 shrink-0 rounded-full bg-warning" />
          <span>
            {readiness.name} may not answer. {readiness.message}
          </span>
        </p>
        <CheckAgain onCheckAgain={checkAgain} size="xs" />
      </div>
    );
  }
  return (
    <TutorSetup
      environmentId={environmentId}
      here={environmentId === primaryEnvironmentId}
      tutors={readiness.tutors}
      onCheckAgain={checkAgain}
      setupRequest={props.setupRequest}
      onSetupChange={props.onSetupChange}
      {...(props.className === undefined ? {} : { className: props.className })}
    />
  );
}

type CheckResult = Promise<{ readonly _tag: string }>;

function CheckAgain(props: {
  readonly onCheckAgain: () => CheckResult;
  /** Called with whether the check reached the computer. */
  readonly onChecked?: (reached: boolean) => void;
  readonly size?: "xs" | "sm";
}) {
  const [checking, setChecking] = useState(false);
  return (
    <Button
      size={props.size ?? "sm"}
      variant="outline"
      disabled={checking}
      onClick={async () => {
        setChecking(true);
        const result = await props.onCheckAgain();
        setChecking(false);
        props.onChecked?.(result._tag !== "Failure");
      }}
    >
      {checking ? "Checking…" : "Check again"}
    </Button>
  );
}

function TutorSetup(
  props: SetupControl & {
    readonly environmentId: EnvironmentId;
    /** Whether the tutor would run on the computer showing this. */
    readonly here: boolean;
    readonly tutors: ReadonlyArray<SetupTutor>;
    readonly onCheckAgain: () => CheckResult;
    readonly className?: string;
  },
) {
  const serverConfig = useAtomValue(serverEnvironment.configValueAtom(props.environmentId));
  const setupId = useId();
  const panel = useRef<HTMLElement>(null);
  const toggle = useRef<HTMLButtonElement>(null);
  const expanded = props.setupRequest > 0;
  // oxlint-disable-next-line aprende/no-unreasoned-state-sync -- Start and Continue can reveal setup from outside the viewport
  useEffect(() => {
    if (!props.setupRequest) return;
    (toggle.current ?? panel.current)?.focus({ preventScroll: true });
    panel.current?.scrollIntoView({ block: "nearest" });
  }, [props.setupRequest]);
  const [pickedDriver, setPickedDriver] = useState<TutorDriver | null>(null);
  // The state the last check found, shown only while a new check finds the same.
  const [checkedState, setCheckedState] = useState<string | null>(null);
  const tutor = props.tutors.find((entry) => entry.driver === pickedDriver) ?? props.tutors[0];
  const computer = props.here ? "this computer" : "the computer aprende runs on";
  const settingsLink = (
    <Button size="sm" variant="outline" render={<Link to="/settings/tutor" />}>
      Open tutor settings
    </Button>
  );

  if (tutor === undefined) {
    return (
      <section
        ref={panel}
        tabIndex={-1}
        aria-label="Set up your tutor"
        className={cn(
          "flex w-full flex-col gap-3 rounded-2xl border bg-card p-4 text-left text-sm",
          props.className,
        )}
      >
        <p className="text-foreground">No tutor can run on {computer}.</p>
        <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
          <CheckAgain onCheckAgain={props.onCheckAgain} />
          {settingsLink}
        </div>
      </section>
    );
  }
  const name = TUTOR_NAMES[tutor.driver];
  const terminal = serverConfig?.environment.platform.os === "windows" ? "PowerShell" : "Terminal";
  const command =
    serverConfig === null
      ? null
      : tutor.state === "install"
        ? resolveOnboardingProviderInstallCommand(
            tutor.driver,
            serverConfig.environment.platform.os,
          )
        : tutor.state === "signIn"
          ? resolveOnboardingProviderLoginCommand(
              tutor.provider,
              serverConfig.settings,
              serverConfig.environment.platform.os,
            )
          : null;
  const stillStuck =
    checkedState !== tutor.state
      ? null
      : tutor.state === "install"
        ? "Still not found."
        : tutor.state === "signIn"
          ? "Still not signed in."
          : "Still turned off.";

  return (
    <section
      ref={panel}
      aria-label="Set up your tutor"
      className={cn(
        "flex min-w-0 flex-col scroll-my-4 text-left text-sm",
        expanded && "rounded-2xl border border-border bg-card px-4 pb-4 shadow-sm",
        props.className,
      )}
    >
      <button
        ref={toggle}
        type="button"
        aria-expanded={expanded}
        aria-controls={expanded ? setupId : undefined}
        className={cn(
          "flex min-h-11 cursor-pointer items-center gap-2 rounded-lg text-emphasis hover:underline focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring",
          !expanded && "self-start",
        )}
        onClick={() => props.onSetupChange(!expanded)}
      >
        <PlugIcon aria-hidden className="size-4" />
        <span className="font-semibold">Connect a tutor</span>
        <ChevronDownIcon aria-hidden className={cn("size-4", expanded && "ms-auto rotate-180")} />
      </button>
      {expanded && (
        <div id={setupId} className="flex min-w-0 flex-col gap-3">
          {props.tutors.length > 1 && (
            <div role="group" aria-label="Tutor app" className="flex flex-wrap gap-2">
              {props.tutors.map(({ driver }) => (
                <Button
                  key={driver}
                  size="sm"
                  variant={driver === tutor.driver ? "secondary" : "outline"}
                  aria-pressed={driver === tutor.driver}
                  onClick={() => {
                    setPickedDriver(driver);
                    setCheckedState(null);
                  }}
                >
                  {TUTOR_NAMES[driver]}
                </Button>
              ))}
            </div>
          )}
          {command !== null ? (
            <>
              <p>
                Run this in {terminal} on {computer} to{" "}
                {tutor.state === "install" ? `install ${name}` : `sign in to ${name}`}.
              </p>
              <CommandBlock
                command={command}
                className="[&>span]:whitespace-normal [&>span]:wrap-anywhere"
              />
            </>
          ) : (
            <p>{name} is turned off. Enable it in your tutor settings.</p>
          )}
          <div className="flex flex-wrap items-center gap-3">
            {command === null && settingsLink}
            <CheckAgain
              onCheckAgain={props.onCheckAgain}
              onChecked={(reached) => setCheckedState(reached ? tutor.state : null)}
            />
            <p
              role="status"
              className="min-w-0 grow basis-44 text-muted-foreground text-xs leading-relaxed"
            >
              {stillStuck ?? "Once connected, return to your goal to start."}
            </p>
          </div>
        </div>
      )}
    </section>
  );
}
