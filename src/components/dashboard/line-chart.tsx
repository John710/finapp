"use client";

import { chartArea, smoothChartPath } from "@/lib/chart-path";
import { cn } from "@/lib/utils";

export const plotWidth = 600;
export const plotHeight = 120;

type Point = { x: number; y: number };

interface Series {
  key: string;
  points: Point[];
  stroke: string;
  fill: string;
  dot: string;
}

export function DashboardLineChart({
  series,
  labels,
  activeIndex,
  onSelect,
  className,
  areaBaseline = plotHeight,
}: {
  series: Series[];
  labels: string[];
  activeIndex: number;
  onSelect: (index: number) => void;
  className?: string;
  areaBaseline?: number;
}) {
  const active = series[0]?.points[activeIndex];
  const lines = series.map((line) => ({ ...line, path: smoothChartPath(line.points) }));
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
        {lines.map((line) => (
          <path
            key={line.key}
            d={chartArea(line.path, line.points, areaBaseline)}
            className={line.fill}
          />
        ))}
        {active && (
          <line
            x1={active.x}
            x2={active.x}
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
            onFocus={() => onSelect(index)}
            onPointerEnter={() => onSelect(index)}
            onClick={() => onSelect(index)}
          />
        ))}
      </div>
    </div>
  );
}
