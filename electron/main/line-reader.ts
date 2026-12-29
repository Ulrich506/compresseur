import type { Readable } from 'node:stream';

/** Découpe un flux JSONL en lignes, en bornant la mémoire retenue. */
export function readLines(
  stream: Readable,
  maxBytes: number,
  onLine: (line: string) => void,
  onOverflow: () => void
): void {
  let chunks: Buffer[] = [];
  let size = 0;
  let overflowed = false;
  stream.on('data', (chunk: Buffer) => {
    if (overflowed) return;
    let start = 0;
    for (let end = chunk.indexOf(10); end !== -1; end = chunk.indexOf(10, start)) {
      chunks.push(chunk.subarray(start, end));
      const line = Buffer.concat(chunks).toString('utf8');
      chunks = [];
      size = 0;
      start = end + 1;
      if (line.trim()) onLine(line);
    }
    const rest = chunk.subarray(start);
    size += rest.length;
    if (size > maxBytes) {
      overflowed = true;
      chunks = [];
      onOverflow();
    } else if (rest.length > 0) {
      chunks.push(rest);
    }
  });
}
