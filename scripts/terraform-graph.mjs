import assert from 'node:assert/strict';
export function inspectGraph(dot) {
  const edges = [...dot.matchAll(/"([^"]+)"\s*->\s*"([^"]+)"/g)].map((m) => [
    m[1],
    m[2],
  ]);
  assert(edges.length, 'Empty Terraform dependency graph');
  const adjacency = new Map();
  for (const [a, b] of edges)
    adjacency.set(a, [...(adjacency.get(a) ?? []), b]);
  const visited = new Set(),
    active = new Set();
  function walk(node) {
    assert(!active.has(node), 'Terraform dependency cycle: ' + node);
    if (visited.has(node)) return;
    active.add(node);
    for (const next of adjacency.get(node) ?? []) walk(next);
    active.delete(node);
    visited.add(node);
  }
  for (const node of adjacency.keys()) walk(node);
  return {
    acyclic: true,
    nodes: visited.size,
    edges: edges.length,
    dependencies: Object.fromEntries(adjacency),
  };
}
