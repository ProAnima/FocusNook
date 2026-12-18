import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import type { UpdatesModel } from "../../shared/useUpdates";
import { UpdateSection } from "./UpdateSection";
import { UpdateSectionNotice } from "./UpdateSectionNotice";
import type { UpdateKey } from "./UpdateSection.types";

const t = (key: UpdateKey) => key;
function model(patch: Partial<UpdatesModel["snapshot"]> = {}): UpdatesModel {
  return { snapshot: { phase: "idle", offer: null, received: 0, error: null, lastChecked: null, ...patch },
    actionError: null, check: vi.fn(), download: vi.fn(), cancel: vi.fn(), openDownload: vi.fn(), install: vi.fn() };
}

describe("update UI", () => {
  it("never shows a startup error banner for offline or unconfigured installs", () => {
    const { rerender, container } = render(<UpdateSectionNotice updates={model({ phase: "error", error: "network" })} t={t} prepareForInstall={async () => true} />);
    expect(container).toBeEmptyDOMElement();
    rerender(<UpdateSectionNotice updates={model({ phase: "error", error: "not_configured" })} t={t} prepareForInstall={async () => true} />);
    expect(container).toBeEmptyDOMElement();
  });

  it("passes the required save callback only after an install click", () => {
    const updates = model({ phase: "ready", offer: { version: "0.1.17", size: 4, kind: "windows" } });
    const prepare = vi.fn(async () => true);
    render(<UpdateSection updates={updates} t={t} prepareForInstall={prepare} />);
    expect(updates.install).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "updates.install" }));
    expect(updates.install).toHaveBeenCalledWith(prepare);
  });

  it("labels Android's manual install and never exposes a restart button", () => {
    const updates = model({ phase: "available", offer: { version: "0.1.17", size: 4, kind: "manual" } });
    render(<UpdateSection updates={updates} t={t} prepareForInstall={async () => true} />);
    expect(screen.getByText("updates.manualHelp")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "updates.install" })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "updates.openManual" }));
    expect(updates.openDownload).toHaveBeenCalledTimes(1);
    expect(updates.install).not.toHaveBeenCalled();
  });

  it("exposes named progress and cancellation while downloading", () => {
    const updates = model({ phase: "downloading", received: 2, offer: { version: "0.1.17", size: 4, kind: "windows" } });
    render(<UpdateSection updates={updates} t={t} prepareForInstall={async () => true} />);
    expect(screen.getByRole("progressbar", { name: "updates.progress" })).toHaveAttribute("value", "2");
    expect(screen.getByRole("button", { name: "updates.check" })).toBeDisabled();
    fireEvent.click(screen.getByRole("button", { name: "updates.cancel" }));
    expect(updates.cancel).toHaveBeenCalledOnce();
  });

  it("pulses the brand core dot beside the word only while it works", () => {
    const { container, rerender } = render(<UpdateSection updates={model({ phase: "checking" })} t={t} prepareForInstall={async () => true} />);
    const status = screen.getByRole("status");
    expect(status).toHaveTextContent("updates.checking");
    expect(status.querySelector(".pa-core--pulse")).toHaveAttribute("aria-hidden", "true");
    rerender(<UpdateSection updates={model({ phase: "idle", lastChecked: 1 })} t={t} prepareForInstall={async () => true} />);
    expect(container.querySelector(".pa-core")).toBeNull();
  });
});
