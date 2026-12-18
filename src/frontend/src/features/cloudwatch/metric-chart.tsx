import { useState } from "react"

import type { Datapoint } from "@/api/cloudwatch/client"

// The chart's drawing area, in SVG units; the SVG scales to its container's width.
const width = 640
const height = 200
const left = 52
const right = 12
const top = 12
const bottom = 24
const plotWidth = width - left - right
const plotHeight = height - top - bottom

const shortTime = new Intl.DateTimeFormat(undefined, { hour: "2-digit", minute: "2-digit" })
const fullTime = new Intl.DateTimeFormat(undefined, { dateStyle: "short", timeStyle: "medium" })
const number = new Intl.NumberFormat(undefined, { maximumFractionDigits: 2 })

/** Evenly spaced values from low to high, count of them, ends included. */
function ticks(low: number, high: number, count: number): number[] {
  const step = (high - low) / (count - 1)
  return Array.from({ length: count }, (_, i) => low + i * step)
}

/** The value range the y axis shows: every point and the threshold, from 0 when all are positive. */
function valueRange(points: Datapoint[], threshold?: number): [number, number] {
  const values = points.map((p) => p.value)
  if (threshold !== undefined) values.push(threshold)
  const low = Math.min(0, ...values)
  const high = Math.max(...values)
  if (high === low) return [low, low + 1]
  // Headroom above the highest value, so the line doesn't touch the top.
  return [low, high + (high - low) * 0.1]
}

/**
 * A line chart of one metric's datapoints over [start, end] (milliseconds),
 * with a dashed threshold line when one is given. Hovering shows the nearest
 * datapoint; the table under it lists them all.
 */
export function MetricChart({
  label,
  points,
  start,
  end,
  threshold,
}: {
  label: string
  points: Datapoint[]
  start: number
  end: number
  threshold?: number
}) {
  const [hovered, setHovered] = useState<Datapoint | undefined>(undefined)
  const [low, high] = valueRange(points, threshold)

  const x = (time: number) => left + ((time - start) / (end - start)) * plotWidth
  const y = (value: number) => top + plotHeight - ((value - low) / (high - low)) * plotHeight

  const line = points.map((p, i) => `${i === 0 ? "M" : "L"}${x(p.timestamp)},${y(p.value)}`)

  /** Picks the datapoint nearest the pointer, by time. */
  function onPointerMove(e: React.PointerEvent<SVGRectElement>) {
    if (points.length === 0) return
    const box = e.currentTarget.ownerSVGElement?.getBoundingClientRect()
    if (!box) return
    const svgX = ((e.clientX - box.left) / box.width) * width
    const time = start + ((svgX - left) / plotWidth) * (end - start)
    let nearest = points[0]
    for (const p of points) {
      if (Math.abs(p.timestamp - time) < Math.abs(nearest.timestamp - time)) nearest = p
    }
    setHovered(nearest)
  }

  return (
    <figure className="flex flex-col gap-2">
      <figcaption className="flex flex-wrap justify-between gap-2 text-xs text-muted-foreground">
        <span>{label}</span>
        <span className="tabular-nums">
          {hovered
            ? `${fullTime.format(hovered.timestamp)}: ${number.format(hovered.value)}`
            : `${points.length} datapoints`}
        </span>
      </figcaption>
      <svg
        viewBox={`0 0 ${width} ${height}`}
        className="w-full rounded-lg border text-foreground"
        role="img"
        aria-label={`${label}: ${points.length} datapoints`}
      >
        {ticks(low, high, 4).map((value) => (
          <g key={value}>
            <line
              x1={left}
              x2={width - right}
              y1={y(value)}
              y2={y(value)}
              className="stroke-border"
              strokeWidth={1}
            />
            <text
              x={left - 6}
              y={y(value)}
              textAnchor="end"
              dominantBaseline="middle"
              className="fill-muted-foreground text-[10px] tabular-nums"
            >
              {number.format(value)}
            </text>
          </g>
        ))}
        {ticks(start, end, 4).map((time) => (
          <text
            key={time}
            x={x(time)}
            y={height - 6}
            textAnchor="middle"
            className="fill-muted-foreground text-[10px] tabular-nums"
          >
            {shortTime.format(time)}
          </text>
        ))}
        {threshold !== undefined && (
          <g>
            <line
              x1={left}
              x2={width - right}
              y1={y(threshold)}
              y2={y(threshold)}
              className="stroke-destructive"
              strokeWidth={1.5}
              strokeDasharray="6 4"
            />
            <text
              x={width - right - 4}
              y={y(threshold) - 4}
              textAnchor="end"
              className="fill-muted-foreground text-[10px]"
            >
              Threshold {number.format(threshold)}
            </text>
          </g>
        )}
        {points.length > 1 && (
          <path
            d={line.join(" ")}
            fill="none"
            stroke="currentColor"
            strokeWidth={2}
            strokeLinejoin="round"
          />
        )}
        {points.map((p) => (
          <circle
            key={p.timestamp}
            cx={x(p.timestamp)}
            cy={y(p.value)}
            r={hovered?.timestamp === p.timestamp ? 5 : 3}
            fill="currentColor"
            className="stroke-background"
            strokeWidth={2}
          />
        ))}
        {hovered && (
          <line
            x1={x(hovered.timestamp)}
            x2={x(hovered.timestamp)}
            y1={top}
            y2={top + plotHeight}
            className="stroke-muted-foreground"
            strokeWidth={1}
          />
        )}
        <rect
          x={left}
          y={top}
          width={plotWidth}
          height={plotHeight}
          fill="transparent"
          onPointerMove={onPointerMove}
          onPointerLeave={() => setHovered(undefined)}
        />
      </svg>
      {points.length === 0 && (
        <p className="text-xs text-muted-foreground">No datapoints in this range.</p>
      )}
      {points.length > 0 && (
        <details className="text-xs">
          <summary className="cursor-pointer text-muted-foreground">Datapoints as a table</summary>
          <table className="mt-2">
            <thead>
              <tr className="text-left text-muted-foreground">
                <th className="pr-6 font-normal">Time</th>
                <th className="font-normal">Value</th>
              </tr>
            </thead>
            <tbody className="tabular-nums">
              {points.map((p) => (
                <tr key={p.timestamp}>
                  <td className="pr-6">{fullTime.format(p.timestamp)}</td>
                  <td>{number.format(p.value)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </details>
      )}
    </figure>
  )
}
