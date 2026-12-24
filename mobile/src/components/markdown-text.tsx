// The little markdown the coach writes (paragraphs, bullet and numbered
// lists, ### headings, **bold**), drawn as native text. Anything else shows
// as written.
import type { ReactNode } from "react";
import { StyleSheet, View, type ColorValue } from "react-native";

import { AppText } from "@/components/app-text";
import { spacing } from "@/theme";

type Block = { kind: "p"; text: string } | { kind: "h"; text: string } | { kind: "ul" | "ol"; items: string[] };

/** Splits the text into paragraphs, headings and lists. */
export function blocks(source: string): Block[] {
  const out: Block[] = [];
  let para: string[] = [];
  const flush = () => {
    if (para.length) out.push({ kind: "p", text: para.join(" ") });
    para = [];
  };
  for (const raw of source.replace(/\r\n/g, "\n").split("\n")) {
    const line = raw.trim();
    const bullet = /^[-*•]\s+(.*)$/.exec(line);
    const number = /^\d+[.)]\s+(.*)$/.exec(line);
    const heading = /^#{1,6}\s+(.*)$/.exec(line);
    const last = out[out.length - 1];
    if (!line) flush();
    else if (heading) {
      flush();
      out.push({ kind: "h", text: heading[1] });
    } else if (bullet || number) {
      flush();
      const kind = bullet ? "ul" : "ol";
      const text = (bullet ?? number)![1];
      if (last && last.kind === kind) last.items.push(text);
      else out.push({ kind, items: [text] });
    } else para.push(line);
  }
  flush();
  return out;
}

/** **bold** spans inside a line. */
function inline(text: string, tone?: { color: ColorValue }): ReactNode[] {
  return text.split(/(\*\*[^*]+\*\*)/g).map((part, i) =>
    part.startsWith("**") && part.endsWith("**") && part.length > 4 ? (
      <AppText key={i} weight="700" style={tone}>
        {part.slice(2, -2)}
      </AppText>
    ) : (
      part
    ),
  );
}

export function MarkdownText({ children, color }: { children: string; color?: ColorValue }) {
  const tone = color ? { color } : undefined;
  return (
    <View style={styles.body}>
      {blocks(children).map((block, i) => {
        if (block.kind === "p" || block.kind === "h")
          return (
            <AppText key={i} weight={block.kind === "h" ? "700" : undefined} style={tone}>
              {inline(block.text, tone)}
            </AppText>
          );
        return (
          <View key={i} style={styles.list}>
            {block.items.map((item, n) => (
              <View key={n} style={styles.item}>
                <AppText style={[styles.marker, tone]}>{block.kind === "ul" ? "•" : `${n + 1}.`}</AppText>
                <AppText style={[styles.flex, tone]}>{inline(item, tone)}</AppText>
              </View>
            ))}
          </View>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  body: { gap: spacing.sm },
  list: { gap: spacing.xs },
  item: { flexDirection: "row", gap: spacing.sm },
  marker: { minWidth: 18 },
  flex: { flex: 1 },
});
