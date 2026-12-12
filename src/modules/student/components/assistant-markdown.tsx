import { Fragment, type ReactNode } from "react";

// Render only the formatting used by Agent replies. React escapes all model
// text; links, raw HTML, and other Markdown syntax remain plain text.
function inline(text: string): ReactNode[] {
  return text
    .split(/(\*\*[^*\n]+\*\*)/g)
    .map((part, index) =>
      part.startsWith("**") && part.endsWith("**") ? (
        <strong key={index}>{part.slice(2, -2)}</strong>
      ) : (
        part
      ),
    );
}

export function AssistantMarkdown({ text }: { text: string }) {
  const lines = text.replace(/\r\n?/g, "\n").split("\n");
  const blocks: ReactNode[] = [];
  for (let index = 0; index < lines.length;) {
    if (!lines[index].trim()) {
      index++;
      continue;
    }
    const heading = /^(#{1,3})\s+(.+)$/.exec(lines[index]);
    if (heading) {
      const Heading = (["h3", "h4", "h5"] as const)[heading[1].length - 1];
      blocks.push(<Heading key={index}>{inline(heading[2])}</Heading>);
      index++;
      continue;
    }
    if (/^\s*[-*]\s+/.test(lines[index])) {
      const start = index;
      const items: ReactNode[] = [];
      while (index < lines.length && /^\s*[-*]\s+/.test(lines[index])) {
        items.push(
          <li key={index}>
            {inline(lines[index].replace(/^\s*[-*]\s+/, ""))}
          </li>,
        );
        index++;
      }
      blocks.push(<ul key={start}>{items}</ul>);
      continue;
    }
    const start = index;
    const paragraph: ReactNode[] = [];
    while (
      index < lines.length &&
      lines[index].trim() &&
      !/^(#{1,3}|\s*[-*])\s+/.test(lines[index])
    ) {
      if (paragraph.length) paragraph.push(<br key={`break-${index}`} />);
      // One keyed fragment per line: inline() keys restart at 0 on every line,
      // and duplicate sibling keys made React repeat bold text on each refresh.
      paragraph.push(<Fragment key={index}>{inline(lines[index])}</Fragment>);
      index++;
    }
    // A bare marker such as "### " matches neither a heading nor a paragraph;
    // keep it as text so the loop always advances.
    if (index === start) {
      paragraph.push(lines[index]);
      index++;
    }
    blocks.push(<p key={start}>{paragraph}</p>);
  }
  return <>{blocks}</>;
}
