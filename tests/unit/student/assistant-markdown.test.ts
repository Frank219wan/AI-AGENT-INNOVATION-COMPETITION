import { createElement, isValidElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { AssistantMarkdown } from "../../../src/modules/student/components/assistant-markdown";

const render = (text: string) =>
  renderToStaticMarkup(createElement(AssistantMarkdown, { text }));

// React repeats children when siblings share a key, so check every array.
function duplicateKeys(node: ReactNode): string[] {
  const found: string[] = [];
  const visit = (value: ReactNode) => {
    if (Array.isArray(value)) {
      const keys = value
        .filter(isValidElement)
        .map((child) => String(child.key));
      found.push(...keys.filter((key, i) => keys.indexOf(key) !== i));
      value.forEach(visit);
    } else if (isValidElement<{ children?: ReactNode }>(value)) {
      visit(value.props.children);
    }
  };
  visit(node);
  return found;
}

describe("AssistantMarkdown", () => {
  it("renders multi-line bold paragraphs once, with unique keys", () => {
    const text =
      '**On your question — "Can I get a ticket now?"**\nThe app has **prepared** a request.\n**Next**';
    const html = render(text);
    expect(html.match(/On your question/g)).toHaveLength(1);
    expect(html).toContain("<strong>prepared</strong>");
    expect(duplicateKeys(AssistantMarkdown({ text }))).toEqual([]);
  });

  it("does not hang on a bare heading marker", () => {
    expect(render("### \nText")).toContain("Text");
  });
});
