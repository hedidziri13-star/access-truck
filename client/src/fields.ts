// Attributs des champs de formulaire, dérivés des schémas zod de
// server/src/actions.ts (remplace le macro actionFields du SDK Muse, qui
// lisait actions.ts au moment du build).
//
// Règles reprises du SDK : un champ string avec une longueur minimale > 0
// est `required` (sauf s'il est optionnel / avec défaut) ; maxLength vient
// de .max() ; type "email" vient de .email(). Ces attributs sont étalés sur
// les <input>/<textarea> : {...FIELDS.register.name}, etc.

export type FieldProps = {
  name: string;
  required?: boolean;
  minLength?: number;
  maxLength?: number;
  min?: number;
  max?: number;
  step?: number | "any";
  type?: "email" | "url" | "number";
};

type Described = FieldProps | { [field: string]: Described };

type RequestFields<S> = S extends { shape: infer Shape }
  ? { readonly [F in keyof Shape]: RequestFields<Shape[F]> }
  : S extends { element: infer Item }
    ? RequestFields<Item>
    : S extends { unwrap(): infer Inner }
      ? RequestFields<Inner>
      : FieldProps;

type ActionRequestFields<A> = A extends { request: { shape: infer Shape } }
  ? { readonly [F in keyof Shape]: RequestFields<Shape[F]> }
  : Record<never, never>;

export type ActionFields<A> = {
  readonly [K in keyof A]: ActionRequestFields<A[K]>;
};

const FIELDS: Record<string, Record<string, Described>> = {
  register: {
    name: { name: "name", required: true, minLength: 1, maxLength: 80 },
    company: { name: "company", maxLength: 100 },
    email: { name: "email", required: true, maxLength: 160, type: "email" },
    password: { name: "password", required: true, minLength: 8, maxLength: 120 },
  },
  login: {
    email: { name: "email", required: true, maxLength: 160, type: "email" },
    password: { name: "password", required: true, minLength: 1, maxLength: 120 },
  },
  requestReset: {
    email: { name: "email", required: true, maxLength: 160, type: "email" },
  },
  resetPassword: {
    email: { name: "email", required: true, maxLength: 160, type: "email" },
    code: { name: "code", required: true, minLength: 4, maxLength: 12 },
    newPassword: { name: "newPassword", required: true, minLength: 8, maxLength: 120 },
  },
  adminSaveSettings: {
    companyName: { name: "companyName", required: true, minLength: 1, maxLength: 100 },
    contactEmail: { name: "contactEmail", maxLength: 160 },
    legalText: { name: "legalText", required: true, minLength: 1, maxLength: 8000 },
  },
  sendContact: {
    name: { name: "name", required: true, minLength: 1, maxLength: 80 },
    email: { name: "email", required: true, maxLength: 160, type: "email" },
    message: { name: "message", required: true, minLength: 1, maxLength: 3000 },
  },
  saveTruck: {
    name: { name: "name", required: true, minLength: 1, maxLength: 80 },
  },
  searchPlaces: {
    q: { name: "q", required: true, minLength: 2, maxLength: 160 },
  },
  computeRoute: {
    profile: {
      product: { name: "product", maxLength: 60 },
    },
  },
};

export function actionFields<A>(): ActionFields<A> {
  return FIELDS as unknown as ActionFields<A>;
}
