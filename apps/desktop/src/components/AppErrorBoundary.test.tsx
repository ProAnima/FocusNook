import { fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { AppErrorBoundary } from "./AppErrorBoundary";

function Broken(): never {
  throw new Error("Позвонить маме");
}

describe("AppErrorBoundary", () => {
  afterEach(() => vi.restoreAllMocks());

  it("shows the error screen instead of a blank window and reloads on request", () => {
    const logged: unknown[][] = [];
    vi.spyOn(console, "error").mockImplementation((...args: unknown[]) => void logged.push(args));
    const reload = vi.fn();
    render(<AppErrorBoundary onReload={reload}><Broken /></AppErrorBoundary>);

    expect(screen.getByRole("alert")).toHaveTextContent("Не удалось показать окно");
    fireEvent.click(screen.getByRole("button", { name: "Перезапустить окно" }));
    expect(reload).toHaveBeenCalledOnce();
    // Our own log line names the error type, never its message (it may quote a task).
    const ours = logged.find((args) => String(args[0]).startsWith("render failed"));
    expect(ours?.[0]).toBe("render failed (Error)");
  });

  it("renders children while nothing fails", () => {
    render(<AppErrorBoundary><p>Задачи</p></AppErrorBoundary>);
    expect(screen.getByText("Задачи")).toBeInTheDocument();
  });
});
