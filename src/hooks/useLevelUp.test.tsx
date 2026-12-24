// The level-up moment on the web (#244): the server raises the level, and
// the page only claims the moment, so it shows once across devices.
import { act, renderHook, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { useLevelUp } from "./useLevelUp";

const claimLevelUp = vi.hoisted(() => vi.fn());
vi.mock("@guru/shared/api/profileService", () => ({ claimLevelUp }));

const wrapper = ({ children }: { children: ReactNode }) => (
  <QueryClientProvider client={new QueryClient()}>{children}</QueryClientProvider>
);

beforeEach(() => claimLevelUp.mockReset());

describe("useLevelUp", () => {
  it("claims a level not yet celebrated and shows the moment", async () => {
    claimLevelUp.mockResolvedValue({ celebrate: true, from_level: 2, to_level: 4 });
    const { result } = renderHook(() => useLevelUp({ level: 4, level_celebrated: 2 }), { wrapper });

    await waitFor(() => expect(result.current.showLevelUp).toBe(true));
    expect([result.current.oldLevel, result.current.newLevel]).toEqual([2, 4]);
    expect(claimLevelUp).toHaveBeenCalledTimes(1);

    act(() => result.current.closeLevelUp());
    expect(result.current.showLevelUp).toBe(false);
  });

  it("stays quiet when another device already showed it", async () => {
    claimLevelUp.mockResolvedValue({ celebrate: false, from_level: 3, to_level: 3 });
    const { result } = renderHook(() => useLevelUp({ level: 3, level_celebrated: 2 }), { wrapper });

    await waitFor(() => expect(claimLevelUp).toHaveBeenCalledTimes(1));
    expect(result.current.showLevelUp).toBe(false);
  });

  it("asks nothing while the level is already celebrated", () => {
    renderHook(() => useLevelUp({ level: 3, level_celebrated: 3 }), { wrapper });
    expect(claimLevelUp).not.toHaveBeenCalled();
  });

  it("asks once for the same level, however often the profile is read", async () => {
    claimLevelUp.mockResolvedValue({ celebrate: true, from_level: 1, to_level: 2 });
    const { rerender } = renderHook(({ p }) => useLevelUp(p), {
      wrapper,
      initialProps: { p: { level: 2, level_celebrated: 1 } },
    });
    rerender({ p: { level: 2, level_celebrated: 1 } });

    await waitFor(() => expect(claimLevelUp).toHaveBeenCalledTimes(1));
  });
});
