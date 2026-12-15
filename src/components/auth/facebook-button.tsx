import { signInWithFacebook } from "@/app/login/oauth";

/** Botão "Continuar com o Facebook": entra ou cria a conta em um clique. */
export function FacebookButton({ label }: { label: string }) {
  return (
    <form action={signInWithFacebook}>
      <button
        type="submit"
        className="flex h-11 w-full items-center justify-center gap-2.5 rounded-xl border bg-surface-2 text-sm font-medium transition hover:bg-surface-3"
      >
        <svg viewBox="0 0 24 24" className="size-5" aria-hidden>
          <path
            fill="#1877F2"
            d="M24 12.07C24 5.4 18.63 0 12 0S0 5.4 0 12.07c0 6.02 4.39 11.01 10.13 11.93v-8.44H7.08v-3.49h3.05V9.41c0-3.02 1.79-4.69 4.53-4.69 1.31 0 2.68.24 2.68.24v2.97h-1.51c-1.49 0-1.95.93-1.95 1.88v2.26h3.32l-.53 3.49h-2.79V24C19.61 23.08 24 18.09 24 12.07z"
          />
        </svg>
        {label}
      </button>
    </form>
  );
}

export function OrDivider() {
  return (
    <div className="my-5 flex items-center gap-3 text-xs text-muted">
      <span className="h-px flex-1 bg-border" />
      ou com e-mail
      <span className="h-px flex-1 bg-border" />
    </div>
  );
}
