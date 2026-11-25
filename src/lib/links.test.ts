import { describe, expect, it } from "vitest";
import { isBotUserAgent, isLinkCode, newLinkCode, trackingBaseUrl } from "./links";
import { clickRate, funnelOf } from "./reports";

describe("links rastreados", () => {
  it("endereço público: Vercel primeiro; localhost e http nunca", () => {
    expect(trackingBaseUrl({ VERCEL: "1", VERCEL_PROJECT_PRODUCTION_URL: "chatflow-seven-phi.vercel.app", NEXT_PUBLIC_APP_URL: "http://localhost:3000" } as never)).toBe("https://chatflow-seven-phi.vercel.app");
    expect(trackingBaseUrl({ NEXT_PUBLIC_APP_URL: "http://localhost:3000" } as never)).toBeNull();
    expect(trackingBaseUrl({ NEXT_PUBLIC_APP_URL: "https://meu.dominio.com/" } as never)).toBe("https://meu.dominio.com");
    expect(trackingBaseUrl({} as never)).toBeNull();
  });
  it("códigos únicos de 10 caracteres", () => {
    const codes = new Set(Array.from({ length: 2000 }, newLinkCode));
    expect(codes.size).toBe(2000);
    expect([...codes].every(isLinkCode)).toBe(true);
  });
  it("robôs de prévia não contam como clique; navegadores sim", () => {
    for (const ua of ["facebookexternalhit/1.1", "meta-externalagent/1.1", "WhatsApp/2.23", "Mozilla/5.0 (compatible; Googlebot/2.1)", "", null]) expect(isBotUserAgent(ua)).toBe(true);
    for (const ua of [
      "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 Instagram 300.0.0.0",
      "Mozilla/5.0 (Linux; Android 14; SM-S911B) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0 Mobile Safari/537.36 Instagram 310.0",
      "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36",
    ]) expect(isBotUserAgent(ua)).toBe(false);
  });
  it("taxa de clique só sobre envios rastreados", () => {
    const f = funnelOf([{ comments: 10, requests: 5, sent: 5, tracked: 2, clicked: 1 }, { comments: 3, requests: 3, sent: 3, tracked: 0, clicked: 0 }]);
    expect(f).toEqual({ comments: 13, requests: 8, sent: 8, tracked: 2, clicked: 1 });
    expect(clickRate(f)).toBe(0.5);
    expect(clickRate({ tracked: 0, clicked: 0 })).toBeNull();
  });
});
