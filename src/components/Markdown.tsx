"use client";

import { memo } from "react";
import { Streamdown } from "streamdown";
import { createCodePlugin } from "@streamdown/code";

// Shiki highlighting; Streamdown handles half-finished markdown while tokens stream in.
const code = createCodePlugin({ themes: ["github-light", "github-dark-default"] });
const plugins = { code };

export const Markdown = memo(function Markdown({ text, streaming = false }: { text: string; streaming?: boolean }) {
  return (
    <Streamdown className="chat-md" plugins={plugins} isAnimating={streaming} animated={streaming}>
      {text}
    </Streamdown>
  );
});
