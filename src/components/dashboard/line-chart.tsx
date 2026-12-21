"use client";

import { chartArea, smoothChartPath } from "@/lib/chart-path";
import { cn } from "@/lib/utils";

export const plotWidth = 600;
export const plotHeight = 120;

type Point = { x: number; y: number };

interface Series {
  key: string;
  points: Array<Point | null>;
  stroke: string;
  fill?: string;
  dot: string;
}

function segmentsFor(points: Series["points"]) {
  const segments: Point[][] = [];
  let active: Point[] | undefined;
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
  return segments;
}

export function DashboardLineChart({
  series,
  labels,
  activeIndex,
  onSelect,
  className,
  areaBaseline = plotHeight,
  bands = [],
  keyboardNavigation = false,
  showBaseline = false,
}: {
  series: Series[];
  labels: string[];
  activeIndex: number;
  onSelect: (index: number) => void;
  className?: string;
  areaBaseline?: number;
  bands?: string[];
  keyboardNavigation?: boolean;
  showBaseline?: boolean;
}) {
  const activeX =
    activeIndex >= 0 ? (activeIndex / Math.max(1, labels.length - 1)) * plotWidth : null;
  const lines = series.map((line) => {
    const segments = segmentsFor(line.points);
    const paths = segments.map(smoothChartPath);
    return {
      ...line,
      path: paths.join(" "),
      area: segments
        .map((segment, index) => chartArea(paths[index], segment, areaBaseline))
        .join(" "),
    };
  });
  return (
    <div className={cn("relative", className)}>
      <svg
        viewBox={`0 0 ${plotWidth} ${plotHeight}`}
        preserveAspectRatio="none"
        className="block h-full w-full"
        aria-hidden
      >
        <path
          className="stroke-base-content/15"
          d="M0,30 H600 M0,60 H600 M0,90 H600 M0,120 H600"
          strokeDasharray="3 5"
          vectorEffect="non-scaling-stroke"
        />
        {showBaseline && (
          <line
            x1={0}
            x2={plotWidth}
            y1={areaBaseline}
            y2={areaBaseline}
            className="stroke-base-content/25"
            vectorEffect="non-scaling-stroke"
          />
        )}
        {bands.map((band) => (
          <polygon key={band} points={band} className="fill-info/14" />
        ))}
        {lines.map(
          (line) => line.fill && <path key={line.key} d={line.area} className={line.fill} />,
        )}
        {activeX !== null && (
          <line
            x1={activeX}
            x2={activeX}
            y1={0}
            y2={plotHeight}
            className="stroke-base-content/35"
            strokeDasharray="3 3"
            vectorEffect="non-scaling-stroke"
          />
        )}
        {lines.map((line) => (
          <path
            key={line.key}
            d={line.path}
            className={line.stroke}
            fill="none"
            strokeWidth="2"
            strokeLinecap="round"
            vectorEffect="non-scaling-stroke"
          />
        ))}
      </svg>
      {series.map((line) => {
        const point = line.points[activeIndex];
        return (
          point && (
            <span
              key={line.key}
              aria-hidden
              className={cn(
                "pointer-events-none absolute size-2.5 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-base-100",
                line.dot,
              )}
              style={{
                left: `${(point.x / plotWidth) * 100}%`,
                top: `${(point.y / plotHeight) * 100}%`,
              }}
            />
          )
        );
      })}
      <div className="absolute inset-0 flex">
        {labels.map((label, index) => (
          <button
            key={label}
            type="button"
            aria-label={label}
            aria-pressed={index === activeIndex}
            className={cn(
              "min-w-0 grow basis-0 outline-offset-2 focus-visible:outline focus-visible:outline-primary",
              // Half-width end targets align the hit zones with the plotted months.
              labels.length > 1 && index > 0 && index < labels.length - 1 && "grow-2",
            )}
            tabIndex={keyboardNavigation && index !== activeIndex ? -1 : undefined}
            onKeyDown={(event) => {
              if (!keyboardNavigation) return;
              const offset = {
                ArrowLeft: -1,
                ArrowRight: 1,
                Home: -index,
                End: labels.length - index - 1,
              };
              const step = offset[event.key as keyof typeof offset];
              if (step === undefined) return;
              event.preventDefault();
              const next = Math.max(0, Math.min(labels.length - 1, index + step));
              const button = event.currentTarget.parentElement?.children[next];
              if (button instanceof HTMLButtonElement) button.focus();
            }}
            onFocus={() => onSelect(index)}
            onPointerEnter={() => onSelect(index)}
            onClick={() => onSelect(index)}
          />
        ))}
      </div>
    </div>
  );
}
