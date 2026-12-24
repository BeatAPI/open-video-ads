import { describe, expect, it } from "vitest";
import { extractProductImages, parseProductFromMarkdown } from "@/lib/product-parser";

describe("Product markdown parser", () => {
  const sampleMarkdown = `
# AeroBrew Travel Grinder Pro

Precision CNC-machined portable coffee grinder designed for espresso and pour-over anywhere you travel.

Price: $149.00

- 38mm heptagonal stainless burrs for uniform extraction
- Dual-bearing central shaft eliminates wobble on every grind
- Folds down to 14cm and weighs only 430g for backpack carry
- 40 micro-step click dial calibrated for espresso through French press

![Brand Logo](https://cdn.aerobrew.example.com/assets/logo.svg)
![Tracking](https://analytics.example.com/pixel/1x1.png)
![Hero Grinder](https://cdn.aerobrew.example.com/images/grinder-hero.jpg)
![Detail Burrs](https://cdn.aerobrew.example.com/images/grinder-burrs.webp)
![Private Blocked](https://192.168.1.50/secret.jpg)
`;

  it("extracts title, price, category, selling points, and filtered https images", () => {
    const brief = parseProductFromMarkdown({
      url: "https://aerobrew.example.com/products/travel-grinder-pro",
      pageTitle: "AeroBrew Travel Grinder Pro | AeroBrew",
      markdown: sampleMarkdown,
      sourceMode: "live",
    });

    expect(brief.title).toBe("AeroBrew Travel Grinder Pro");
    expect(brief.brand).toBe("Aerobrew");
    expect(brief.price).toBe("$149.00");
    expect(brief.category).toBe("Coffee & Kitchen");
    expect(brief.sellingPoints.length).toBe(4);
    expect(brief.sellingPoints[0]).toContain("38mm heptagonal");
    expect(brief.images).toHaveLength(2);
    expect(brief.selectedImage).toBe(
      "https://cdn.aerobrew.example.com/images/grinder-hero.jpg",
    );
  });

  it("filters out svg icons, tracking pixels, and private IP image links", () => {
    const images = extractProductImages(sampleMarkdown, "Grinder");
    expect(images.map((i) => i.url)).toEqual([
      "https://cdn.aerobrew.example.com/images/grinder-hero.jpg",
      "https://cdn.aerobrew.example.com/images/grinder-burrs.webp",
    ]);
  });
});
