import { afterEach } from "vitest";
import { cleanup } from "@testing-library/react";
import "@testing-library/jest-dom/vitest";

// vitest.config.ts не включает test.globals, поэтому RTL не находит глобальный
// afterEach сам и не чистит DOM между тестами — регистрируем явно.
afterEach(() => {
  cleanup();
});

// jsdom не реализует matchMedia — нужен только useSystemTheme (ThemeProvider),
// который до App.test.tsx ни один тест не задевал напрямую (остальные тесты
// рендерят отдельные компоненты, минуя ThemeProvider).
if (!window.matchMedia) {
  window.matchMedia = (query: string) => ({
    matches: false,
    media: query,
    onchange: null,
    addListener: () => {},
    removeListener: () => {},
    addEventListener: () => {},
    removeEventListener: () => {},
    dispatchEvent: () => false,
  });
}

// jsdom знает <dialog>, но не его методы. Окна (ItemDetailsDialog, UnsavedQuestion) открываются
// через showModal(): тестам нужно, чтобы open следовал за show/close, а close() слал событие close.
// Инертность фона и верхний слой — забота браузера, в jsdom их нет.
if (typeof HTMLDialogElement !== "undefined" && typeof HTMLDialogElement.prototype.showModal !== "function") {
  HTMLDialogElement.prototype.show = function show(this: HTMLDialogElement) {
    this.setAttribute("open", "");
  };
  HTMLDialogElement.prototype.showModal = function showModal(this: HTMLDialogElement) {
    this.setAttribute("open", "");
  };
  HTMLDialogElement.prototype.close = function close(this: HTMLDialogElement) {
    if (!this.hasAttribute("open")) return;
    this.removeAttribute("open");
    this.dispatchEvent(new Event("close"));
  };
}
