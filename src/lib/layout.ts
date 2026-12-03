/**
 * Side-by-side layout for overlapping blocks in a day column (like any calendar app).
 * Blocks that overlap transitively form a cluster; each block gets the first free lane in its
 * cluster and all blocks in the cluster share the lane count.
 */

export interface Interval {
  id: string;
  start: number;
  end: number;
}

export interface Placement {
  lane: number;
  lanes: number;
  /** How many lanes the block can stretch over to the right without hitting another block. */
  span: number;
}

export function layoutIntervals(items: Interval[]): Map<string, Placement> {
  const sorted = [...items].sort((a, b) => a.start - b.start || b.end - a.end);
  const result = new Map<string, Placement>();
  let cluster: { item: Interval; lane: number }[] = [];
  let laneEnds: number[] = [];
  let clusterEnd = -Infinity;

  const flush = () => {
    const lanes = laneEnds.length;
    for (const { item, lane } of cluster) {
      let span = 1;
      while (
        lane + span < lanes &&
        !cluster.some(
          (o) => o.lane === lane + span && o.item.start < item.end && item.start < o.item.end,
        )
      )
        span++;
      result.set(item.id, { lane, lanes, span });
    }
    cluster = [];
    laneEnds = [];
  };

  for (const item of sorted) {
    if (item.start >= clusterEnd) flush();
    let lane = laneEnds.findIndex((end) => end <= item.start);
    if (lane === -1) lane = laneEnds.push(item.end) - 1;
    else laneEnds[lane] = item.end;
    cluster.push({ item, lane });
    clusterEnd = Math.max(clusterEnd, item.end);
  }
  flush();
  return result;
}

/** Where a block goes in its day column, as fractions of the column's width. */
export interface Box {
  left: number;
  width: number;
}

/**
 * Side by side, by group: blocks of different groups (entries, notes, calendar meetings) that overlap
 * in time never cover each other — each group gets its own share of the column for as long as they
 * overlap, in the order given (entries left, meetings right). Within a group, blocks are laid out as
 * in `layoutIntervals`. A block with nothing from another group around it keeps the whole width.
 * Ids must be unique across groups.
 */
export function layoutGroups(groups: Interval[][]): Map<string, Box> {
  const all = groups
    .flatMap((items, g) => items.map((item) => ({ item, g })))
    .sort((a, b) => a.item.start - b.item.start || b.item.end - a.item.end);
  const result = new Map<string, Box>();
  let cluster: typeof all = [];
  let clusterEnd = -Infinity;

  const flush = () => {
    if (cluster.length === 0) return;
    const layouts = groups.map((_, g) =>
      layoutIntervals(cluster.filter((c) => c.g === g).map((c) => c.item)),
    );
    // Each group's share is its lane count; a group absent from this stretch takes none.
    const lanes = layouts.map((l) => Math.max(0, ...[...l.values()].map((p) => p.lanes)));
    const total = lanes.reduce((a, b) => a + b, 0);
    let offset = 0;
    layouts.forEach((layout, g) => {
      for (const [id, p] of layout) {
        const unit = lanes[g] / p.lanes; // lanes of this group per lane of the block's own cluster
        result.set(id, {
          left: (offset + p.lane * unit) / total,
          width: (p.span * unit) / total,
        });
      }
      offset += lanes[g];
    });
    cluster = [];
  };

  for (const entry of all) {
    if (entry.item.start >= clusterEnd) {
      flush();
      clusterEnd = -Infinity;
    }
    cluster.push(entry);
    clusterEnd = Math.max(clusterEnd, entry.item.end);
  }
  flush();
  return result;
}
