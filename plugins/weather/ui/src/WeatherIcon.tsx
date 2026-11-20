// Weather icons by WMO code, drawn in SVG (ported from the prototype dashboard).
import type { ReactNode } from "react";

type Kind = "clear" | "partly" | "cloudy" | "fog" | "drizzle" | "rain" | "snow" | "storm";

export function kindOf(code: number): Kind {
  if (code === 0 || code === 1) return "clear";
  if (code === 2) return "partly";
  if (code === 3) return "cloudy";
  if (code === 45 || code === 48) return "fog";
  if (code >= 51 && code <= 57) return "drizzle";
  if ((code >= 61 && code <= 67) || (code >= 80 && code <= 82)) return "rain";
  if ((code >= 71 && code <= 77) || code === 85 || code === 86) return "snow";
  if (code >= 95) return "storm";
  return "cloudy";
}

const CLOUD = "M20 46h26a10 10 0 0 0 0-20a14 14 0 0 0-27-3A11 11 0 0 0 20 46z";

function Sun({ cx, cy, r }: { cx: number; cy: number; r: number }) {
  const rays = Array.from({ length: 8 }, (_, i) => {
    const a = (i * Math.PI) / 4;
    return (
      <line
        key={i}
        x1={cx + r * 1.45 * Math.cos(a)}
        y1={cy + r * 1.45 * Math.sin(a)}
        x2={cx + r * 1.9 * Math.cos(a)}
        y2={cy + r * 1.9 * Math.sin(a)}
        stroke="#ffc94d"
        strokeWidth={r / 4}
        strokeLinecap="round"
      />
    );
  });
  return (
    <g>
      <circle cx={cx} cy={cy} r={r} fill="#ffc94d" />
      {rays}
    </g>
  );
}

function Moon({ cx, cy, r }: { cx: number; cy: number; r: number }) {
  const d =
    `M${cx + r * 0.3} ${cy - r}A${r} ${r} 0 1 0 ${cx + r} ${cy + r * 0.35}` +
    `A${r * 0.8} ${r * 0.8} 0 0 1 ${cx + r * 0.3} ${cy - r}z`;
  return <path fill="#e6e3f4" d={d} />;
}

const Cloud = ({ dy, fill = "#dce3ee" }: { dy: number; fill?: string }) => (
  <path transform={`translate(0 ${dy})`} fill={fill} d={CLOUD} />
);

const Drops = ({ color, n }: { color: string; n: 2 | 3 }) => (
  <g stroke={color} strokeWidth={3} strokeLinecap="round">
    {(n === 2 ? [26, 38] : [22, 32, 42]).map((x) => (
      <line key={x} x1={x} y1={46} x2={x - 3} y2={56} />
    ))}
  </g>
);

export function WeatherIcon({ code, day = true, className }: { code: number; day?: boolean; className?: string }) {
  const orb = day ? <Sun cx={22} cy={22} r={9} /> : <Moon cx={22} cy={22} r={10} />;
  let body: ReactNode;
  switch (kindOf(code)) {
    case "clear":
      body = day ? <Sun cx={32} cy={32} r={11} /> : <Moon cx={32} cy={32} r={14} />;
      break;
    case "partly":
      body = (
        <>
          {orb}
          <Cloud dy={2} />
        </>
      );
      break;
    case "cloudy":
      body = (
        <>
          <Cloud dy={-6} fill="#8d97ab" />
          <g transform="translate(6 6)">
            <Cloud dy={0} />
          </g>
        </>
      );
      break;
    case "fog":
      body = (
        <>
          <Cloud dy={-8} />
          <g stroke="#aab3c4" strokeWidth={3} strokeLinecap="round">
            <line x1={14} y1={48} x2={50} y2={48} />
            <line x1={18} y1={55} x2={46} y2={55} />
          </g>
        </>
      );
      break;
    case "drizzle":
      body = (
        <>
          <Cloud dy={-6} />
          <Drops color="#7fb8ff" n={2} />
        </>
      );
      break;
    case "rain":
      body = (
        <>
          <Cloud dy={-6} fill="#b9c3d3" />
          <Drops color="#5aa6ff" n={3} />
        </>
      );
      break;
    case "snow":
      body = (
        <>
          <Cloud dy={-6} />
          {[
            [22, 50],
            [32, 55],
            [42, 50],
          ].map(([x, y]) => (
            <circle key={x} cx={x} cy={y} r={2.6} fill="#ffffff" />
          ))}
        </>
      );
      break;
    case "storm":
      body = (
        <>
          <Cloud dy={-6} fill="#8d97ab" />
          <path fill="#ffc94d" d="M34 38l-8 12h6l-3 10 10-14h-6l4-8z" />
        </>
      );
      break;
  }
  return (
    <svg viewBox="0 0 64 64" aria-hidden="true" className={className}>
      {body}
    </svg>
  );
}
