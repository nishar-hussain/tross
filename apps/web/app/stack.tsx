import { mark } from "./brand";

const shape =
  "M-190 -9 Q-207 0 -190 9 L-17 101 Q0 110 17 101 L190 9 Q207 0 190 -9 L17 -101 Q0 -110 -17 -101Z";
const side =
  "M-198.5 0 Q-198.5 4 -190 9 L-17 101 Q0 110 17 101 L190 9 Q198.5 4 198.5 0 V29 Q198.5 33 190 38 L17 130 Q0 139 -17 130 L-190 38 Q-198.5 33 -198.5 29Z";
const planes = ["metal", "ember", "carbon"];
function Plate({ index }: { index: number }) {
  const material = planes[index];
  return (
    <g transform={`translate(310 ${146 + index * 94})`}>
      <path
        d={shape}
        fill={index === 1 ? "#ff4d00" : "#26221e"}
        opacity={index === 1 ? ".52" : ".29"}
        transform="translate(0 61) scale(.93)"
        filter="url(#blur)"
      />
      <path d={side} fill={`url(#${material}Edge)`} />
      {index !== 1 && (
        <g
          stroke="#0f100f"
          opacity={index === 0 ? ".25" : ".9"}
          strokeWidth=".9"
        >
          {[23, 26].map((n) => (
            <path
              key={n}
              transform={`translate(0 ${n})`}
              fill="none"
              d="M-198.5 0 Q-198.5 4 -190 9 L-17 101 Q0 110 17 101 L190 9 Q198.5 4 198.5 0"
            />
          ))}
        </g>
      )}
      <g transform="matrix(1 .532 0 1 -182 18)">
        {Array.from({ length: index === 0 ? 16 : 53 }, (_, i) => (
          <rect
            key={i}
            x={i * 3}
            y="0"
            rx=".9"
            width="1.4"
            height={index === 1 ? 21 : 13}
            fill={["#6b6b68", "#fff9ba", "#080907"][index]}
            opacity={index === 1 ? 0.48 : 0.85}
          />
        ))}
        {index === 0 && (
          <text x="94" y="11" fontSize="9" letterSpacing="1.5" fill="#4c4b46">
            TROSS / 01
          </text>
        )}
      </g>
      <g transform="matrix(1 -.532 0 1 26 97)">
        {[0, 1, 2].map((n) => (
          <rect
            key={n}
            x={n * 9}
            y="4"
            width="5"
            height="5"
            rx="2.5"
            fill={index === 1 ? "#fffad4" : n === 0 ? "#ff5917" : "#777a79"}
          />
        ))}
        {Array.from({ length: 28 }, (_, i) => (
          <rect
            key={i}
            x={73 + i * 3}
            y="0"
            width="1.6"
            height="14"
            rx=".8"
            fill={index === 1 ? "#ffe681" : index === 0 ? "#aaa9a3" : "#070909"}
          />
        ))}
      </g>
      <path
        d={shape}
        fill={`url(#${material})`}
        stroke={["white", "#ffb649", "#545553"][index]}
        strokeWidth="1.2"
      />
      <path
        d={shape}
        transform="scale(.94)"
        stroke={["#d1d1ce", "#fff2c4", "#737371"][index]}
        strokeWidth=".8"
        fill="none"
      />
      {index === 0 ? (
        <g transform="matrix(1 .532 -1 .532 0 0)">
          {[-82, 82].map((x) =>
            [-82, 82].map((y) => (
              <g key={x + ":" + y} transform={`translate(${x},${y})`}>
                <circle r="3.6" fill="#b4b5b2" stroke="white" />
                <path d="M-1.8 0H1.8M0 -1.8V1.8" stroke="#525453" />
              </g>
            )),
          )}
          <path
            d={mark}
            transform="translate(-49 -48) scale(2.72)"
            fill="#161716"
            stroke="#999"
            strokeWidth=".32"
          />
          {Array.from({ length: 13 }, (_, i) => (
            <circle key={i} cx={i * 4 + 23} cy="78" r="1" fill="#adaeab" />
          ))}
        </g>
      ) : (
        <path
          d={shape}
          fill={index === 1 ? "#ff4b00" : "#151616"}
          transform="scale(.83)"
          filter="url(#blur)"
        />
      )}
    </g>
  );
}
export default function Stack() {
  return (
    <svg
      className="stack"
      viewBox="0 0 620 505"
      role="img"
      aria-label="Three layers of Tross infrastructure connect API supply, the routing engine and a single gateway"
    >
      <defs>
        <filter id="blur" x="-60%" y="-70%" width="220%" height="260%">
          <feGaussianBlur stdDeviation="14" />
        </filter>
        {[
          ["metal", "#ffffff", "#dededa"],
          ["ember", "#ffb53c", "#ff5400"],
          ["carbon", "#414342", "#171819"],
        ].map(([id, a, b]) => (
          <linearGradient key={id} id={id} x2="85%" y2="100%">
            <stop stopColor={a} />
            <stop offset=".58" stopColor={id === "metal" ? "#f7f7f4" : a} />
            <stop offset="1" stopColor={b} />
          </linearGradient>
        ))}
        {[
          ["metalEdge", "#c3c4c1", "#ededeb", "#b0b1ae", "#a2a39f", "#dcdddb"],
          ["emberEdge", "#ff5500", "#ff6b0b", "#ffcb6f", "#ff3b00", "#ff920b"],
          ["carbonEdge", "#151718", "#3a3b3a", "#5b5c5b", "#171919", "#262728"],
        ].map(([id, ...colors]) => (
          <linearGradient id={id} key={id}>
            {colors.map((c, i) => (
              <stop key={i} offset={[0, 0.46, 0.5, 0.55, 1][i]} stopColor={c} />
            ))}
          </linearGradient>
        ))}
        <pattern
          id="iso"
          width="74"
          height="39.36"
          patternUnits="userSpaceOnUse"
        >
          <path
            d="M0 0L74 39.36M0 39.36L74 0"
            stroke="#babab4"
            strokeWidth=".6"
            opacity=".54"
          />
        </pattern>
        <radialGradient id="fade">
          <stop offset=".56" stopColor="#fff" />
          <stop offset="1" />
        </radialGradient>
        <mask id="mesh">
          <rect width="620" height="505" fill="url(#fade)" />
        </mask>
      </defs>
      <rect width="620" height="505" fill="url(#iso)" mask="url(#mesh)" />
      <g stroke="#a3a49c" strokeDasharray="3 5" fill="none">
        {[113, 310, 507].map((x) => (
          <path key={x} d={`M${x} 60V444`} />
        ))}
      </g>
      <g stroke="#fb561a" fill="none" strokeWidth="1.25">
        {[
          "M10 163l97 52 50 -27 102 54",
          "M602 127l-112 60 -51 -27 -103 55",
          "M25 384l97 -52 32 17 60 -32",
          "M598 344l-83 -44 -47 25 -91 -49",
        ].map((d) => (
          <path key={d} d={d} />
        ))}
        {[
          [10, 163],
          [602, 127],
          [25, 384],
          [598, 344],
        ].map(([x, y]) => (
          <g key={x}>
            <circle cx={x} cy={y} r="6" fill="#fff" />
            <circle cx={x} cy={y} r="2.3" fill="#ff5217" />
          </g>
        ))}
      </g>
      <Plate index={2} />
      <Plate index={1} />
      <Plate index={0} />
      <g fill="none" stroke="#989993">
        <path d="M410 121l54 -54h98M151 259l-54 54H18M430 395l47 47h100" />
      </g>
      {[
        [410, 121],
        [151, 259],
        [430, 395],
      ].map(([x, y]) => (
        <circle key={x} cx={x} cy={y} r="3.5" stroke="white" fill="#fe521a" />
      ))}
      <g fontSize="10" letterSpacing="1.2" fill="#50514d">
        <text x="469" y="59">
          API GATEWAY
        </text>
        <text x="19" y="305">
          ROUTING
        </text>
        <text x="484" y="434">
          SUPPLY POOL
        </text>
      </g>
    </svg>
  );
}
