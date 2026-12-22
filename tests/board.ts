import { Design } from '../src/model/design.ts';

/** Daily users whose average traffic is this many requests a second. */
export const usersSending = (requests: number) => (requests * 86_400) / 50;

/** A small board for tests: components by name, cables as "from>to". */
export function board(
  nodes: Record<string, string>,
  cables: string[],
  requestsPerSecond = 10,
): { design: Design; id: (name: string) => string } {
  const design = new Design();
  const ids = new Map<string, string>();
  Object.entries(nodes).forEach(([name, kind], i) => {
    const node = design.addNode(kind, { x: i * 300, y: 0 });
    if (kind === 'client') node.users = usersSending(requestsPerSecond);
    ids.set(name, node.id);
  });
  const id = (name: string) => ids.get(name)!;
  for (const cable of cables) {
    const [from, to] = cable.split('>');
    design.connect(
      { nodeId: id(from), side: 'right' },
      { nodeId: id(to), side: 'left' },
    );
  }
  return { design, id };
}
