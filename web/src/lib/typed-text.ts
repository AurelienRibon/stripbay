// Text typed in a terminal, read as markdown, keeps its indents: the leading spaces of a line indented as code
// become non-breaking, which markdown neither strips nor reads as a code block. A fenced block keeps its own.
export function keepIndents(text: string): string {
  let fence = '';
  return text
    .split('\n')
    .map((line) => {
      const marker = FENCE.exec(line)?.[1] ?? '';
      if (fence) {
        if (closesFence(marker, fence)) fence = '';
        return line;
      }
      if (marker) {
        fence = marker;
        return line;
      }
      return line.replace(CODE_INDENT, (lead) => lead.replaceAll('\t', '    ').replaceAll(' ', NBSP));
    })
    .join('\n');
}

const NBSP = ' ';
const FENCE = /^ {0,3}(`{3,}|~{3,})/;
// Four columns or more before some text: an indented code block, or a continuation line stripped of its indent.
const CODE_INDENT = /^(?: {4}| {0,3}\t)[ \t]*(?=\S)/;

function closesFence(marker: string, fence: string): boolean {
  return marker[0] === fence[0] && marker.length >= fence.length;
}
