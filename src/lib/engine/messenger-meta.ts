import { GraphError, graphPost } from "@/lib/meta/graph";
import type { Messenger, Recipient } from "./types";

type Button = { title: string; url: string };

/** Mensagem com botão de link (modelo "button" da Meta: texto + até 3 botões). */
export function buttonTemplate(text: string, button: Button) {
  return {
    attachment: {
      type: "template",
      payload: { template_type: "button", text, buttons: [{ type: "web_url", url: button.url, title: button.title }] },
    },
  };
}

/** Texto simples com o link no fim (plano B quando a Meta recusa o botão). */
export const textWithLink = (text: string, button: Button) => `${text.trim()}\n\n${button.title}: ${button.url}`;

/**
 * Recusa de formato (parâmetro inválido): a Meta não enviou nada, então dá para
 * mandar como texto. Limite, token e janela NÃO entram aqui (seriam recusados de novo).
 */
const isFormatRejection = (err: unknown) =>
  err instanceof GraphError && !err.isRateLimit && !err.isAuthError && !err.isOutsideWindow && err.code === 100;

/** Envios reais pela Graph API da Meta. */
export const metaMessenger: Messenger = {
  async send(accountIgId: string, token: string, recipient: Recipient, text: string, quickReplies?: { title: string; payload: string }[], button?: Button) {
    const post = (message: Record<string, unknown>) =>
      graphPost<{ message_id?: string }>(`/${accountIgId}/messages`, token, { recipient, message });
    if (button) {
      try {
        const r = await post(buttonTemplate(text, button));
        return { messageId: r.message_id ?? null };
      } catch (err) {
        if (!isFormatRejection(err)) throw err;
        const r = await post({ text: textWithLink(text, button) });
        return { messageId: r.message_id ?? null, fellBack: true };
      }
    }
    const message: Record<string, unknown> = { text };
    if (quickReplies?.length) {
      message.quick_replies = quickReplies.map((q) => ({ content_type: "text", title: q.title, payload: q.payload }));
    }
    const r = await post(message);
    return { messageId: r.message_id ?? null };
  },
  async replyToComment(commentId: string, token: string, text: string) {
    await graphPost(`/${commentId}/replies`, token, { message: text });
  },
};
