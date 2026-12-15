export type SignUpValues = { fullName: string; workspaceName: string; email: string };

export type SignUpState =
  | { status: "idle"; error: null; values: SignUpValues }
  | { status: "error"; error: string; values: SignUpValues }
  | { status: "check-email"; error: null; values: SignUpValues };

/** Fica fora do arquivo "use server": lá só funções async podem ser exportadas. */
export const EMPTY_SIGNUP: SignUpState = { status: "idle", error: null, values: { fullName: "", workspaceName: "", email: "" } };
