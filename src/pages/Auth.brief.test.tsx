import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { renderWithApp } from "@/test/renderWithApp";
import Auth from "./Auth";

// The brief in the left column on a desktop (#209).
const signIn = vi.fn();
vi.mock("@/contexts/AuthContext", () => ({ useAuth: () => ({ signIn, signUp: vi.fn(), signInWithGoogle: vi.fn() }) }));
vi.mock("@guru/shared/api/profileService", () => ({ getMyProfile: vi.fn() }));
vi.mock("@/components/auth/GoogleSignIn", () => ({ GoogleSignIn: () => null }));
vi.mock("react-router", async (importOriginal) => ({
  ...(await importOriginal<typeof import("react-router")>()),
  useNavigate: () => vi.fn(),
}));
vi.mock("@/hooks/useSessionManager", () => ({ setSessionInfo: vi.fn() }));

globalThis.ResizeObserver ??= class {
  observe() {}
  unobserve() {}
  disconnect() {}
};

const storyScroll = vi.fn();

// Where the story's sections sit: below the reading line until "scrolled".
const page = { scrolled: false };

beforeEach(() => {
  localStorage.clear();
  page.scrolled = false;
  signIn.mockResolvedValue({ id: "user-a" });
  const noop = () => {};
  window.matchMedia = (query: string) =>
    ({ matches: query === "(min-width: 1024px)", media: query, addEventListener: noop, removeEventListener: noop }) as unknown as MediaQueryList;
  // On a desktop the story scrolls in its own area (#213); jsdom has no scrollTo on elements.
  HTMLElement.prototype.scrollTo = storyScroll as unknown as typeof HTMLElement.prototype.scrollTo;
  storyScroll.mockClear();
  vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(function (this: HTMLElement) {
    const top = this.hasAttribute("data-chapter") ? (page.scrolled ? -50 : 2000) : 0;
    return { top, bottom: top, left: 0, right: 0, width: 0, height: 0, x: 0, y: top, toJSON: () => ({}) } as DOMRect;
  });
});

afterEach(() => {
  vi.restoreAllMocks();
});

const brief = () => screen.getByRole("region", { name: "Welcome to Guru" });

describe("Auth brief on a desktop", () => {
  it("shows a first-time visitor what's on the page, not the form", () => {
    renderWithApp(<Auth />, { path: "/auth" });
    const nav = within(brief()).getByRole("navigation", { name: "On this page" });
    expect(within(nav).getAllByRole("button")).toHaveLength(6);
    expect(within(nav).getByRole("button", { name: /Private by design/ })).toBeInTheDocument();
    expect(screen.queryByLabelText("Email")).not.toBeInTheDocument();
  });

  it("offers the language and light or dark at the top", () => {
    renderWithApp(<Auth />, { path: "/auth" });
    expect(screen.getByRole("radiogroup", { name: "Language" })).toBeInTheDocument();
    const mode = screen.getByRole("radiogroup", { name: "Mode" });
    expect(within(mode).getAllByRole("radio").map((r) => r.getAttribute("aria-label"))).toEqual(["Light", "Dark"]);
  });

  it("skips to the sign-in form and the end of the story", async () => {
    renderWithApp(<Auth />, { path: "/auth" });
    fireEvent.click(within(brief()).getByRole("button", { name: "Sign in" }));

    expect(screen.getByRole("heading", { name: "Sign in" })).toBeInTheDocument();
    expect(storyScroll).toHaveBeenCalledWith(expect.objectContaining({ behavior: "smooth" }));
    await waitFor(() => expect(screen.getByLabelText("Email")).toHaveFocus());
  });

  it("skips to the sign-up form from Create your account", () => {
    renderWithApp(<Auth />, { path: "/auth" });
    fireEvent.click(within(brief()).getByRole("button", { name: "Create your account" }));
    expect(screen.getByRole("heading", { name: "Create your account" })).toBeInTheDocument();
    expect(screen.getByLabelText("Confirm password")).toBeInTheDocument();
  });

  it("opens the form when the story reaches its last part", async () => {
    renderWithApp(<Auth />, { path: "/auth" });
    expect(brief()).toBeInTheDocument();

    page.scrolled = true;
    fireEvent.scroll(screen.getByRole("region", { name: "About Guru" }));
    expect(await screen.findByLabelText("Email")).toBeInTheDocument();
    expect(screen.queryByRole("region", { name: "Welcome to Guru" })).not.toBeInTheDocument();
  });

  it("tells a visitor what Guru is beside the form", () => {
    renderWithApp(<Auth />, { path: "/auth" });
    const story = screen.getByRole("region", { name: "About Guru" });
    expect(story).toHaveTextContent("Everything for the day ahead");
    expect(story).toHaveTextContent("Private by design");
  });

  it("opens sign-up, ready to type, from the story's last slide", async () => {
    renderWithApp(<Auth />, { path: "/auth" });
    const story = screen.getByRole("region", { name: "About Guru" });
    fireEvent.click(within(story).getByRole("button", { name: "Create your account" }));
    expect(screen.getByRole("heading", { level: 1, name: "Create your account" })).toBeInTheDocument();
    await waitFor(() => expect(screen.getByLabelText("Email")).toHaveFocus());
  });

  it("opens sign-in from the story's last slide", () => {
    renderWithApp(<Auth />, { path: "/auth" });
    const story = screen.getByRole("region", { name: "About Guru" });
    fireEvent.click(within(story).getByRole("button", { name: /Already have an account\?/ }));
    expect(screen.getByRole("heading", { name: "Sign in" })).toBeInTheDocument();
  });

  it("goes back to the overview from the form", () => {
    renderWithApp(<Auth />, { path: "/auth" });
    fireEvent.click(within(brief()).getByRole("button", { name: "Sign in" }));
    fireEvent.click(screen.getByRole("button", { name: "Back to the overview" }));
    expect(brief()).toBeInTheDocument();
    expect(storyScroll).toHaveBeenLastCalledWith({ top: 0, behavior: "smooth" });
  });

  it("gives a returning member the form straight away", () => {
    localStorage.setItem("guru-returning", "1");
    renderWithApp(<Auth />, { path: "/auth" });
    expect(screen.getByLabelText("Email")).toBeInTheDocument();
    expect(screen.queryByRole("region", { name: "Welcome to Guru" })).not.toBeInTheDocument();
  });

  it("still shows the brief to someone who opened the site itself", () => {
    // Opening the site redirects from "/" to here: that's a visitor.
    renderWithApp(<Auth />, { path: "/auth", state: { from: "/" } });
    expect(brief()).toBeInTheDocument();
  });

  it("gives someone sent here from another page the form straight away", () => {
    renderWithApp(<Auth />, { path: "/auth", state: { from: "/journal" } });
    expect(screen.getByLabelText("Email")).toBeInTheDocument();
  });

  it("remembers the device after a sign-in", async () => {
    localStorage.setItem("guru-returning", "1");
    renderWithApp(<Auth />, { path: "/auth" });
    localStorage.removeItem("guru-returning");
    fireEvent.change(screen.getByLabelText("Email"), { target: { value: "kavi@example.com" } });
    fireEvent.change(screen.getByLabelText("Password"), { target: { value: "a long passphrase" } });
    fireEvent.click(screen.getAllByRole("button", { name: "Sign in" }).find((b) => b.getAttribute("type") === "submit")!);
    await waitFor(() => expect(localStorage.getItem("guru-returning")).toBe("1"));
  });
});
