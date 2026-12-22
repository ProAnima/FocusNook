import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const settings = vi.hoisted(() => ({
  getTourDone: vi.fn(),
  setTourDone: vi.fn(),
}));

vi.mock("../../shared/commands", () => ({ commands: { settings } }));

import { TourProvider } from "../../shared/tour/TourProvider";
import { useState } from "react";
import { useTour, useTourOpens } from "../../shared/useTour";
import { FirstRunTour } from "./FirstRunTour";

/** The parts of the desktop window the tour points at. */
function Window() {
  const { start } = useTour();
  return (
    <>
      <div data-tour="day">day</div>
      <form data-tour="add" />
      <button data-tour="tab-notes">notes</button>
      <button data-tour="tab-reminders">reminders</button>
      <button data-tour="zen">zen</button>
      <button data-tour="pin">pin</button>
      <button data-tour="settings">settings</button>
      <button onClick={start}>show tour</button>
    </>
  );
}

/** A phone shell open on Settings: the day view comes back only when the tour opens. */
function PhoneOnSettings() {
  const { start } = useTour();
  const [tab, setTab] = useState("settings");
  useTourOpens(() => setTimeout(() => setTab("day"), 30));
  return (
    <>
      {tab === "day" && <div data-tour="day">day</div>}
      {tab === "day" && <form data-tour="add" />}
      <button data-tour="tab-notes">notes</button>
      <button data-tour="tab-reminders">reminders</button>
      <button data-tour="tab-settings">settings</button>
      <button onClick={start}>show tour</button>
    </>
  );
}

function renderTour(shell = <Window />) {
  return render(
    <TourProvider>
      {shell}
      <FirstRunTour />
    </TourProvider>,
  );
}

describe("FirstRunTour", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    settings.setTourDone.mockResolvedValue(undefined);
  });
  afterEach(cleanup);

  it("opens by itself on the first run and walks every part of the window", async () => {
    settings.getTourDone.mockResolvedValue(false);
    renderTour();

    expect(await screen.findByRole("dialog")).toBeTruthy();
    expect(screen.getByText("Шаг 1 из 8")).toBeTruthy();
    expect(document.querySelector('[data-tour="day"]')!.classList.contains("tour-target")).toBe(true);
    expect(screen.queryByRole("button", { name: "Назад" })).toBeNull();

    fireEvent.click(screen.getByRole("button", { name: "Дальше" }));
    expect(screen.getByText("Шаг 2 из 8")).toBeTruthy();
    await waitFor(() => expect(document.querySelector('[data-tour="add"]')!.classList.contains("tour-target")).toBe(true));
    expect(document.querySelector('[data-tour="day"]')!.classList.contains("tour-target")).toBe(false);

    fireEvent.click(screen.getByRole("button", { name: "Назад" }));
    expect(screen.getByText("Шаг 1 из 8")).toBeTruthy();
    for (let i = 0; i < 7; i += 1) fireEvent.click(screen.getByRole("button", { name: "Дальше" }));
    expect(screen.getByText("Шаг 8 из 8")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Пропустить" })).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "Готово" }));
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(settings.setTourDone).toHaveBeenCalledWith(true);
  });

  it("stays closed once done, and «Show tour» opens it again", async () => {
    settings.getTourDone.mockResolvedValue(true);
    renderTour();
    await act(async () => {});
    expect(screen.queryByRole("dialog")).toBeNull();

    fireEvent.click(screen.getByRole("button", { name: "show tour" }));
    expect(await screen.findByRole("dialog")).toBeTruthy();
  });

  it("Skip and Escape close it and remember it", async () => {
    settings.getTourDone.mockResolvedValue(false);
    renderTour();
    await screen.findByRole("dialog");
    fireEvent.click(screen.getByRole("button", { name: "Пропустить" }));
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(settings.setTourDone).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByRole("button", { name: "show tour" }));
    await screen.findByRole("dialog");
    fireEvent.keyDown(window, { key: "Escape" });
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(settings.setTourDone).toHaveBeenCalledTimes(2);
  });

  it("waits for the day view when started from Settings on the phone", async () => {
    settings.getTourDone.mockResolvedValue(true);
    renderTour(<PhoneOnSettings />);
    await act(async () => {});
    fireEvent.click(screen.getByRole("button", { name: "show tour" }));
    expect(await screen.findByText("Шаг 1 из 6")).toBeTruthy();
    expect(screen.getByText(/задачи выбранного дня/)).toBeTruthy();
  });

  it("does not open by itself without the settings store", async () => {
    settings.getTourDone.mockRejectedValue(new Error("no store"));
    renderTour();
    await act(async () => {});
    expect(screen.queryByRole("dialog")).toBeNull();
  });
});
