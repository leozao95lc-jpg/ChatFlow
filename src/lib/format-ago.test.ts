import { describe, expect, it } from "vitest";
import { formatAgo } from "./health";

describe("tempo legível", () => {
  it("usa minutos, horas e dias", () => {
    expect(formatAgo(0)).toBe("há 0 min");
    expect(formatAgo(45)).toBe("há 45 min");
    expect(formatAgo(180)).toBe("há 3 h");
    expect(formatAgo(60 * 24)).toBe("há 1 dia");
    expect(formatAgo(23904)).toBe("há 17 dias");
  });
});
