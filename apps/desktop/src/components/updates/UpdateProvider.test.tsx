import { act, fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";
import { useAppUpdates } from "../../shared/useAppUpdates";
import { UpdateProvider } from "./UpdateProvider";

const mocks = vi.hoisted(() => ({ install: vi.fn(), canInstall: vi.fn(), edit: vi.fn() }));
vi.mock("../../shared/useUpdates", () => ({ useUpdates: () => ({ install: mocks.install }) }));
vi.mock("../../shared/useUpdateDraftGuard", () => ({ canInstallUpdate: mocks.canInstall }));

function Controls() {
  const { updates, prepareForInstall } = useAppUpdates();
  return <>
    <button onClick={() => void updates.install(prepareForInstall)}>Install</button>
    <button onClick={mocks.edit}>Edit</button>
  </>;
}

beforeEach(() => {
  vi.clearAllMocks();
  mocks.canInstall.mockReturnValue(true);
});

it("freezes interactions through installation and releases them after completion", async () => {
  let finish!: () => void;
  const pending = new Promise<void>((resolve) => { finish = resolve; });
  mocks.install.mockImplementation(async (prepare: () => Promise<boolean>) => {
    if (await prepare()) await pending;
  });
  render(<UpdateProvider><Controls /></UpdateProvider>);
  fireEvent.click(screen.getByText("Install"));
  fireEvent.click(screen.getByText("Edit"));
  fireEvent.click(screen.getByText("Install"));
  expect(mocks.install).toHaveBeenCalledTimes(1);
  expect(mocks.edit).not.toHaveBeenCalled();
  expect(document.documentElement).toHaveAttribute("inert");
  await act(async () => { finish(); await pending; });
  expect(document.documentElement).not.toHaveAttribute("inert");
  fireEvent.click(screen.getByText("Edit"));
  expect(mocks.edit).toHaveBeenCalledOnce();
});

it("checks the live draft registry and unfreezes a refused installation", async () => {
  mocks.canInstall.mockReturnValue(false);
  mocks.install.mockImplementation(async (prepare: () => Promise<boolean>) => {
    expect(await prepare()).toBe(false);
  });
  render(<UpdateProvider><Controls /></UpdateProvider>);
  await act(async () => { fireEvent.click(screen.getByText("Install")); });
  expect(mocks.canInstall).toHaveBeenCalledOnce();
  expect(document.documentElement).not.toHaveAttribute("inert");
  fireEvent.click(screen.getByText("Edit"));
  expect(mocks.edit).toHaveBeenCalledOnce();
});
