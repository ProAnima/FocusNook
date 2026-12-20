import { describe, expect, it } from "vitest";
import { systemLocale } from "./systemLocale";

describe("systemLocale", () => {
  it("takes the first system language the app speaks", () => {
    expect(systemLocale(["it-IT", "de-AT", "en-US"])).toBe("de");
  });

  it("matches regional and script tags by their primary subtag", () => {
    expect(systemLocale(["pt-BR"])).toBe("pt");
    expect(systemLocale(["zh-Hans-CN"])).toBe("zh");
    expect(systemLocale(["RU"])).toBe("ru");
  });

  it("falls back to English when no system language matches", () => {
    expect(systemLocale(["it-IT", "nl"])).toBe("en");
    expect(systemLocale([])).toBe("en");
  });
});
