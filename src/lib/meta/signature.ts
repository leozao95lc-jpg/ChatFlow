import { createHmac, timingSafeEqual } from "node:crypto";

/**
 * Valida o cabeçalho X-Hub-Signature-256 enviado pela Meta.
 * A assinatura é HMAC-SHA256 do corpo BRUTO da requisição com o App Secret.
 * Precisa ser o corpo exatamente como chegou — nunca o JSON re-serializado.
 */
export function verifyMetaSignature(rawBody: string, header: string | null, appSecret: string): boolean {
  if (!header || !appSecret) return false;
  const [algo, received] = header.split("=");
  if (algo !== "sha256" || !received || !/^[0-9a-f]{64}$/i.test(received)) return false;

  const expected = createHmac("sha256", appSecret).update(rawBody, "utf8").digest();
  const got = Buffer.from(received, "hex");
  return got.length === expected.length && timingSafeEqual(got, expected);
}

/** Usado nos testes e para simular eventos localmente. */
export function signMetaPayload(rawBody: string, appSecret: string): string {
  return `sha256=${createHmac("sha256", appSecret).update(rawBody, "utf8").digest("hex")}`;
}
