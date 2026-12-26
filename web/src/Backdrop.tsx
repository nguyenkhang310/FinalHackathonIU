import { memo } from "react";

const round = (n: number) => Math.round(n * 10) / 10;
/** A point on a circle, 0° at the top. */
const at = (r: number, deg: number) => {
  const a = (deg * Math.PI) / 180;
  return [round(r * Math.sin(a)), round(-r * Math.cos(a))];
};
/** Marks around a circle, like the scale of a tape measure. */
const ticks = (r: number, every: number, long: (i: number) => number) =>
  Array.from({ length: 360 / every }, (_, i) => {
    const [x, y] = at(r, i * every),
      [u, v] = at(r - long(i), i * every);
    return `M${x} ${y}L${u} ${v}`;
  }).join("");
/** One thread across the window. */
const thread = (i: number) => {
  const y = 560 + i * 5,
    lift = 46 - i * 5;
  return `M-20 ${y}C260 ${y - lift * 2} 420 ${y + lift} 700 ${y - lift / 2}S1180 ${y + lift * 1.6} 1460 ${y - lift}`;
};

const button = (
  <>
    <circle r="17" />
    <circle r="11.5" />
    {[45, 135, 225, 315].map((a) => {
      const [x, y] = at(5, a);
      return <circle key={a} cx={x} cy={y} r="1.6" />;
    })}
  </>
);
const needle = (
  <>
    <path d="M0 0L52-15" strokeWidth="2.4" />
    <path d="M50-14.500q12-14 24-4t26-7" />
  </>
);

/** Line drawings of the cutting room behind the page: tape, buttons, patterns, a form. */
export const Backdrop = memo(function Backdrop() {
  return (
    <svg
      className="motif"
      viewBox="0 0 1440 900"
      preserveAspectRatio="xMidYMin slice"
      aria-hidden="true"
    >
      <defs>
        <pattern
          id="scales"
          width="36"
          height="18"
          patternUnits="userSpaceOnUse"
        >
          {[
            [18, 18],
            [0, 9],
            [36, 9],
            [0, 27],
            [36, 27],
          ].map(([x, y]) =>
            [17, 11.5, 6].map((r) => (
              <circle key={`${x} ${y} ${r}`} cx={x} cy={y} r={r} />
            )),
          )}
        </pattern>
      </defs>
      <g className="threads">
        {Array.from({ length: 16 }, (_, i) => (
          <path key={i} d={thread(i)} />
        ))}
      </g>
      <g className="wheel" transform="translate(1235 95)">
        <circle r="318" strokeWidth="2.4" />
        <path d={ticks(318, 2, (i) => (i % 10 ? (i % 5 ? 9 : 15) : 24))} />
        <circle r="282" />
        <circle r="236" strokeDasharray="13 8" strokeWidth="2.4" />
        <circle r="228" strokeDasharray="13 8" />
        {Array.from({ length: 16 }, (_, i) => {
          const [x, y] = at(258, i * 22.5 + 8);
          return (
            <g key={i} transform={`translate(${x} ${y})`}>
              {button}
            </g>
          );
        })}
        <circle r="196" strokeWidth="2.4" />
        <circle r="150" />
        <path d={ticks(196, 6, () => 46)} />
        <circle r="120" strokeDasharray="9 7" strokeWidth="2" />
      </g>
      <g className="needle" transform="translate(846 84) rotate(-8) scale(.8)">
        {needle}
      </g>
      <g className="needle" transform="translate(826 30) rotate(12) scale(.65)">
        {needle}
      </g>
      {/* Front and sleeve of a shirt with seam line, grain line and notches. */}
      <g className="pattern" transform="translate(330 606) rotate(-7)">
        <path
          d="M0 0h62q6 44 52 50l52-24 12 56q-28 26-12 72v96H0z"
          strokeWidth="2.4"
        />
        <path
          d="M10 10h42q10 40 58 50l46-20 8 38q-28 28-12 76v86H10z"
          strokeDasharray="8 6"
        />
        <path d="M74 98v112m-6-12 6 12 6-12M68 110l6-12 6 12" />
        <path d="M0 122h10M0 178h10M166 166h-10" strokeWidth="2.4" />
      </g>
      <g className="pattern" transform="translate(600 640) rotate(9)">
        <path
          d="M0 74q50-8 78-52 26-34 52 0 28 44 78 52l-28 126H28z"
          strokeWidth="2.4"
        />
        <path
          d="M14 84q48-10 74-52 16-22 32 0 26 42 74 52l-24 106H38z"
          strokeDasharray="8 6"
        />
        <path d="M104 74v96m-6-12 6 12 6-12M98 86l6-12 6 12" />
      </g>
      {/* A dress form on its stand. */}
      <g className="form" transform="translate(1240 536)">
        <path d="M-9-34h18l3 26q34 6 46 26-12 30-10 58 2 26-14 52 18 34 22 78 0 14-6 22H-50q-6-8-6-22 4-44 22-78-16-26-14-52 2-28-10-58 12-20 46-26z" />
        <path d="M-5 228H5v72H-5zM-46 300h92v9h-92zM-62 309H62v9H-62z" />
        <circle cy="-42" r="8" />
      </g>
      <rect
        className="scales"
        y="846"
        width="1440"
        height="54"
        fill="url(#scales)"
      />
    </svg>
  );
});
