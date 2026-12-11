import React, { useId } from "react";
import "./liquid.css";

/** One wave period is 36 units; the strip is long enough to slide one period and loop seamlessly. */
const WAVE =
  "M-36 0 q9 -4 18 0 t18 0 t18 0 t18 0 t18 0 t18 0 t18 0 t18 0 t18 0 t18 0 V40 H-36 Z";

export function HyperfluidMark({
  className = "",
  size = 44,
  animated = false,
}: {
  className?: string;
  size?: number;
  /** Liquid version: the level sloshes, two waves flow and the drop falls in and ripples. */
  animated?: boolean;
}) {
  const clip = useId().replace(/:/g, "");
  if (animated) {
    return (
      <svg
        width={size}
        height={size}
        viewBox="0 0 110 110"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        className={`hf-liquid-mark ${className}`}
        aria-hidden="true"
      >
        <defs>
          <clipPath id={`hf-tank-${clip}`}>
            <rect x="25" y="33" width="60" height="52" rx="8" />
          </clipPath>
        </defs>
        <path
          d="M107.877 93.0896C107.028 100.259 100.246 107.024 93.0896 107.877C67.6993 110.709 42.3048 110.709 16.9104 107.877C9.74553 107.028 2.98467 100.254 2.1272 93.0896C-0.709066 67.6993 -0.709066 42.3048 2.1272 16.9104C2.9723 9.74965 9.74553 2.97643 16.9104 2.1272C42.3048 -0.709066 67.6993 -0.709066 93.0896 2.1272C100.25 2.97643 107.024 9.74965 107.877 16.9104C110.709 42.3048 110.709 67.6993 107.877 93.0896Z"
          fill="#001405"
        />
        <g clipPath={`url(#hf-tank-${clip})`}>
          <g className="hf-liquid-mark__level">
            <g transform="translate(0 59)">
              <path className="hf-liquid-mark__wave hf-liquid-mark__wave--back" d={WAVE} fill="#03991f" />
            </g>
            <g transform="translate(0 62)">
              <path className="hf-liquid-mark__wave" d={WAVE} fill="#05C92F" />
            </g>
          </g>
          <circle className="hf-liquid-mark__bubble" cx="44" cy="82" r="2.2" fill="#B8F5C4" />
          <circle className="hf-liquid-mark__bubble hf-liquid-mark__bubble--2" cx="68" cy="82" r="1.6" fill="#B8F5C4" />
        </g>
        <rect x="22" y="30" width="66" height="58" rx="11" stroke="#FFFFFF" strokeWidth="6" />
        <ellipse className="hf-liquid-mark__ripple" cx="55" cy="61" rx="9" ry="2.4" stroke="#FBE74E" strokeWidth="2" />
        <path
          className="hf-liquid-mark__drop"
          d="M55 14C55 14 47 23.5 47 28.5C47 32.9 50.6 36.5 55 36.5C59.4 36.5 63 32.9 63 28.5C63 23.5 55 14 55 14Z"
          fill="#FBE74E"
        />
        <rect x="31" y="40" width="9" height="14" rx="4.5" fill="#9DC4F5" />
      </svg>
    );
  }
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 110 110"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={className}
      aria-hidden="true"
    >
      {/* Rounded squircle container, from Accord (MIT). */}
      <path
        d="M107.877 93.0896C107.028 100.259 100.246 107.024 93.0896 107.877C67.6993 110.709 42.3048 110.709 16.9104 107.877C9.74553 107.028 2.98467 100.254 2.1272 93.0896C-0.709066 67.6993 -0.709066 42.3048 2.1272 16.9104C2.9723 9.74965 9.74553 2.97643 16.9104 2.1272C42.3048 -0.709066 67.6993 -0.709066 93.0896 2.1272C100.25 2.97643 107.024 9.74965 107.877 16.9104C110.709 42.3048 110.709 67.6993 107.877 93.0896Z"
        fill="#001405"
      />
      {/* A tank filling with a stream: the frame, the green level, the wave on top and a drop falling in. */}
      <rect x="22" y="30" width="66" height="58" rx="11" stroke="#FFFFFF" strokeWidth="6" />
      <path d="M28 62C34 58 40 58 46 62C52 66 58 66 64 62C70 58 76 58 82 62V76C82 79.3 79.3 82 76 82H34C30.7 82 28 79.3 28 76V62Z" fill="#05C92F" />
      <path d="M55 14C55 14 47 23.5 47 28.5C47 32.9 50.6 36.5 55 36.5C59.4 36.5 63 32.9 63 28.5C63 23.5 55 14 55 14Z" fill="#FBE74E" />
      <rect x="31" y="40" width="9" height="14" rx="4.5" fill="#9DC4F5" />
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
