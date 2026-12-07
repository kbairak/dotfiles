// @ts-check
"use strict";

// Custom markdownlint rule: every list item (except the first of each list, including nested
// lists) must be preceded by a blank line. Fixable, so `markdownlint-cli2 --fix` inserts it.

const LIST_TYPES = new Set(["listOrdered", "listUnordered"]);

/** @param {string} line */
const isBlank = (line) => /^[\s>]*$/.test(line);

/** @type {import("markdownlint").Rule} */
module.exports = {
  names: ["blanks-between-list-items"],
  description: "List items should be separated by blank lines",
  tags: ["blank_lines", "bullet", "ul", "ol"],
  parser: "micromark",
  function: (params, onError) => {
    const visit = (tokens) => {
      for (const token of tokens) {
        if (LIST_TYPES.has(token.type)) {
          const prefixes = token.children.filter((child) => child.type === "listItemPrefix");
          for (const prefix of prefixes.slice(1)) {
            const lineNumber = prefix.startLine;
            const previousLine = params.lines[lineNumber - 2];
            if (previousLine !== undefined && !isBlank(previousLine)) {
              // Keep blockquote markers (e.g. "> ") so the blank line stays inside the quote.
              const leading = params.lines[lineNumber - 1].slice(0, prefix.startColumn - 1);
              const quotePrefix = leading.replace(/[^>]/g, "");
              onError({
                lineNumber,
                detail: "Expected a blank line before this list item",
                context: params.lines[lineNumber - 1].trim(),
                fixInfo: { lineNumber, editColumn: 1, insertText: `${quotePrefix}\n` },
              });
            }
          }
        }
        if (token.children.length > 0) {
          visit(token.children);
        }
      }
    };
    visit(params.parsers.micromark.tokens);
  },
};
