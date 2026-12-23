import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { renderWithApp } from "@/test/renderWithApp";
import CopingTools from "./CopingTools";

const api = vi.hoisted(() => ({ uses: [] as unknown[], record: vi.fn() }));
vi.mock("@/contexts/AuthContext", () => ({ useAuth: () => ({ user: { id: "user-a" } }) }));
vi.mock("@guru/shared/api/recoveryService", () => ({
  listCopingUses: async () => api.uses,
  // Stored like the server does, so the refetch after a use still has it.
  recordCopingUse: (use: object) => {
    api.record(use);
    const row = { id: `u${api.uses.length + 1}`, name: null, created_at: new Date().toISOString(), ...use };
    api.uses = [row, ...api.uses];
    return Promise.resolve(row);
  },
}));

const show = (path = "/coping") =>
  renderWithApp(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <CopingTools />
    </QueryClientProvider>,
    { path },
  );

// The AI-backed panels have their own data; this file covers the page itself.
vi.mock("@/components/coping/GuidedMeditations", () => ({ GuidedMeditations: () => <div>meditations panel</div> }));
vi.mock("@/components/coping/PersonalizedStrategies", () => ({ PersonalizedStrategies: () => <div>strategies panel</div> }));

// Radix tabs switch on mousedown, not click.
const openTab = (name: string) => fireEvent.mouseDown(screen.getByRole("tab", { name }), { button: 0 });

describe("CopingTools", () => {
  beforeEach(() => {
    api.uses = [];
  });

  it("opens on Breathe with the box breathing set-up", () => {
    show();
    expect(screen.getByRole("tablist", { name: "Kinds of coping tools" })).toBeInTheDocument();
    expect(screen.getByRole("tab", { name: "Breathe and meditate" })).toHaveAttribute("aria-selected", "true");
    expect(screen.getByRole("button", { name: "Start breathing for 5 min" })).toBeInTheDocument();
    expect(screen.getByText("meditations panel")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Longer breaths" }));
    expect(screen.getByText("5s")).toBeInTheDocument();
  });

  it("opens the tab named in ?tab=", () => {
    show("/coping?tab=strategies");
    expect(screen.getByRole("tab", { name: "Strategies for you" })).toHaveAttribute("aria-selected", "true");
    expect(screen.getByText("strategies panel")).toBeInTheDocument();
    expect(screen.getAllByText(/^\d+ min$/)).toHaveLength(4);
  });

  it("goes from Read affirmations to the Affirmations tab", () => {
    show();
    openTab("Strategies for you");
    fireEvent.click(screen.getByRole("button", { name: /Read Affirmations/i }));
    expect(screen.getByRole("tab", { name: "Affirmations" })).toHaveAttribute("aria-selected", "true");
    expect(screen.getByText("Today's affirmation")).toBeInTheDocument();
    const panel = screen.getByRole("tabpanel", { name: "Affirmations" });
    expect(within(panel).getAllByRole("listitem")).toHaveLength(5);
  });

  it("records a strategy done away from the app, then shows it done today", async () => {
    show("/coping?tab=strategies");
    const walk = screen.getByText("Take a Walk").closest("li") as HTMLElement;
    fireEvent.click(within(walk).getByRole("button", { name: "I did this" }));

    await waitFor(() => expect(api.record).toHaveBeenCalledWith({ tool: "strategy", name: "walk" }));
    expect(await within(walk).findByText("Done today")).toBeInTheDocument();
  });
});
