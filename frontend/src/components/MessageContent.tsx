"use client";

import React from "react";
import { Citation } from "@/lib/api";

export interface MessageContentProps {
  content: string;
  citations?: Citation[];
  onSelectCitation?: (citation: Citation) => void;
}

function renderInlineCitations(
  text: string,
  citations: Citation[] | undefined,
  onSelectCitation: ((citation: Citation) => void) | undefined,
  keyPrefix: string
): React.ReactNode {
  if (!citations || citations.length === 0) {
    return text;
  }

  const parts = text.split(/(\[[0-9,\s\-]+\])/g);
  return parts.map((part, i) => {
    const match = part.match(/^\[([0-9,\s\-]+)\]$/);
    if (!match) {
      return <React.Fragment key={`${keyPrefix}-t-${i}`}>{part}</React.Fragment>;
    }

    const rawNums = match[1].split(/[\s,]+/);
    return (
      <span
        key={`${keyPrefix}-c-${i}`}
        className="inline-flex items-center gap-0.5 mx-0.5 align-baseline"
      >
        {rawNums.map((nStr, idx) => {
          const num = parseInt(nStr.trim(), 10);
          if (Number.isNaN(num)) return null;

          const cit = citations.find((c) => c.citation_number === num);
          const isVerified = cit?.verified ?? false;

          return (
            <button
              key={`${keyPrefix}-b-${i}-${idx}`}
              type="button"
              onClick={() => cit && onSelectCitation?.(cit)}
              disabled={!cit}
              title={
                cit
                  ? `Sitasi [${num}]: Bagian ${cit.section || "Umum"} (hlm. ${cit.page_start || "-"})`
                  : `Sitasi [${num}]`
              }
              className={`inline-flex items-center justify-center px-1.5 py-0.5 text-[11px] font-bold rounded transition-colors ${
                cit ? "cursor-pointer" : "cursor-default opacity-75"
              } ${
                isVerified
                  ? "bg-indigo-100 text-indigo-700 hover:bg-indigo-200 border border-indigo-300"
                  : "bg-amber-100 text-amber-800 hover:bg-amber-200 border border-amber-300"
              }`}
            >
              [{num}]
            </button>
          );
        })}
      </span>
    );
  });
}

function renderInlineFormatting(
  text: string,
  citations: Citation[] | undefined,
  onSelectCitation: ((citation: Citation) => void) | undefined,
  keyPrefix: string
): React.ReactNode[] {
  const nodes: React.ReactNode[] = [];
  // Match inline code (`...`), bold (**...**), or italic (*...* without surrounding spaces)
  const tokenRegex = /(`[^`]+`|\*\*[^*]+\*\*|\*(?!\s)[^*]+?(?<!\s)\*)/g;
  let lastIndex = 0;
  let match: RegExpExecArray | null;
  let tokenIdx = 0;

  while ((match = tokenRegex.exec(text)) !== null) {
    if (match.index > lastIndex) {
      const plain = text.slice(lastIndex, match.index);
      nodes.push(
        <React.Fragment key={`${keyPrefix}-p-${tokenIdx}`}>
          {renderInlineCitations(plain, citations, onSelectCitation, `${keyPrefix}-p-${tokenIdx}`)}
        </React.Fragment>
      );
      tokenIdx += 1;
    }

    const token = match[0];
    if (token.startsWith("`") && token.endsWith("`")) {
      const inner = token.slice(1, -1);
      nodes.push(
        <code
          key={`${keyPrefix}-code-${tokenIdx}`}
          className="px-1.5 py-0.5 rounded bg-slate-200/75 text-slate-800 font-mono text-[12px]"
        >
          {inner}
        </code>
      );
    } else if (token.startsWith("**") && token.endsWith("**")) {
      const inner = token.slice(2, -2);
      nodes.push(
        <strong
          key={`${keyPrefix}-bold-${tokenIdx}`}
          className="font-semibold text-slate-900"
        >
          {renderInlineCitations(inner, citations, onSelectCitation, `${keyPrefix}-bold-${tokenIdx}`)}
        </strong>
      );
    } else if (token.startsWith("*") && token.endsWith("*")) {
      const inner = token.slice(1, -1);
      nodes.push(
        <em key={`${keyPrefix}-em-${tokenIdx}`} className="italic">
          {renderInlineCitations(inner, citations, onSelectCitation, `${keyPrefix}-em-${tokenIdx}`)}
        </em>
      );
    }

    tokenIdx += 1;
    lastIndex = match.index + token.length;
  }

  if (lastIndex < text.length) {
    const tail = text.slice(lastIndex);
    nodes.push(
      <React.Fragment key={`${keyPrefix}-tail`}>
        {renderInlineCitations(tail, citations, onSelectCitation, `${keyPrefix}-tail`)}
      </React.Fragment>
    );
  }

  return nodes;
}

type Block =
  | { type: "paragraph"; lines: string[] }
  | { type: "ul"; items: string[] }
  | { type: "ol"; items: string[] };

function parseBlocks(content: string): Block[] {
  const rawLines = content.split(/\r?\n/);
  const blocks: Block[] = [];
  let current: Block | null = null;

  const flush = () => {
    if (current) {
      blocks.push(current);
      current = null;
    }
  };

  for (const rawLine of rawLines) {
    const trimmed = rawLine.trim();
    if (!trimmed) {
      flush();
      continue;
    }

    const ulMatch = trimmed.match(/^[-*•]\s+(.+)$/);
    if (ulMatch) {
      if (current?.type === "ul") {
        current.items.push(ulMatch[1]);
      } else {
        flush();
        current = { type: "ul", items: [ulMatch[1]] };
      }
      continue;
    }

    const olMatch = trimmed.match(/^\d+\.\s+(.+)$/);
    if (olMatch) {
      if (current?.type === "ol") {
        current.items.push(olMatch[1]);
      } else {
        flush();
        current = { type: "ol", items: [olMatch[1]] };
      }
      continue;
    }

    if (current?.type === "paragraph") {
      current.lines.push(trimmed);
    } else {
      flush();
      current = { type: "paragraph", lines: [trimmed] };
    }
  }

  flush();
  return blocks;
}

export function MessageContent({
  content,
  citations,
  onSelectCitation,
}: MessageContentProps) {
  if (!content) return null;

  const blocks = parseBlocks(content);

  return (
    <div className="space-y-2 text-sm leading-relaxed text-slate-800 break-words">
      {blocks.map((block, bIdx) => {
        if (block.type === "ul") {
          return (
            <ul key={`b-${bIdx}`} className="list-disc pl-5 space-y-1 my-1">
              {block.items.map((item, iIdx) => (
                <li key={`b-${bIdx}-li-${iIdx}`} className="leading-relaxed">
                  {renderInlineFormatting(
                    item,
                    citations,
                    onSelectCitation,
                    `b-${bIdx}-li-${iIdx}`
                  )}
                </li>
              ))}
            </ul>
          );
        }

        if (block.type === "ol") {
          return (
            <ol key={`b-${bIdx}`} className="list-decimal pl-5 space-y-1 my-1">
              {block.items.map((item, iIdx) => (
                <li key={`b-${bIdx}-ol-${iIdx}`} className="leading-relaxed">
                  {renderInlineFormatting(
                    item,
                    citations,
                    onSelectCitation,
                    `b-${bIdx}-ol-${iIdx}`
                  )}
                </li>
              ))}
            </ol>
          );
        }

        return (
          <p key={`b-${bIdx}`} className="leading-relaxed">
            {block.lines.map((line, lIdx) => (
              <React.Fragment key={`b-${bIdx}-l-${lIdx}`}>
                {lIdx > 0 && <br />}
                {renderInlineFormatting(
                  line,
                  citations,
                  onSelectCitation,
                  `b-${bIdx}-l-${lIdx}`
                )}
              </React.Fragment>
            ))}
          </p>
        );
      })}
    </div>
  );
}
