"use client";

import { useTranslations } from "next-intl";
import { useActionState, useEffect, useState } from "react";
import { Help } from "@/components/help/Help";
import { Button } from "@/components/ui/Button";
import { Dialog, DialogActions } from "@/components/ui/Dialog";
import { FieldError } from "@/components/ui/Field";
import { LocalTime } from "@/components/ui/LocalTime";
import { Table, Td, Th } from "@/components/ui/Table";
import type { GitRepositoryView } from "@/server/domains/git/services/git-repositories";
import { removeGitRepositoryFromForm } from "./actions";
import { GitRepositoryForm } from "./GitRepositoryForm";
import type { GitRemoveState } from "./types";

const rowButton =
  "rounded-control px-2 py-1 text-xs text-muted hover:bg-tint hover:text-fg outline-offset-2 focus-visible:outline-2 focus-visible:outline-focus pointer-coarse:min-h-11";

/** A dialog a button opens, each opening a fresh form. */
const useDialog = () => {
  const [open, setOpen] = useState(false);
  const [round, setRound] = useState(0);
  const close = () => {
    setOpen(false);
    setRound((r) => r + 1);
  };
  return { open, round, show: () => setOpen(true), close };
};

const RemoveForm = ({
  repository,
  onDone,
}: {
  repository: GitRepositoryView;
  onDone: () => void;
}) => {
  const t = useTranslations("admin.settings.git");
  const [state, action, pending] = useActionState<GitRemoveState, FormData>(
    removeGitRepositoryFromForm,
    {},
  );
  useEffect(() => {
    if (state.done) onDone();
  }, [state, onDone]);
  return (
    <form action={action} className="grid gap-4">
      <input type="hidden" name="id" value={repository.id} />
      <p className="text-sm text-muted">{t("removeBody")}</p>
      <FieldError id={`git-remove-${repository.id}-error`}>{state.error}</FieldError>
      <DialogActions>
        <Button variant="ghost" onClick={onDone}>
          {t("cancel")}
        </Button>
        <Button type="submit" variant="destructive" loading={pending}>
          {t("removeSubmit")}
        </Button>
      </DialogActions>
    </form>
  );
};

const Row = ({ repository }: { repository: GitRepositoryView }) => {
  const t = useTranslations("admin.settings.git");
  const edit = useDialog();
  const remove = useDialog();
  return (
    <tr>
      <Td className="font-mono">{repository.name}</Td>
      <Td>
        <span className="font-mono">{repository.host}</span>
        <span className="block text-xs text-muted">{t(`hostKinds.${repository.hostKind}`)}</span>
        {repository.needsHttps ? (
          <span className="block text-xs text-warning-text">{t("needsHttps")}</span>
        ) : null}
      </Td>
      <Td className="font-mono">{repository.branch}</Td>
      <Td>{t(`uses.${repository.use}`)}</Td>
      <Td>{t(`tokenStates.${repository.token}`)}</Td>
      <Td>
        {t(`visibilities.${repository.visibility}`)}
        {repository.visibilityReadAt ? (
          <span className="block text-xs text-muted">
            {t.rich("visibilityRead", {
              time: () => <LocalTime value={repository.visibilityReadAt as Date} />,
            })}
          </span>
        ) : null}
      </Td>
      <Td className="text-right whitespace-nowrap">
        <button
          type="button"
          onClick={edit.show}
          aria-label={t("editAria", { name: repository.name })}
          className={rowButton}
        >
          {t("edit")}
        </button>
        <button
          type="button"
          onClick={remove.show}
          aria-label={t("removeAria", { name: repository.name })}
          className={rowButton}
        >
          {t("remove")}
        </button>
        <Dialog
          open={edit.open}
          onClose={edit.close}
          size="xlarge"
          title={t("editTitle", { name: repository.name })}
        >
          <GitRepositoryForm key={edit.round} repository={repository} onDone={edit.close} />
        </Dialog>
        <Dialog
          open={remove.open}
          onClose={remove.close}
          size="small"
          title={t("removeTitle", { name: repository.name })}
        >
          <RemoveForm key={remove.round} repository={repository} onDone={remove.close} />
        </Dialog>
      </Td>
    </tr>
  );
};

/**
 * Admin › Settings › Git repositories (152): the repositories root linked, for 153 to push the
 * plugin marketplaces to and 154 to import from, with Add, Edit (and Test connection) and Remove.
 * Never a token: only whether one is kept and opens.
 */
export const GitRepositories = ({ repositories }: { repositories: GitRepositoryView[] }) => {
  const t = useTranslations("admin.settings.git");
  const add = useDialog();
  return (
    <div className="grid gap-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="grid gap-1">
          <div className="flex items-center gap-2">
            <h2 className="text-base font-semibold text-fg">{t("title")}</h2>
            <Help id="git-repositories" />
          </div>
          <p className="text-sm text-muted">{t("intro")}</p>
        </div>
        <Button onClick={add.show}>{t("add")}</Button>
      </div>
      {repositories.length === 0 ? (
        <p className="text-sm text-muted">{t("empty")}</p>
      ) : (
        <div className="overflow-x-auto">
          <Table>
            <thead>
              <tr>
                <Th>{t("columns.name")}</Th>
                <Th>{t("columns.host")}</Th>
                <Th>{t("columns.branch")}</Th>
                <Th>{t("columns.use")}</Th>
                <Th>{t("columns.token")}</Th>
                <Th>{t("columns.visibility")}</Th>
                <Th>
                  <span className="sr-only">{t("columns.actions")}</span>
                </Th>
              </tr>
            </thead>
            <tbody>
              {repositories.map((repository) => (
                <Row key={repository.id} repository={repository} />
              ))}
            </tbody>
          </Table>
        </div>
      )}
      <Dialog open={add.open} onClose={add.close} size="xlarge" title={t("addTitle")}>
        <GitRepositoryForm key={add.round} repository={null} onDone={add.close} />
      </Dialog>
    </div>
  );
};
