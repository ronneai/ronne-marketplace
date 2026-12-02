"use client";

import { X } from "lucide-react";
import { useTranslations } from "next-intl";
import { type ClipboardEvent, type KeyboardEvent, useRef, useState } from "react";
import { cn } from "@/components/ui/cn";
import { touchFieldClasses } from "@/components/ui/Field";

/**
 * What root typed or pasted, as hosts: split on spaces, commas and lines, lower-cased, and a pasted
 * address cut to its host (`https://GitHub.com/acme/skills` → `github.com`). Hosts already listed
 * aren't added twice. The server still checks each one and names the first it refuses.
 */
export const addHosts = (hosts: readonly string[], text: string): string[] => {
  const next = [...hosts];
  for (const part of text.split(/[\s,;]+/)) {
    const host = part
      .trim()
      .replace(/^[a-z][a-z0-9+.-]*:\/\//i, "")
      .replace(/^[^@/]*@/, "")
      .replace(/\/.*$/, "")
      .toLowerCase();
    if (host !== "" && !next.includes(host)) next.push(host);
  }
  return next;
};

/**
 * The hosts imports may fetch from (154), as chips: each with a button that takes it off, and a
 * field where a host typed becomes a chip on Enter, a comma, a space or leaving the field.
 * Backspace in the empty field takes off the last one. The form posts them in `name`, one a line,
 * with whatever is still in the field, so Save never drops a host typed but not yet added.
 */
export const HostChips = ({
  id,
  name,
  initial,
  invalid,
  describedBy,
  labelledBy,
}: {
  id: string;
  name: string;
  initial: readonly string[];
  invalid?: boolean;
  describedBy?: string;
  labelledBy?: string;
}) => {
  const t = useTranslations("admin.settings.imports.hosts");
  const [hosts, setHosts] = useState<string[]>([...initial]);
  const [draft, setDraft] = useState("");
  const field = useRef<HTMLInputElement>(null);

  const commit = (text = draft) => {
    setHosts((before) => addHosts(before, text));
    setDraft("");
  };
  const remove = (host: string) => {
    setHosts((before) => before.filter((other) => other !== host));
    field.current?.focus();
  };
  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === "Enter" || event.key === "," || event.key === " ") {
      // Enter adds the host; it doesn't send the form.
      event.preventDefault();
      commit();
    } else if (event.key === "Backspace" && draft === "" && hosts.length > 0) {
      event.preventDefault();
      setHosts((before) => before.slice(0, -1));
    }
  };
  const onPaste = (event: ClipboardEvent<HTMLInputElement>) => {
    const text = event.clipboardData.getData("text");
    if (!/[\s,;]/.test(text.trim())) return;
    event.preventDefault();
    commit(`${draft} ${text}`);
  };

  return (
    <div
      aria-invalid={invalid}
      className={cn(
        "flex min-h-9 w-full max-w-xl flex-wrap items-center gap-1.5 rounded-control border border-strong bg-surface px-2 py-1.5",
        "focus-within:border-fg focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-focus",
        "aria-invalid:border-error",
      )}
    >
      <input type="hidden" name={name} value={addHosts(hosts, draft).join("\n")} />
      <ul aria-label={t("listLabel")} className="contents">
        {hosts.map((host) => (
          <li
            key={host}
            className="inline-flex items-center gap-0.5 rounded-control border border-hairline bg-tint py-0.5 pr-0.5 pl-2 font-mono text-xs text-fg"
          >
            {host}
            <button
              type="button"
              onClick={() => remove(host)}
              aria-label={t("remove", { host })}
              title={t("remove", { host })}
              className="inline-flex size-5 cursor-pointer items-center justify-center rounded-control text-muted outline-offset-1 hover:bg-surface hover:text-fg focus-visible:outline-2 focus-visible:outline-focus pointer-coarse:size-8"
            >
              <X aria-hidden="true" className="size-3.5" />
            </button>
          </li>
        ))}
      </ul>
      <input
        ref={field}
        id={id}
        value={draft}
        onChange={(event) => setDraft(event.target.value)}
        onKeyDown={onKeyDown}
        onPaste={onPaste}
        onBlur={() => commit()}
        placeholder={hosts.length === 0 ? t("placeholderEmpty") : t("placeholder")}
        aria-labelledby={labelledBy}
        aria-describedby={describedBy}
        autoCapitalize="none"
        autoComplete="off"
        spellCheck={false}
        className={cn(
          "h-6 min-w-40 flex-1 bg-transparent font-mono text-sm text-fg outline-none placeholder:font-sans placeholder:text-muted/60",
          // 16px on touch, so a phone doesn't zoom in on the field.
          touchFieldClasses,
        )}
      />
    </div>
  );
};
