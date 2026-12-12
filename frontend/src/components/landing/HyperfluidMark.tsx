import React from "react";
import "./liquid.css";

/**
 * The Hyperfluid mark, "Flow H": a yellow tile whose H has a wave for a crossbar, running between two pillars,
 * the sender and the recipient. Geometry from the brand SVG (public/brand/mark.svg).
 */
export function HyperfluidMark({
  className = "",
  size = 44,
  animated = false,
}: {
  className?: string;
  size?: number;
  /** The crossbar ripples, as if the stream were flowing across. */
  animated?: boolean;
}) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 96 96"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={`hf-flow-mark${animated ? " hf-flow-mark--animated" : ""} ${className}`}
      aria-hidden="true"
    >
      <rect x="6" y="6" width="84" height="84" rx="24" fill="#FBE74E" stroke="#0F0F0F" strokeWidth="5" />
      <rect x="22" y="22" width="14" height="52" rx="7" fill="#0F0F0F" />
      <rect x="60" y="22" width="14" height="52" rx="7" fill="#0F0F0F" />
      <path
        className="hf-flow-mark__wave"
        d="M30 50 C 40 38, 52 62, 66 46"
        stroke="#2A5CD3"
        strokeWidth="10"
        strokeLinecap="round"
      />
    </svg>
  );
}

export function ThreeCirclesBadge() {
  return (
    <svg
      width="48"
      height="25"
      viewBox="0 0 56 29"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      aria-hidden="true"
    >
      <circle
        cx="14.472"
        cy="14.473"
        r="13.472"
        fill="#FBE74E"
        stroke="#001405"
        strokeWidth="2"
      />
      <circle
        cx="27.472"
        cy="14.473"
        r="13.472"
        fill="#FFCADC"
        stroke="#001405"
        strokeWidth="2"
      />
      <circle
        cx="41.472"
        cy="14.473"
        r="13.472"
        fill="#9DC4F5"
        stroke="#001405"
        strokeWidth="2"
      />
    </svg>
  );
}
