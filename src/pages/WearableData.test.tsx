import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { beforeAll, describe, expect, it, vi } from "vitest";
import { renderWithApp } from "@/test/renderWithApp";
import * as ai from "@guru/shared/api/aiService";
import * as wearables from "@guru/shared/api/wearablesService";
import WearableData from "./WearableData";

const log = (id: string, day: number, values: Partial<wearables.BiometricLog>): wearables.BiometricLog => ({
  id,
  user_id: "user-a",
  heart_rate: null,
  sleep_hours: null,
  steps: null,
  stress_level: null,
  hrv: null,
  blood_oxygen: null,
  source: "manual",
  notes: null,
  logged_at: `2026-12-${String(day).padStart(2, "0")}T08:00:00Z`,
  created_at: `2026-12-${String(day).padStart(2, "0")}T08:00:00Z`,
  ...values,
});

// Newest first, as the API returns them.
const logs = [
  log("l3", 20, { steps: 9100, stress_level: 3, source: "google_health" }),
  log("l2", 19, { sleep_hours: 6.5, heart_rate: 64, steps: 7000 }),
  log("l1", 18, { sleep_hours: 7, heart_rate: 66 }),
];

vi.mock("@/components/wearables/GoogleHealthCard", () => ({ GoogleHealthCard: () => <div>Google Health connection</div> }));
vi.mock("@guru/shared/api/wearablesService", () => ({
  listBiometricLogs: vi.fn(),
  createBiometricLog: vi.fn(),
}));
const analysed = {
  analysis: {
    insights: [{ title: "Short sleep", description: "Less than your usual", severity: "medium" as const }],
    recommendations: ["Wind down earlier tonight"],
    correlations: [],
    risk_level: "medium" as const,
  },
  historical_count: 3,
  from_ai: true,
};
vi.mock("@guru/shared/api/aiService", () => ({ analyzeBiometrics: vi.fn() }));

beforeAll(() => {
  // The stress slider measures itself.
  globalThis.ResizeObserver ??= class {
    observe() {}
    unobserve() {}
    disconnect() {}
  } as unknown as typeof ResizeObserver;
});

const show = (data = logs) => {
  vi.mocked(wearables.listBiometricLogs).mockResolvedValue(data);
  vi.mocked(ai.analyzeBiometrics).mockResolvedValue(analysed);
  return renderWithApp(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <WearableData />
    </QueryClientProvider>,
  );
};

describe("WearableData", () => {
  it("shows the newest value of each reading, even from different days", async () => {
    show();
    const latest = (await screen.findByRole("heading", { name: "Latest readings" })).closest("section")!;
    expect(await within(latest).findByText("9,100")).toBeInTheDocument(); // steps from the 20th
    expect(within(latest).getByText("6.5")).toBeInTheDocument(); // sleep from the 19th
    expect(within(latest).getByText("64")).toBeInTheDocument();
    expect(within(latest).getByText("3")).toBeInTheDocument();
  });

  it("lists the history with where each reading came from", async () => {
    show();
    const history = (await screen.findByRole("heading", { name: "History" })).closest("section")!;
    expect(await within(history).findByText("Google Health")).toBeInTheDocument();
    expect(within(history).getAllByText("Added by hand")).toHaveLength(2);
  });

  it("says how to start when there are no readings", async () => {
    show([]);
    expect(await screen.findByText("No readings yet")).toBeInTheDocument();
    expect(screen.getAllByText("No reading yet. Connect a device or add one below.")).toHaveLength(4);
  });

  it("keeps the reading but skips the analysis when no model answered", async () => {
    vi.mocked(wearables.createBiometricLog).mockResolvedValue(log("new", 21, { steps: 4000 }));
    vi.mocked(ai.analyzeBiometrics).mockResolvedValueOnce({ ...analysed, from_ai: false });
    show();
    fireEvent.change(await screen.findByLabelText("Steps"), { target: { value: "4000" } });
    fireEvent.click(screen.getByRole("button", { name: "Save and see what it means" }));

    await waitFor(() => expect(wearables.createBiometricLog).toHaveBeenCalled());
    await waitFor(() => expect(screen.getByLabelText("Steps")).toHaveValue(null));
    expect(screen.queryByText("What this reading says")).not.toBeInTheDocument();
  });

  it("sends stress once the slider has moved", async () => {
    vi.mocked(wearables.createBiometricLog).mockResolvedValue(log("new", 21, { stress_level: 6 }));
    show();
    fireEvent.keyDown(await screen.findByRole("slider", { name: "Stress" }), { key: "ArrowRight" });
    expect(screen.getByText("Stress: 6 of 10")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Save and see what it means" }));
    await waitFor(() => expect(wearables.createBiometricLog).toHaveBeenCalledWith(expect.objectContaining({ stress_level: 6 })));
  });

  it("saves a reading, then shows what it says", async () => {
    vi.mocked(wearables.createBiometricLog).mockResolvedValue(log("new", 21, { sleep_hours: 5 }));
    show();
    fireEvent.change(await screen.findByLabelText("Sleep (hours)"), { target: { value: "5" } });
    fireEvent.click(screen.getByRole("button", { name: "Save and see what it means" }));

    expect(await screen.findByText("What this reading says")).toBeInTheDocument();
    expect(screen.getByText("Worth watching")).toBeInTheDocument();
    expect(screen.getByText("Short sleep")).toBeInTheDocument();
    expect(screen.getByText("Wind down earlier tonight")).toBeInTheDocument();
    await waitFor(() =>
      expect(wearables.createBiometricLog).toHaveBeenCalledWith({
        sleep_hours: 5,
        heart_rate: null,
        steps: null,
        hrv: null,
        stress_level: null, // the slider wasn't touched
      }),
    );
    expect(screen.getByLabelText("Sleep (hours)")).toHaveValue(null);
    expect(screen.getByText("Stress: not added. Move the slider to add it.")).toBeInTheDocument();
  });
});
