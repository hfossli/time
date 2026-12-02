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
