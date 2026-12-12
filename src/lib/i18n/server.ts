import "server-only";
import { cookies } from "next/headers";
import {
  LOCALE_COOKIE,
  parseLocale,
  translate,
  type Locale,
} from "./translate";

export async function getRequestLocale(): Promise<Locale> {
  return parseLocale((await cookies()).get(LOCALE_COOKIE)?.value);
}

export async function getServerT() {
  const locale = await getRequestLocale();
  return (text: string) => translate(locale, text);
}
