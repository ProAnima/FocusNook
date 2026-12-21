import { describe, expect, it } from "vitest";
import { legalUrl, productSiteUrl } from "./brandStrings";

describe("studio site links (about-links)", () => {
  it("open the product page in the interface language", () => {
    expect(productSiteUrl("de")).toBe("https://proanima.net/de/products/focusnook/");
    expect(productSiteUrl("hi")).toBe("https://proanima.net/hi/products/focusnook/");
  });

  it("use the site's pt-br path for Brazilian Portuguese", () => {
    expect(productSiteUrl("pt")).toBe("https://proanima.net/pt-br/products/focusnook/");
    expect(legalUrl("pt")).toBe("https://proanima.net/pt-br/terms/");
  });

  it("open the legal page in the interface language", () => {
    expect(legalUrl("ja")).toBe("https://proanima.net/ja/terms/");
  });
});
