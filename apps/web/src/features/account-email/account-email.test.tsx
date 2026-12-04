import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { EmailChangeStatus } from "@/server/domains/identity/services/email-change";

const change = vi.hoisted(() => ({
  requestEmailChange: vi.fn(),
  confirmEmailChange: vi.fn(),
  cancelEmailChange: vi.fn(),
}));
const navigation = vi.hoisted(() => ({
  redirect: vi.fn((url: string) => {
    throw new Error(`redirect:${url}`);
  }),
}));
const flash = vi.hoisted(() => ({ flashToast: vi.fn() }));
vi.mock("@/server/domains/identity/actions/email-change", () => change);
vi.mock("@/server/http/request-headers", () => ({ requestHeaders: async () => new Headers() }));
vi.mock("@/server/http/flash-toast", () => flash);
vi.mock("next/navigation", () => navigation);

const actions = await import("./actions");
const { EmailSection } = await import("./EmailSection");
const { RequestForm } = await import("./RequestForm");
const { CodeStep } = await import("./CodeStep");

const form = (fields: Record<string, string>) => {
  const data = new FormData();
  for (const [key, value] of Object.entries(fields)) data.set(key, value);
  return data;
};
const status = (over: Partial<EmailChangeStatus> = {}): EmailChangeStatus => ({
  email: "gina@oldco.com",
  owner: null,
  mailWorking: true,
  hasPassword: true,
  twoFactor: false,
  open: null,
  ...over,
});
const page = (over: Partial<EmailChangeStatus> = {}) =>
  renderToStaticMarkup(<EmailSection status={status(over)} />);

beforeEach(() => vi.clearAllMocks());

describe("requestEmailChangeFromForm (197)", () => {
  it("passes the fields on and goes to the code step", async () => {
    change.requestEmailChange.mockResolvedValueOnce({ ok: true, email: "g@newco.com" });
    await expect(
      actions.requestEmailChangeFromForm(
        {},
        form({ email: "g@newco.com", password: "pw", code: "123456" }),
      ),
    ).rejects.toThrow("redirect:/account/email");
    expect(change.requestEmailChange).toHaveBeenCalledWith(expect.any(Headers), {
      email: "g@newco.com",
      password: "pw",
      code: "123456",
    });
  });

  it("keeps the address, never the password, and says how long to wait", async () => {
    change.requestEmailChange.mockResolvedValueOnce({ ok: false, error: "wrong_password" });
    expect(
      await actions.requestEmailChangeFromForm({}, form({ email: "g@newco.com", password: "x" })),
    ).toEqual({ error: "wrong_password", email: "g@newco.com" });
    change.requestEmailChange.mockResolvedValueOnce({
      ok: false,
      error: "wait",
      retryAfterSeconds: 42,
    });
    expect(await actions.requestEmailChangeFromForm({}, form({ email: "g@newco.com" }))).toEqual({
      error: "wait",
      email: "g@newco.com",
      seconds: 42,
    });
  });

  it("draws the page again when email stopped working, and signs a stranger in", async () => {
    change.requestEmailChange.mockResolvedValueOnce({ ok: false, error: "no_email" });
    await expect(actions.requestEmailChangeFromForm({}, form({}))).rejects.toThrow(
      "redirect:/account/email",
    );
    change.requestEmailChange.mockResolvedValueOnce({ ok: false, error: "not_signed_in" });
    await expect(actions.requestEmailChangeFromForm({}, form({}))).rejects.toThrow(
      "redirect:/sign-in",
    );
  });
});

describe("confirmEmailChangeFromForm and cancelEmailChangeFromForm (197)", () => {
  it("changes it, with a toast on the page it comes back to", async () => {
    change.confirmEmailChange.mockResolvedValueOnce({ ok: true, email: "g@newco.com" });
    await expect(actions.confirmEmailChangeFromForm({}, form({ code: "123456" }))).rejects.toThrow(
      "redirect:/account/email",
    );
    expect(change.confirmEmailChange).toHaveBeenCalledWith(expect.any(Headers), {
      code: "123456",
    });
    expect(flash.flashToast).toHaveBeenCalledWith("emailChanged");
  });

  it("says a wrong code with the tries left", async () => {
    change.confirmEmailChange.mockResolvedValueOnce({
      ok: false,
      error: "wrong_code",
      attemptsLeft: 3,
    });
    expect(await actions.confirmEmailChangeFromForm({}, form({ code: "000000" }))).toEqual({
      error: "wrong_code",
      attemptsLeft: 3,
    });
    expect(flash.flashToast).not.toHaveBeenCalled();
  });

  it("ends the change on Use another address", async () => {
    change.cancelEmailChange.mockResolvedValueOnce({ ok: true });
    await expect(actions.cancelEmailChangeFromForm()).rejects.toThrow("redirect:/account/email");
    expect(change.cancelEmailChange).toHaveBeenCalled();
  });
});

describe("Account › Email's states (197)", () => {
  it("shows the address and the form: new address and password, no code without two-factor", () => {
    const html = page();
    expect(html).toContain("gina@oldco.com");
    expect(html).toContain('name="email"');
    expect(html).toContain('name="password"');
    expect(html).not.toContain('name="code"');
    expect(html).toContain("Send a code");
  });

  it("asks two-factor's code when it's on", () => {
    expect(page({ twoFactor: true })).toContain('name="code"');
  });

  it("sends a provider-owned email to its provider, with no form", () => {
    const html = page({ owner: { kind: "scim", provider: "Oldco Entra" } });
    expect(html).toContain("Oldco Entra manages your email");
    expect(html).not.toContain('name="password"');
  });

  it("says to ask an administrator when email isn't working", () => {
    const html = page({ mailWorking: false });
    expect(html).toContain("Ask an administrator");
    expect(html).not.toContain('name="password"');
  });

  it("sends an account with no password to Sign-in methods", () => {
    const html = page({ hasPassword: false });
    expect(html).toContain("Set a password first");
    expect(html).toContain('href="/account/sign-in-methods"');
    expect(html).not.toContain('name="password"');
  });

  it("shows the code step of an open change, with the way back", () => {
    const html = page({
      open: { newEmail: "gina@newco.com", expiresAt: new Date("2026-12-04T12:15:00Z") },
    });
    expect(html).toContain("Check gina@newco.com");
    expect(html).toContain('dateTime="2026-12-04T12:15:00.000Z"');
    expect(html).toContain('name="code"');
    expect(html).toContain("Use another address");
    expect(html).not.toContain('name="password"');
  });

  it("says a refusal under its field, and the others above the form", () => {
    const wrong = renderToStaticMarkup(
      <RequestForm twoFactor={false} initial={{ error: "wrong_password", email: "g@newco.com" }} />,
    );
    expect(wrong).toContain("The password is wrong");
    expect(wrong).toContain('id="password-error"');
    expect(wrong).toContain('value="g@newco.com"');
    const waiting = renderToStaticMarkup(
      <RequestForm twoFactor={false} initial={{ error: "wait", seconds: 42 }} />,
    );
    expect(waiting).toContain("Wait 42 seconds");
  });

  it("says a wrong code in the box, and an ended code in a notice", () => {
    const at = new Date("2026-12-04T12:15:00Z");
    const tries = renderToStaticMarkup(
      <CodeStep
        email="g@newco.com"
        expiresAt={at}
        initial={{ error: "wrong_code", attemptsLeft: 2 }}
      />,
    );
    expect(tries).toContain("2 tries left");
    const expired = renderToStaticMarkup(
      <CodeStep email="g@newco.com" expiresAt={at} initial={{ error: "expired" }} />,
    );
    expect(expired).toContain("This code has expired");
  });
});
