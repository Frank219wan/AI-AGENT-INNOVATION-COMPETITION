import type { en } from "./en";
export type Locale = "en" | "zh-CN";
export type Message = string | { readonly one: string; readonly other: string };
export type MessageKey = keyof typeof en;
export type Catalog = Record<MessageKey, Message>;
export type Parameters = Record<string, string | number>;
export type Translate = (key: MessageKey, values?: Parameters) => string;
