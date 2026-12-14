import {
  isManagedDriverAllowed,
  ProviderDriverKind,
  type EnvironmentId,
  type ServerProvider,
} from "@aprende/contracts";
import { useAtomValue } from "@effect/atom-react";
import { Link } from "@tanstack/react-router";
import { Atom } from "effect/reactivity";
import { useEffect, useState } from "react";

import { cn } from "~/lib/utils";
import {
  getOnboardingProviderState,
  resolveOnboardingProviderInstallCommand,
  resolveOnboardingProviderLoginCommand,
  selectOnboardingProvidersByDriver,
} from "~/onboarding/providerReadiness.logic";
import { resolveProjectDefaultProviderModelSelection } from "~/providerInstances";
import { serverEnvironment } from "~/state/server";
import { useAtomCommand } from "~/state/use-atom-command";

import { getProviderStatusMessage } from "../chat/ProviderStatusBanner";
import { CommandBlock } from "../CommandBlock";
import { Button } from "../ui/button";

const TUTOR_DRIVERS = ["claudeAgent", "codex"] as const;
type TutorDriver = (typeof TUTOR_DRIVERS)[number];
const TUTOR_NAMES: Record<TutorDriver, string> = { claudeAgent: "Claude Code", codex: "Codex" };
const NO_PROVIDERS = Atom.make<ReadonlyArray<ServerProvider> | null>(null);

const SETUP_ORDER = { signIn: 0, attention: 1, install: 2, disabled: 3 } as const;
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
  /** One entry per tutor app this computer may use, the closest to ready first. */
  | { readonly kind: "setup"; readonly tutors: ReadonlyArray<SetupTutor> };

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
  if (allowed.some((tutor) => tutor.state === "checking")) return { kind: "checking" };
  return {
    kind: "setup",
    tutors: allowed
      .flatMap(({ driver, provider, state }): ReadonlyArray<SetupTutor> =>
        needsSetup(state) ? [{ driver, state, provider }] : [],
      )
      .toSorted((left, right) => SETUP_ORDER[left.state] - SETUP_ORDER[right.state]),
  };
}

/**
 * Whether the tutor is ready, as one quiet line. With no tutor ready it becomes the fix itself:
 * the command to run and a way to check again. It never blocks what is around it.
 */
export function TutorReadiness(props: {
  readonly environmentId: EnvironmentId | null;
  readonly className?: string;
}) {
  const { environmentId } = props;
  const readiness = useTutorReadiness(environmentId);
  const refreshProviders = useAtomCommand(serverEnvironment.refreshProviders, {
    reportFailure: false,
  });

  // oxlint-disable-next-line aprende/no-unreasoned-state-sync -- asks the computer to look for its tutor apps again when Home shows their state
  useEffect(() => {
    if (environmentId !== null) void refreshProviders({ environmentId, input: {} });
  }, [environmentId, refreshProviders]);

  if (readiness.kind !== "setup" || environmentId === null) {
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
          {readiness.kind === "ready" ? `${readiness.name} connected` : "Looking for your tutor…"}
        </span>
      </p>
    );
  }
  return (
    <TutorSetup
      environmentId={environmentId}
      tutors={readiness.tutors}
      onCheckAgain={() => refreshProviders({ environmentId, input: {} })}
      {...(props.className === undefined ? {} : { className: props.className })}
    />
  );
}

function TutorSetup(props: {
  readonly environmentId: EnvironmentId;
  readonly tutors: ReadonlyArray<SetupTutor>;
  readonly onCheckAgain: () => Promise<{ readonly _tag: string }>;
  readonly className?: string;
}) {
  const serverConfig = useAtomValue(serverEnvironment.configValueAtom(props.environmentId));
  const [pickedDriver, setPickedDriver] = useState<TutorDriver | null>(null);
  const [checking, setChecking] = useState(false);
  // The state the last check found, shown only while a new check finds the same.
  const [checkedState, setCheckedState] = useState<string | null>(null);
  const tutor = props.tutors.find((entry) => entry.driver === pickedDriver) ?? props.tutors[0];
  const other = props.tutors.find((entry) => entry !== tutor);

  if (tutor === undefined) {
    return (
      <p role="status" className={cn("text-muted-foreground text-xs", props.className)}>
        No tutor can run on this computer.{" "}
        <Link to="/settings/tutor" className="text-foreground underline underline-offset-2">
          Open tutor settings
        </Link>
      </p>
    );
  }
  const name = TUTOR_NAMES[tutor.driver];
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
          : null;

  return (
    <section
      aria-label="Set up your tutor"
      className={cn(
        "flex w-full flex-col gap-3 rounded-2xl border bg-card p-4 text-left text-sm",
        props.className,
      )}
    >
      <p className="text-foreground">
        {tutor.state === "install"
          ? `Your tutor runs in ${name}, with your own account. Install it to start:`
          : tutor.state === "signIn"
            ? `${name} is installed. Sign in to start:`
            : tutor.state === "disabled"
              ? `${name} is turned off.`
              : `${name} needs a look. ${getProviderStatusMessage(tutor.provider)}`}
      </p>
      {command === null ? null : <CommandBlock command={command} />}
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
        {command === null ? (
          <Button size="sm" variant="outline" render={<Link to="/settings/tutor" />}>
            Open tutor settings
          </Button>
        ) : (
          <Button
            size="sm"
            variant="outline"
            disabled={checking}
            onClick={async () => {
              setChecking(true);
              const before = tutor.state;
              const result = await props.onCheckAgain();
              setChecking(false);
              setCheckedState(result._tag === "Failure" ? null : before);
            }}
          >
            {checking ? "Checking…" : "Check again"}
          </Button>
        )}
        <p role="status" className="text-muted-foreground text-xs">
          {stillStuck ??
            (command === null ? "" : "Run it in a terminal on this computer, then check again.")}
        </p>
        {other === undefined ? null : (
          <Button
            size="sm"
            variant="ghost-muted"
            onClick={() => {
              setPickedDriver(other.driver);
              setCheckedState(null);
            }}
          >
            Use {TUTOR_NAMES[other.driver]} instead
          </Button>
        )}
      </div>
    </section>
  );
}
