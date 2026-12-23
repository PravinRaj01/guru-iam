import { fireEvent, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { renderWithApp } from "@/test/renderWithApp";
import { updateMyProfile } from "@guru/shared/api/profileService";
import { OnboardingWizard } from "./OnboardingWizard";

vi.mock("@guru/shared/api/authService", () => ({
  auth: {
    getUser: async () => ({ data: { user: null }, error: null }),
    getSession: async () => ({ data: { session: { user: { id: "user-a" } } }, error: null }),
  },
}));
vi.mock("@guru/shared/api/profileService", () => ({ updateMyProfile: vi.fn(), getMyProfile: vi.fn() }));

beforeEach(() => {
  vi.mocked(updateMyProfile).mockResolvedValue({} as Awaited<ReturnType<typeof updateMyProfile>>);
});

describe("OnboardingWizard", () => {
  it("shows each named step and saves the choices at the end", async () => {
    renderWithApp(<OnboardingWizard />, { path: "/onboarding" });

    expect(await screen.findByText("Step 1 of 2")).toBeInTheDocument();
    expect(screen.getByText("What you're recovering from")).toBeInTheDocument();
    const next = screen.getByRole("button", { name: "Next: your start date" });
    expect(next).toBeDisabled();

    fireEvent.click(screen.getByRole("radio", { name: "Gambling" }));
    fireEvent.click(next);

    expect(screen.getByText("Step 2 of 2")).toBeInTheDocument();
    expect(screen.getByText("When you started")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Start my journey" }));

    await waitFor(() =>
      expect(updateMyProfile).toHaveBeenCalledWith(
        expect.objectContaining({ addiction_type: "gambling", onboarding_completed: true }),
      ),
    );
  });

  it("goes back to the first step without losing the choice", async () => {
    renderWithApp(<OnboardingWizard />, { path: "/onboarding" });
    fireEvent.click(await screen.findByRole("radio", { name: "Alcohol" }));
    fireEvent.click(screen.getByRole("button", { name: "Next: your start date" }));
    fireEvent.click(screen.getByRole("button", { name: "Back" }));
    expect(screen.getByRole("radio", { name: "Alcohol" })).toHaveAttribute("aria-checked", "true");
  });
});
