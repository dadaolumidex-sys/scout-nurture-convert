import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { PageErrorBoundary } from "@/components/PageErrorBoundary";

afterEach(() => { cleanup(); vi.restoreAllMocks(); });

it("offers a reload instead of a blank screen when a page fails", () => {
  vi.spyOn(console, "error").mockImplementation(() => {});
  function BrokenPage(): never { throw new Error("Failed to fetch dynamically imported module"); }
  render(<PageErrorBoundary><BrokenPage /></PageErrorBoundary>);
  expect(screen.getByRole("alert")).toHaveTextContent("This page couldn’t load");
  expect(screen.getByRole("button", { name: "Reload page" })).toBeVisible();
});