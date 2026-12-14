import {
  AuthSettingsWriteScope,
  disallowedProviderMessage,
  isManagedDriverAllowed,
  type EnvironmentId,
  type LearnerProfile,
  type LearnerProfilePatch,
  type LearningTutorPrompt,
  ProviderDriverKind,
  type ServerProvider,
} from "@aprende/contracts";
import { LEARNER_INTERESTS_MAX_CHARS, LEARNER_LANGUAGE_MAX_CHARS } from "@aprende/contracts";
import { resolvePastedPath } from "@aprende/shared/path";
import { useState } from "react";

import { useLiveRefresh } from "~/hooks/useLiveRefresh";
import {
  useEnvironmentSettings,
  useDeveloperMode,
  useUpdateEnvironmentSettings,
  usePersistEnvironmentProviderInstanceMutation,
} from "~/hooks/useSettings";
import { useManagedPolicy } from "~/state/managedPolicy";
import { formatProviderDriverKindLabel } from "../../providerModels";
import { useEnvironment, useEnvironmentProviders } from "../../state/environments";
import { useEnvironmentQuery } from "../../state/query";
import { EMPTY_SERVER_PROVIDERS, serverEnvironment } from "../../state/server";
import { useEnvironmentScope } from "../../state/session";
import { useAtomCommand } from "../../state/use-atom-command";
import { getProviderStatusMessage } from "../chat/ProviderStatusBanner";
import { GOAL_KIND_LABEL } from "../learning/notebook.logic";
import { useStartEnvironmentId } from "../learning/useNewNotebook";
import { ManagedControl } from "../ManagedPolicy";
import { Button } from "../ui/button";
import { DraftInput } from "../ui/draft-input";
import { Input } from "../ui/input";
import { Select, SelectItem, SelectPopup, SelectTrigger, SelectValue } from "../ui/select";
import { Switch } from "../ui/switch";
import { Textarea } from "../ui/textarea";
import { toastManager } from "../ui/toast";
import { FoldedSettingsSection } from "./FoldedSettingsSection";
import { getDefaultProviderInstanceModel } from "~/providerInstances";
import {
  getOnboardingProviderState,
  selectOnboardingProvidersByDriver,
  resolveOnboardingProviderLoginCommand,
} from "~/onboarding/providerReadiness.logic";
import { ProjectDefaultsSettings } from "./ProjectDefaultsSettings";
import { SettingsPageContainer, SettingsRow, SettingsSection } from "./settingsLayout";

const NOT_SET = "unset";

type ChoiceField = "goalKind" | "returnCadence" | "diagrams" | "explanationLength";

const CHOICES: {
  readonly [Field in ChoiceField]: {
    readonly title: string;
    readonly description: string;
    readonly labels: Record<NonNullable<LearnerProfile[Field]>, string>;
  };
} = {
  goalKind: {
    title: "What you're after",
    description: "Shapes the path. The tutor still checks your understanding either way.",
    labels: GOAL_KIND_LABEL,
  },
  returnCadence: {
    title: "How often you study",
    description: "Sets how soon ideas come back for review.",
    labels: {
      daily: "Daily",
      fewTimesAWeek: "A few times a week",
      weekly: "Weekly",
      occasionally: "Now and then",
    },
  },
  diagrams: {
    title: "Diagrams",
    description: "How often the tutor draws one.",
    labels: { often: "Often", whenUseful: "When they help", rarely: "Rarely" },
  },
  explanationLength: {
    title: "Explanations",
    description: "Every step still comes with its reason.",
    labels: { brief: "Brief", standard: "Standard", detailed: "Detailed" },
  },
};

export function TutorSettingsPanel() {
  // The computer a new goal starts on, as Home names it: in a paired browser, the connected one.
  const environmentId = useStartEnvironmentId();
  const developerMode = useDeveloperMode();
  return (
    <SettingsPageContainer>
      {environmentId === null ? (
        <p>Connect to your machine to check your tutor.</p>
      ) : (
        <TutorAppSection environmentId={environmentId} />
      )}
      {developerMode ? <AdvancedTutorSettings environmentId={environmentId} /> : null}
    </SettingsPageContainer>
  );
}

function AdvancedTutorSettings({ environmentId }: { environmentId: EnvironmentId | null }) {
  const query = useEnvironmentQuery(
    environmentId === null ? null : serverEnvironment.tutorPrompt({ environmentId, input: {} }),
  );
  return (
    <>
      <ProjectDefaultsSettings />
      <LearnerProfileSection environmentId={environmentId} />
      <FoldedSettingsSection
        id="tutor-prompt"
        title="Tutor prompt"
        summary={query.data === null ? null : query.data.isDefault ? "Default" : "Edited by you"}
      >
        <div className="flex flex-col gap-3 px-3 py-3 sm:px-4">
          <p className="text-muted-foreground text-sm">
            These instructions tell the tutor how to teach. Claude receives them as its system
            prompt and Codex as developer instructions, followed by your choices above. Most
            preferences belong above; edit this only to change how the tutor teaches. Changes apply
            to sessions started or resumed after you save.
          </p>
          {environmentId === null || query.data === null ? (
            <p className="text-muted-foreground text-sm">{query.error ?? "Loading…"}</p>
          ) : (
            <TutorPromptEditor
              key={`${query.data.isDefault}:${query.data.prompt.length}`}
              environmentId={environmentId}
              current={query.data}
              onSaved={query.refresh}
            />
          )}
        </div>
      </FoldedSettingsSection>
    </>
  );
}

function LearnerProfileSection(props: { readonly environmentId: EnvironmentId | null }) {
  const { environmentId } = props;
  const query = useEnvironmentQuery(
    environmentId === null ? null : serverEnvironment.learnerProfile({ environmentId, input: {} }),
  );
  const save = useAtomCommand(serverEnvironment.setLearnerProfile, { label: "save preferences" });
  useLiveRefresh(environmentId === null ? null : query.refresh, { key: "learner-profile" });
  const profile = query.data ?? undefined;

  const update = async (patch: LearnerProfilePatch) => {
    if (environmentId === null) return;
    const result = await save({ environmentId, input: patch });
    if (result._tag === "Success") query.refresh();
  };

  return (
    <SettingsSection title="About you" id="learner-profile">
      <p className="px-3 py-3 text-muted-foreground text-sm sm:px-4">
        Changes apply to sessions started or resumed after you change them.
      </p>
      {profile === undefined ? (
        <p className="px-3 text-muted-foreground text-sm sm:px-4">{query.error ?? "Loading…"}</p>
      ) : (
        <>
          {(Object.keys(CHOICES) as Array<ChoiceField>).map((field) => (
            <ChoiceRow
              key={field}
              field={field}
              value={profile[field]}
              onChange={(value) => void update({ [field]: value })}
            />
          ))}
          <TextRow
            key={`language:${profile.language ?? ""}`}
            title="Teach in"
            description="Leave empty to be taught in the language you write in."
            placeholder="The language you write in"
            maxLength={LEARNER_LANGUAGE_MAX_CHARS}
            value={profile.language}
            onSave={(value) => void update({ language: value })}
          />
          <TextRow
            key={`interests:${profile.interests ?? ""}`}
            title="Examples from"
            description="Things you care about, for the tutor to draw examples from."
            placeholder="Cycling, cooking, music"
            maxLength={LEARNER_INTERESTS_MAX_CHARS}
            value={profile.interests}
            onSave={(value) => void update({ interests: value })}
          />
        </>
      )}
    </SettingsSection>
  );
}

function ChoiceRow(props: {
  readonly field: ChoiceField;
  readonly value: string | undefined;
  readonly onChange: (value: string | null) => void;
}) {
  const { title, description, labels } = CHOICES[props.field];
  const value = props.value ?? NOT_SET;
  const options = Object.entries(labels) as Array<[string, string]>;
  return (
    <SettingsRow
      title={title}
      description={description}
      control={
        <Select
          value={value}
          onValueChange={(next) => {
            if (next !== null && next !== value) props.onChange(next === NOT_SET ? null : next);
          }}
        >
          <SelectTrigger size="sm" className="w-full sm:w-56" aria-label={title}>
            <SelectValue>{labels[value as keyof typeof labels] ?? "Not set"}</SelectValue>
          </SelectTrigger>
          <SelectPopup align="end" alignItemWithTrigger={false}>
            <SelectItem hideIndicator value={NOT_SET}>
              Not set
            </SelectItem>
            {options.map(([option, label]) => (
              <SelectItem key={option} hideIndicator value={option}>
                {label}
              </SelectItem>
            ))}
          </SelectPopup>
        </Select>
      }
    />
  );
}

function TextRow(props: {
  readonly title: string;
  readonly description: string;
  readonly placeholder: string;
  readonly maxLength: number;
  readonly value: string | undefined;
  readonly onSave: (value: string | null) => void;
}) {
  const [draft, setDraft] = useState(props.value ?? "");
  const commit = () => {
    const next = draft.trim();
    if (next !== (props.value ?? "")) props.onSave(next.length === 0 ? null : next);
  };
  return (
    <SettingsRow
      title={props.title}
      description={props.description}
      control={
        <Input
          aria-label={props.title}
          className="w-full sm:w-56"
          size="sm"
          placeholder={props.placeholder}
          maxLength={props.maxLength}
          value={draft}
          onChange={(event) => setDraft(event.target.value)}
          onBlur={commit}
          onKeyDown={(event) => {
            if (event.key === "Enter") event.currentTarget.blur();
          }}
        />
      }
    />
  );
}

function TutorPromptEditor(props: {
  readonly environmentId: EnvironmentId;
  readonly current: LearningTutorPrompt;
  readonly onSaved: () => void;
}) {
  const [draft, setDraft] = useState(props.current.prompt);
  const [saving, setSaving] = useState(false);
  const save = useAtomCommand(serverEnvironment.setTutorPrompt, { label: "save tutor prompt" });

  const write = async (prompt: string | null) => {
    setSaving(true);
    const result = await save({ environmentId: props.environmentId, input: { prompt } });
    setSaving(false);
    if (result._tag === "Success") props.onSaved();
  };

  return (
    <>
      <Textarea
        aria-label="Tutor prompt"
        size={24}
        value={draft}
        onChange={(event) => setDraft(event.target.value)}
      />
      <div className="flex flex-wrap items-center gap-2">
        <Button
          size="sm"
          disabled={saving || draft === props.current.prompt}
          onClick={() => void write(draft)}
        >
          Save
        </Button>
        <Button
          size="sm"
          variant="outline"
          disabled={saving || props.current.isDefault}
          onClick={() => void write(null)}
        >
          Restore default
        </Button>
        <span className="text-muted-foreground text-xs">
          {props.current.isDefault ? "Using the default prompt." : "Using your edited prompt."}
        </span>
      </div>
    </>
  );
}

// The tutor runs the learner's own CLI; these are the drivers whose settings take a binary path.
const BINARY_PATH_DRIVERS: ReadonlySet<ProviderDriverKind> = new Set([
  ProviderDriverKind.make("claudeAgent"),
  ProviderDriverKind.make("codex"),
]);

const tutorAppName = (provider: Pick<ServerProvider, "driver" | "displayName">) =>
  provider.driver === "claudeAgent"
    ? "Claude Code"
    : provider.displayName?.trim() || formatProviderDriverKindLabel(provider.driver);

/** Whether each tutor CLI starts, with the one fix a learner may need: where its binary is. */
function TutorAppSection(props: { readonly environmentId: EnvironmentId }) {
  const { environmentId } = props;
  const providers = useEnvironmentProviders().get(environmentId) ?? EMPTY_SERVER_PROVIDERS;
  const settings = useEnvironmentSettings(environmentId);
  const canWrite = useEnvironmentScope(environmentId, AuthSettingsWriteScope);
  const persist = usePersistEnvironmentProviderInstanceMutation(environmentId);
  const managedPolicy = useManagedPolicy(environmentId);
  const serverConfig = useEnvironment(environmentId)?.serverConfig;
  const update = useUpdateEnvironmentSettings(environmentId);
  const selected = settings.defaultModelSelection?.instanceId;
  const current = providers.find((provider) => provider.instanceId === selected);
  const byDriver = selectOnboardingProvidersByDriver(providers);
  if (current) byDriver.set(current.driver, current);
  const tutors = Array.from(byDriver.values()).filter((provider) =>
    BINARY_PATH_DRIVERS.has(provider.driver),
  );
  if (tutors.length === 0)
    return <p className="text-sm text-muted-foreground">Waiting for Claude Code or Codex…</p>;
  const choose = (next: string | null) => {
    if (!next || next === selected || !canWrite) return;

    if (next === "automatic") {
      update({ defaultModelSelection: null });
      return;
    }
    const provider = tutors.find((item) => item.instanceId === next);
    if (
      !provider ||
      getOnboardingProviderState(provider) !== "ready" ||
      !isManagedDriverAllowed(managedPolicy, provider.driver)
    )
      return;
    const model = getDefaultProviderInstanceModel(providers, provider.instanceId);
    if (model) update({ defaultModelSelection: { instanceId: provider.instanceId, model } });
  };

  const instanceOf = (provider: ServerProvider) =>
    settings.providerInstances?.[provider.instanceId] ?? { driver: provider.driver };
  const saveBinaryPath = async (provider: ServerProvider, binaryPath: string) => {
    const instance = instanceOf(provider);
    const config =
      typeof instance.config === "object" && instance.config !== null
        ? (instance.config as Record<string, unknown>)
        : {};
    const { binaryPath: _previous, ...rest } = config;
    const result = await persist({
      operation: "upsert",
      instanceId: provider.instanceId,
      instance: { ...instance, config: binaryPath === "" ? rest : { ...rest, binaryPath } },
    });
    if (result._tag === "Failure") {
      toastManager.add({ type: "error", title: "Could not save the app path" });
    }
  };
  const turnOn = async (provider: ServerProvider) => {
    const result = await persist({
      operation: "upsert",
      instanceId: provider.instanceId,
      instance: { ...instanceOf(provider), enabled: true },
    });
    if (result._tag === "Failure") {
      toastManager.add({ type: "error", title: "Could not turn it on" });
    }
  };

  return (
    <SettingsSection id="tutor-app" title="Tutor app">
      <SettingsRow
        title="Use for new sessions"
        description="Automatic chooses an available tutor using your own login."
        settingKeys={["defaultModelSelection"]}
        control={
          <Select value={selected ?? "automatic"} onValueChange={choose} disabled={!canWrite}>
            <SelectTrigger size="sm" className="w-full sm:w-56" aria-label="Tutor for new sessions">
              <SelectValue>
                {current ? tutorAppName(current) : selected ? "Unavailable" : "Automatic"}
              </SelectValue>
            </SelectTrigger>
            <SelectPopup align="end" alignItemWithTrigger={false}>
              <SelectItem value="automatic">Automatic</SelectItem>
              {tutors.map((provider) => (
                <SelectItem
                  key={provider.instanceId}
                  value={provider.instanceId}
                  disabled={
                    getOnboardingProviderState(provider) !== "ready" ||
                    !isManagedDriverAllowed(managedPolicy, provider.driver)
                  }
                >
                  {tutorAppName(provider)}
                </SelectItem>
              ))}
            </SelectPopup>
          </Select>
        }
      />
      {tutors.map((provider) => {
        const name = tutorAppName(provider);
        const config = settings.providerInstances?.[provider.instanceId]?.config;
        const binaryPath =
          typeof config === "object" &&
          config !== null &&
          typeof (config as { binaryPath?: unknown }).binaryPath === "string"
            ? (config as { binaryPath: string }).binaryPath
            : "";
        return (
          <SettingsRow
            key={provider.instanceId}
            title={name}
            description={
              !provider.enabled ? (
                "Off, so the tutor cannot use it."
              ) : !provider.installed ? (
                "Enter the full path if the app is installed but cannot be found."
              ) : provider.auth.status === "unauthenticated" && serverConfig ? (
                <>
                  Sign in from your terminal with{" "}
                  <code>
                    {resolveOnboardingProviderLoginCommand(
                      provider,
                      serverConfig.settings,
                      serverConfig.environment.platform.os,
                    )}
                  </code>
                  .
                </>
              ) : provider.status === "ready" ? (
                provider.auth.status === "authenticated" ? (
                  "Signed in and ready."
                ) : (
                  "Ready. Login status unknown."
                )
              ) : (
                getProviderStatusMessage(provider)
              )
            }
            control={
              !provider.enabled ? (
                <ManagedControl
                  reason={
                    isManagedDriverAllowed(managedPolicy, provider.driver)
                      ? undefined
                      : disallowedProviderMessage(managedPolicy?.organization, name)
                  }
                >
                  <Switch
                    checked={false}
                    disabled={!canWrite}
                    onCheckedChange={(checked) => {
                      if (checked) void turnOn(provider);
                    }}
                    aria-label={`Turn on ${name}`}
                  />
                </ManagedControl>
              ) : (
                <DraftInput
                  size="sm"
                  className="w-full sm:w-56"
                  value={binaryPath}
                  onCommit={(next) => void saveBinaryPath(provider, next.trim())}
                  normalizeDraft={resolvePastedPath}
                  placeholder={provider.driver === "codex" ? "codex" : "claude"}
                  spellCheck={false}
                  disabled={!canWrite}
                  aria-label={`${name} app path`}
                />
              )
            }
          />
        );
      })}
    </SettingsSection>
  );
}
