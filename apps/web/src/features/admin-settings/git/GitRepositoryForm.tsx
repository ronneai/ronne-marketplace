"use client";

import { useTranslations } from "next-intl";
import { useEffect, useState } from "react";
import { Help } from "@/components/help/Help";
import { Button } from "@/components/ui/Button";
import { DialogActions } from "@/components/ui/Dialog";
import { Checkbox, FieldError, Label, Select, TextField } from "@/components/ui/Field";
import { useKeptActionState } from "@/components/ui/kept-form";
import { Notice } from "@/components/ui/Notice";
import { PasswordInput } from "@/components/ui/PasswordInput";
import type { HostKind } from "@/server/domains/git/models/git-repository";
import type { GitRepositoryView } from "@/server/domains/git/services/git-repositories";
import { saveGitRepositoryFromForm } from "./actions";
import type { GitFormState } from "./types";

const HOST_KINDS = ["github", "gitlab", "bitbucket", "azure-devops", "other"] as const;
const USES = ["push", "read", "both"] as const;

/** The host kind a typed address suggests, as the server guesses it: for the token help. */
const kindOf = (url: string): (typeof HOST_KINDS)[number] => {
  try {
    const host = new URL(url.trim()).hostname;
    if (host === "github.com" || host.endsWith(".ghe.com")) return "github";
    if (host === "gitlab.com" || host.startsWith("gitlab.")) return "gitlab";
    if (host === "bitbucket.org" || host.startsWith("bitbucket.")) return "bitbucket";
    if (host === "dev.azure.com" || host.endsWith(".visualstudio.com")) return "azure-devops";
  } catch {
    // Not an address yet.
  }
  return "other";
};

/** Test connection's answer: its line, and the visibility once the host was reached. */
export const TestAnswer = ({ test }: { test: NonNullable<GitFormState["test"]> }) => {
  const t = useTranslations("admin.settings.git.test");
  const reached = test.result === "found" || test.result === "no branch";
  const line =
    test.result === "found"
      ? t("found", { host: test.host, branch: test.branch })
      : test.result === "no branch"
        ? `${t("noBranch", { host: test.host, branch: test.branch })}${test.use === "read" ? "" : ` ${t("noBranchPush")}`}`
        : test.result === "refused"
          ? t(test.withToken ? "refused" : "refusedNoToken")
          : test.result === "not found"
            ? t("notFound")
            : t("unreachable", { host: test.host });
  return (
    <Notice kind={reached ? "info" : "warn"}>
      <span role="status" className="grid gap-1">
        <span>{line}</span>
        {reached && test.visibility ? (
          <span>{t(`visibility.${test.visibility.visibility}`)}</span>
        ) : null}
      </span>
    </Notice>
  );
};

/**
 * Add or edit a git repository (152), in a dialog. The token is write-only: a kept one shows as
 * kept, never its value; left empty it stays, Remove takes it away, and a new address on another
 * host drops it unless one is typed. Test connection posts the form as it is and saves nothing.
 */
export const GitRepositoryForm = ({
  repository,
  onDone,
}: {
  repository: GitRepositoryView | null;
  onDone: () => void;
}) => {
  const t = useTranslations("admin.settings.git");
  // Kept as typed after Test connection: React would otherwise empty the fields (138).
  const { state, action, pending, onSubmit } = useKeptActionState<GitFormState>(
    saveGitRepositoryFromForm,
    {},
  );
  const [url, setUrl] = useState(repository?.url ?? "");
  const [hostKind, setHostKind] = useState<HostKind | "">(repository?.hostKind ?? "");
  useEffect(() => {
    if (state.done) onDone();
  }, [state, onDone]);
  const helpKind = hostKind || kindOf(url);
  const error = (field: string) => (state.field === field ? state.error : undefined);
  const kept = repository?.token === "set";
  return (
    <form action={action} onSubmit={onSubmit} className="grid gap-4">
      {repository ? <input type="hidden" name="id" value={repository.id} /> : null}
      {/* Two columns from md (xlarge, docs/knowledge/dialog-sizes.md): the repository, then its credential. */}
      <div className="grid gap-4 md:grid-cols-2 md:items-start">
        <div className="grid gap-4">
          <TextField
            id="git-name"
            name="name"
            label={t("fields.name")}
            hint={t("fields.nameHint")}
            defaultValue={repository?.name ?? ""}
            required
            maxLength={40}
            error={error("name")}
          />
          <TextField
            id="git-url"
            name="url"
            label={t("fields.url")}
            hint={t("fields.urlHint")}
            value={url}
            onChange={(event) => setUrl(event.target.value)}
            required
            inputMode="url"
            error={error("url")}
          />
          <div className="grid gap-1.5">
            <Label htmlFor="git-host-kind">{t("fields.hostKind")}</Label>
            <Select
              id="git-host-kind"
              name="hostKind"
              value={hostKind}
              onChange={(event) => setHostKind(event.target.value as typeof hostKind)}
            >
              <option value="">
                {t("fields.hostKindGuess", { kind: t(`hostKinds.${kindOf(url)}`) })}
              </option>
              {HOST_KINDS.map((kind) => (
                <option key={kind} value={kind}>
                  {t(`hostKinds.${kind}`)}
                </option>
              ))}
            </Select>
            <FieldError id="git-host-kind-error">{error("hostKind")}</FieldError>
          </div>
          <TextField
            id="git-branch"
            name="branch"
            label={t("fields.branch")}
            defaultValue={repository?.branch ?? "main"}
            error={error("branch")}
          />
          <div className="grid gap-1.5">
            <Label htmlFor="git-use">{t("fields.use")}</Label>
            <Select id="git-use" name="use" defaultValue={repository?.use ?? "push"}>
              {USES.map((use) => (
                <option key={use} value={use}>
                  {t(`uses.${use}`)}
                </option>
              ))}
            </Select>
            <FieldError id="git-use-error">{error("use")}</FieldError>
          </div>
        </div>
        <div className="grid gap-4">
          <TextField
            id="git-username"
            name="username"
            label={t("fields.username")}
            hint={t("fields.usernameHint")}
            defaultValue={repository?.username ?? ""}
            autoComplete="off"
            error={error("username")}
          />
          <div className="grid gap-1.5">
            <div className="flex items-center gap-2">
              <Label htmlFor="git-token">{t("fields.token")}</Label>
              <Help id="git-tokens" />
            </div>
            <PasswordInput
              id="git-token"
              name="token"
              autoComplete="off"
              aria-describedby="git-token-help"
            />
            <p id="git-token-help" className="text-xs text-muted">
              {kept
                ? t("fields.tokenKept")
                : repository?.token === "unreadable"
                  ? t("fields.tokenUnreadable")
                  : t("fields.tokenHint")}{" "}
              {t(`tokenHelp.${helpKind}`)}
            </p>
            <FieldError id="git-token-error">{error("token")}</FieldError>
          </div>
          {kept || repository?.token === "unreadable" ? (
            <Checkbox id="git-remove-token" name="removeToken" label={t("fields.removeToken")} />
          ) : null}
        </div>
      </div>
      {state.field ? null : <FieldError id="git-form-error">{state.error}</FieldError>}
      {state.test ? <TestAnswer test={state.test} /> : null}
      <DialogActions>
        <Button variant="ghost" onClick={onDone}>
          {t("cancel")}
        </Button>
        <Button type="submit" name="intent" value="test" variant="secondary" loading={pending}>
          {t("testButton")}
        </Button>
        <Button type="submit" name="intent" value="save" loading={pending}>
          {t("save")}
        </Button>
      </DialogActions>
    </form>
  );
};
