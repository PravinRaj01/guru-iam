// Adds the DOM matchers (toBeInTheDocument, toBeDisabled, …), sets up the API
// client, and unmounts each rendered component after its test.
import "@testing-library/jest-dom/vitest";
// The shared API client needs its browser setup before any test calls it.
import "@/services/apiClient";
import { cleanup } from "@testing-library/react";
import { afterEach } from "vitest";

afterEach(() => {
  cleanup();
  localStorage.clear();
});
