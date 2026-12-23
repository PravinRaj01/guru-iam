import { screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { Route, Routes, useLocation } from "react-router";
import { afterEach, describe, expect, it, vi } from "vitest";
import { renderWithApp } from "@/test/renderWithApp";
import type { Language } from "@guru/shared/i18n";
import { HealthAiConsentDialog } from "./HealthAiConsentDialog";

const Where = () => {
  const location = useLocation();
  return <p data-testid="where">{location.pathname + location.hash}</p>;
};

afterEach(() => localStorage.clear());

const show = (props: Partial<Parameters<typeof HealthAiConsentDialog>[0]> = {}, language: Language = "en") => {
  const onAgree = vi.fn();
  const onOpenChange = vi.fn();
  renderWithApp(
    <Routes>
      <Route
        path="*"
        element={
          <>
            <Where />
            <HealthAiConsentDialog
              open
              mode="connect"
              busy={false}
              onAgree={onAgree}
              onOpenChange={onOpenChange}
              {...props}
            />
          </>
        }
      />
    </Routes>,
    { path: "/wearables", language },
  );
  return { onAgree, onOpenChange, user: userEvent.setup() };
};

describe("HealthAiConsentDialog", () => {
  it("only lets the user agree after ticking the box", async () => {
    const { onAgree, user } = show();
    const agree = screen.getByRole("button", { name: "Agree and connect Google Health" });

    expect(agree).toBeDisabled();
    await user.click(screen.getByRole("checkbox", { name: /shared AI models may receive/ }));
    expect(agree).toBeEnabled();

    await user.click(agree);
    expect(onAgree).toHaveBeenCalledTimes(1);
  });

  it("shows the step and the connect wording before Google's screen", () => {
    show();
    expect(screen.getByText("Step 1 of 3: Connect with Google")).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Before you connect Google Health" })).toBeInTheDocument();
  });

  it("drops the step and words the button for an existing connection", () => {
    show({ mode: "allow" });
    expect(screen.queryByText(/Step 1 of 3/)).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Agree and let the AI use them" })).toBeInTheDocument();
  });

  it("sends the user to the own-model settings instead", async () => {
    const { onAgree, onOpenChange, user } = show();

    await user.click(screen.getByRole("button", { name: "Use my own AI model instead" }));

    expect(onOpenChange).toHaveBeenCalledWith(false);
    expect(onAgree).not.toHaveBeenCalled();
    expect(screen.getByTestId("where")).toHaveTextContent("/settings#ai-model");
  });

  it("reads in Malay", () => {
    show({}, "ms");
    expect(screen.getByText("Langkah 1 daripada 3: Sambung dengan Google")).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Sebelum anda menyambung Google Health" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Setuju dan sambung Google Health" })).toBeDisabled();
    expect(screen.queryByText(/Before you connect/)).not.toBeInTheDocument();
  });

  it("keeps every control locked while the request runs", () => {
    show({ busy: true });
    expect(screen.getByRole("checkbox")).toBeDisabled();
    expect(screen.getByRole("button", { name: "Cancel" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Use my own AI model instead" })).toBeDisabled();
  });
});
