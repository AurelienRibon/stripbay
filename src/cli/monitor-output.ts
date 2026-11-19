// What a claim prints reaches its agent through a monitor of Claude Code, which cuts a line after 500 characters
// and a notification after 3000, and makes one notification of the lines printed within 200 ms. So a long line is
// folded, and a long text printed in parts a moment apart: all of it arrives.

const LINE_MAX = 480;
const PART_MAX = 2800;
const PART_GAP_MS = 400;

// Prints the text for a monitor to deliver whole, in as many notifications as it takes.
export async function tellMonitor(text: string): Promise<void> {
  for (const [index, part] of monitorParts(text).entries()) {
    if (index) await Bun.sleep(PART_GAP_MS);
    process.stdout.write(`${part}\n`);
  }
}

// The text as the notifications a monitor delivers whole. All but the last say that another follows.
export function monitorParts(text: string, lineMax = LINE_MAX, partMax = PART_MAX): string[] {
  const parts = groupLines(
    text.split('\n').flatMap((line) => foldLine(line, lineMax)),
    partMax - FOLLOWS_ROOM,
  );
  return parts.map((part, index) => (index < parts.length - 1 ? `${part}\n${follows(index + 1, parts.length)}` : part));
}

const FOLLOWS_ROOM = 100; // for the line that says so

function follows(part: number, parts: number): string {
  return `(part ${part} of ${parts}: the rest follows in the next notification, read it all before you act)`;
}

function groupLines(lines: string[], partMax: number): string[] {
  const parts: string[][] = [[]];
  let size = 0;
  for (const line of lines) {
    if (size > 0 && size + line.length + 1 > partMax) {
      parts.push([]);
      size = 0;
    }
    parts.at(-1)?.push(line);
    size += line.length + 1;
  }
  return parts.map((part) => part.join('\n'));
}

// A long line as several, cut at a space when it has one, each indented as the first.
function foldLine(line: string, lineMax: number): string[] {
  if (line.length <= lineMax) return [line];
  const indent = /^\s*/.exec(line)?.[0] ?? '';
  const folded: string[] = [];
  let rest = line;
  while (rest.length > lineMax) {
    const space = rest.lastIndexOf(' ', lineMax);
    const cut = space > indent.length ? space : lineMax;
    folded.push(rest.slice(0, cut));
    rest = indent + rest.slice(cut).trimStart();
  }
  return [...folded, rest];
}
