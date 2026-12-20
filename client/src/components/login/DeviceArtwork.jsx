import React from 'react';

// The screen and deck share a hinge. Drawing in device coordinates keeps
// the keys, trackpad and display aligned at every responsive size.
const keys = [
  Array(14).fill(1),
  [...Array(12).fill(1), 2],
  [1.5, ...Array(11).fill(1), 1.5],
  [1.8, ...Array(10).fill(1), 2.2],
  [2.3, ...Array(9).fill(1), 2.7],
  [1, 1, 1, 1.4, 5.2, 1.4, 1, 1, 1],
];

export default function DeviceArtwork() {
  return (
    <svg className="device-art" aria-hidden="true" viewBox="0 0 720 660" fill="none">
      <defs>
        <linearGradient id="aluminium" x2="1" y2=".4">
          <stop stopColor="#e1ecff" /><stop offset=".38" stopColor="#fff" />
          <stop offset=".8" stopColor="#c7d9ff" /><stop offset="1" stopColor="#f4fbff" />
        </linearGradient>
        <linearGradient id="edge">
          <stop stopColor="#98b4f0" /><stop offset=".05" stopColor="#d7e4ff" />
          <stop offset=".59" stopColor="#b4cdfd" /><stop offset=".63" stopColor="#edf7ff" />
          <stop offset=".65" stopColor="#7798dc" /><stop offset="1" stopColor="#b2cdff" />
        </linearGradient>
        <linearGradient id="screen" x2=".85" y2="1">
          <stop stopColor="#0f2399" /><stop offset=".53" stopColor="#345dff" /><stop offset="1" stopColor="#72ceff" />
        </linearGradient>
        <linearGradient id="wave" x2=".8" y2=".3">
          <stop stopColor="#adfaff" /><stop offset=".4" stopColor="#66caff" />
          <stop offset=".73" stopColor="#6589ff" /><stop offset="1" stopColor="#3456e8" />
        </linearGradient>
        <linearGradient id="ribbon" x2=".1" y2="1">
          <stop stopColor="#abf7ff" /><stop offset=".35" stopColor="#3f8fff" />
          <stop offset=".75" stopColor="#2d54eb" /><stop offset="1" stopColor="#10238d" />
        </linearGradient>
        <clipPath id="display"><rect x="10" y="10" width="340" height="213" rx="9" /></clipPath>
        <filter id="soft" x="-50%" y="-60%" width="200%" height="220%"><feGaussianBlur stdDeviation="19" /></filter>
        <filter id="lift" x="-60%" y="-60%" width="220%" height="240%">
          <feDropShadow dx="0" dy="14" stdDeviation="13" floodColor="#06155c" floodOpacity=".29" />
        </filter>
      </defs>

      <g stroke="#d0f8ff" strokeWidth="1.3">
        <path opacity=".48" d="M-90 294 280 106Q298 97 318 106L837 341M-67 465 368 660Q388 669 406 660L810 450" strokeDasharray="5 7" />
        <path opacity=".55" d="M-120 365 114 247 214 293M420 563 534 614 856 449" />
        <g fill="#fff"><circle cx="114" cy="247" r="4" /><circle cx="534" cy="614" r="4" /></g>
      </g>
      <path d="m80 455 204-103 327 148-197 106z" fill="#101976" opacity=".54" filter="url(#soft)" />
      <g className="device-machine">
        <g transform="matrix(.93 .42 -.15 .98 308 77)">
          <rect x="4" y="-4" width="360" height="241" rx="17" fill="url(#aluminium)" stroke="white" />
          <rect width="360" height="240" rx="16" fill="#111f50" stroke="#9eb7f9" strokeWidth="2" />
          <g clipPath="url(#display)">
            <rect width="360" height="228" fill="url(#screen)" />
            <path d="M-20 224C86 235 101 10 202 11S287 160 396 81V260H-20Z" fill="url(#wave)" />
            <path d="M61 250C146 191 130 44 229 39S300 209 420 32V270Z" fill="url(#ribbon)" />
            <path d="M105 247C215 204 130 78 281 79Q357 78 393-23V280Z" fill="url(#screen)" />
            <path d="M88 243C177 208 149 104 243 100S318 186 401 93V260Z" fill="url(#ribbon)" />
            <path d="M143 242C228 188 208 138 317 150Q351 150 383 124V242Z" fill="url(#wave)" />
          </g>
          <circle cx="180" cy="5" r="2" fill="#7591ca" />
        </g>
        <path d="M78 416v12q0 7 11 12l309 140q14 6 25 0l175-97q9-5 9-12v-10L408 559Z" fill="url(#edge)" />
        <path d="m213 493 57 26" stroke="#688dda" strokeWidth="4" strokeLinecap="round" />
        <path d="m518 522 18-10m9-5 18-10" stroke="#344778" strokeWidth="4" strokeLinecap="round" />
        <g transform="matrix(.93 .42 -.83 .46 272 312)">
          <rect width="360" height="234" rx="14" fill="url(#aluminium)" stroke="white" strokeWidth="2" />
          <rect x="44" y="1" width="272" height="8" rx="3" fill="#1b2956" />
          <rect x="22" y="20" width="316" height="134" rx="8" fill="#96afe3" />
          {keys.map((row, r) => row.map((units, i) => (
            <rect key={r + '-' + i} x={27 + row.slice(0, i).reduce((a, b) => a + b, 0) * 22}
              y={25 + r * 21} width={units * 22 - 3} height="17" rx="3" fill="#203264" stroke="#6179b5" />
          )))}
          <rect x="113" y="163" width="134" height="63" rx="6" fill="#e4edff" stroke="#94addd" />
        </g>
      </g>

      <g className="device-tag" filter="url(#lift)">
        <g transform="translate(454 181) rotate(-10)">
          <rect width="184" height="108" rx="18" fill="#fff" />
          <rect x="16" y="17" width="33" height="33" rx="10" fill="#ddf8ef" />
          <path d="m25 34 5 5 10-11" stroke="#07886a" strokeWidth="3.6" strokeLinecap="round" strokeLinejoin="round" />
          <text x="60" y="38" fontSize="15" fontWeight="700" fill="#152c5b">Thinkvibes</text>
          <path d="M18 76H166" stroke="#162b59" strokeWidth="27" strokeDasharray="2 3 4 2 1 2 5 4 1 3 2 2 1 2 4 2 3 5 1 2 3 2 1 3 4 3 1 2" />
        </g>
      </g>
      <g stroke="white" strokeWidth="2" strokeLinecap="round">
        <path d="M173 165h22m-11-11v22M594 536h18m-9-9v18M512 62h10m-5-5v10" />
      </g>
    </svg>
  );
}
