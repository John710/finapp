/** Shape-preserving cubic interpolation: smooth measured points without inventing peaks. */
export function smoothChartPath(points: Array<{ x: number; y: number }>): string {
  if (!points.length) return "";
  if (
    points.some(
      (point, index) =>
        !Number.isFinite(point.x) ||
        !Number.isFinite(point.y) ||
        (index > 0 && point.x <= points[index - 1].x),
    )
  )
    return "";
  const command = (point: { x: number; y: number }) =>
    `${point.x.toFixed(3)},${point.y.toFixed(3)}`;
  let path = `M${command(points[0])}`;
  if (points.length < 3)
    return (
      path +
      points
        .slice(1)
        .map((point) => ` L${command(point)}`)
        .join("")
    );
  const gaps = points.slice(1).map((point, index) => point.x - points[index].x);
  const slopes = points.slice(1).map((point, index) => (point.y - points[index].y) / gaps[index]);
  const tangents = points.map((_, index) => {
    if (index === 0) return slopes[0];
    if (index === points.length - 1) return slopes.at(-1) ?? 0;
    const left = slopes[index - 1];
    const right = slopes[index];
    if (left * right <= 0) return 0;
    const a = 2 * gaps[index] + gaps[index - 1];
    const b = gaps[index] + 2 * gaps[index - 1];
    return (a + b) / (a / left + b / right);
  });
  for (let index = 1; index < points.length; index++) {
    const left = points[index - 1];
    const right = points[index];
    const third = gaps[index - 1] / 3;
    path += ` C${command({ x: left.x + third, y: left.y + tangents[index - 1] * third })} ${command({ x: right.x - third, y: right.y - tangents[index] * third })} ${command(right)}`;
  }
  return path;
}

/** Keeps the horizontal slots for missing samples without drawing a line across them. */
export function projectChartSeries(values: Array<number | null>, width: number, height: number) {
  const present = values.filter(
    (value): value is number => value !== null && Number.isFinite(value),
  );
  if (present.length === 0) return { points: [], segments: [] };
  const min = Math.min(...present);
  const max = Math.max(...present);
  const lo = max === min ? min - (Math.abs(min) || 1) : min;
  const hi = max === min ? max + (Math.abs(max) || 1) : max;
  const points = values.map((value, index) =>
    value === null || !Number.isFinite(value)
      ? null
      : {
          x: values.length === 1 ? width / 2 : (index / (values.length - 1)) * width,
          y: height - ((value - lo) / (hi - lo)) * height,
        },
  );
  const segments: Array<Array<{ x: number; y: number }>> = [];
  let active: (typeof segments)[number] | undefined;
  for (const point of points) {
    if (!point) {
      active = undefined;
    } else {
      if (!active) {
        active = [];
        segments.push(active);
      }
      active.push(point);
    }
  }
  return { points, segments };
}

export function chartArea(path: string, segment: Array<{ x: number; y: number }>, height: number) {
  return segment.length > 1
    ? `${path} L${segment.at(-1)?.x},${height} L${segment[0].x},${height} Z`
    : "";
}
