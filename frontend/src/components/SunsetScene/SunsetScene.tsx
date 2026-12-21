import styles from './SunsetScene.module.css'

// Small stars in the upper sky: [x, y, radius, twinkle delay in seconds].
// Stars with a delay twinkle; the others stay still.
const STARS: [number, number, number, number?][] = [
  [418, 52, 0.7, 0.3],
  [685, 115, 0.7],
  [1156, 71, 0.7],
  [556, 28, 0.7, 2.2],
  [84, 173, 0.9],
  [805, 178, 0.7],
  [737, 124, 0.9, 0.2],
  [1092, 93, 0.9],
  [691, 175, 0.9],
  [140, 175, 0.9, 1.5],
  [700, 26, 0.7],
  [790, 153, 1.4],
  [989, 144, 1.4, 1.4],
  [323, 60, 0.9],
  [113, 96, 1.4],
  [1113, 221, 1.1, 2.4],
  [102, 157, 0.9],
  [964, 52, 1.4],
  [541, 289, 0.7, 3.1],
  [732, 264, 1.1],
  [439, 110, 1.4],
  [741, 141, 0.7, 3.8],
  [607, 202, 0.7],
  [931, 98, 1.4],
  [369, 121, 1.1, 0.1],
  [592, 57, 0.7],
  [632, 72, 1.1],
  [173, 80, 1.4, 3.7],
  [636, 57, 1.4],
  [702, 266, 1.4],
  [1099, 89, 1.4, 3.9],
  [870, 119, 0.9],
  [200, 59, 0.9],
  [840, 12, 0.9, 1.1],
]

// Pine trees: [x, base y, height]. The ridge trees stand along the big slope.
const VALLEY_PINES: [number, number, number][] = [
  [30, 640, 70],
  [70, 636, 95],
  [110, 640, 60],
  [170, 628, 80],
  [215, 626, 105],
  [260, 630, 70],
  [470, 646, 75],
  [510, 650, 100],
  [548, 652, 66],
]
const RIDGE_PINES: [number, number, number][] = [
  [676, 612, 120],
  [734, 564, 160],
  [785, 523, 135],
  [844, 476, 185],
  [891, 440, 150],
  [938, 405, 200],
  [989, 367, 160],
  [1041, 330, 195],
  [1102, 288, 150],
  [1164, 247, 180],
  [1226, 207, 140],
]

// Each shooting star crosses the sky on its own timer, so they take turns.
const SHOOTING_STARS = [
  { top: '6%', left: '92%', duration: '9s', delay: '0.5s' },
  { top: '3%', left: '58%', duration: '12s', delay: '3.5s' },
  { top: '14%', left: '76%', duration: '11s', delay: '6.5s' },
  { top: '4%', left: '36%', duration: '14s', delay: '9s' },
]

/** The outline of a pine tree: a tip and three layers of branches. */
function pinePoints(x: number, base: number, height: number): string {
  const w = height * 0.26
  const points = [
    [x, base - height],
    [x - w * 0.45, base - height * 0.62],
    [x - w * 0.25, base - height * 0.62],
    [x - w * 0.75, base - height * 0.32],
    [x - w * 0.48, base - height * 0.32],
    [x - w, base],
    [x + w, base],
    [x + w * 0.48, base - height * 0.32],
    [x + w * 0.75, base - height * 0.32],
    [x + w * 0.25, base - height * 0.62],
    [x + w * 0.45, base - height * 0.62],
  ]
  return points.map(([px, py]) => `${Math.round(px)},${Math.round(py)}`).join(' ')
}

/**
 * The drawn background of the sign-in screens: a dusk sky over green hills,
 * a royal-gold sunset, pines and a few slow shooting stars. It is decoration
 * only, so screen readers skip it.
 */
export default function SunsetScene() {
  return (
    <div className={styles.scene} aria-hidden="true">
      <svg className={styles.art} viewBox="0 0 1280 800" preserveAspectRatio="xMidYMid slice">
        <defs>
          <linearGradient id="omis-scene-sky" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" stopColor="#02100a" />
            <stop offset="0.3" stopColor="#0b3022" />
            <stop offset="0.52" stopColor="#2e4f30" />
            <stop offset="0.68" stopColor="#9a6a2a" />
            <stop offset="0.82" stopColor="#e58e3c" />
            <stop offset="1" stopColor="#f3a54a" />
          </linearGradient>
          <radialGradient id="omis-scene-sun" cx="0.44" cy="0.74" r="0.7">
            <stop offset="0" stopColor="#fff2c8" />
            <stop offset="0.08" stopColor="#ffd27a" />
            <stop offset="0.25" stopColor="#f7a541" stopOpacity="0.85" />
            <stop offset="0.5" stopColor="#d4702c" stopOpacity="0.45" />
            <stop offset="0.8" stopColor="#7a3a1a" stopOpacity="0.12" />
            <stop offset="1" stopColor="#04170f" stopOpacity="0" />
          </radialGradient>
          <linearGradient id="omis-scene-slope" x1="1" y1="0" x2="0.3" y2="1">
            <stop offset="0" stopColor="#25614a" />
            <stop offset="0.5" stopColor="#103a2a" />
            <stop offset="1" stopColor="#041a10" />
          </linearGradient>
        </defs>

        <rect width="1280" height="800" fill="url(#omis-scene-sky)" />
        <rect width="1280" height="800" fill="url(#omis-scene-sun)" />
        <g fill="#fff6dc">
          {STARS.map(([x, y, r, delay]) => (
            <circle
              key={`${x}-${y}`}
              cx={x}
              cy={y}
              r={r}
              opacity={0.55 + (r - 0.7) / 1.6}
              className={delay === undefined ? undefined : styles.twinkle}
              style={delay === undefined ? undefined : { animationDelay: `${delay}s` }}
            />
          ))}
        </g>

        {/* Far hills with a thin rim of sunlight, then the near hills. */}
        <path d="M0 590 Q160 520 300 560 T600 545 T900 565 T1280 520 V800 H0 Z" fill="#1f3a22" />
        <path
          d="M0 590 Q160 520 300 560 T600 545 T900 565 T1280 520"
          fill="none"
          stroke="#ffc561"
          strokeOpacity="0.45"
          strokeWidth="2"
        />
        <path d="M0 650 Q200 595 420 640 T860 655 T1280 615 V800 H0 Z" fill="#0b2619" />
        <g fill="#04150d">
          {VALLEY_PINES.map(([x, base, h]) => (
            <polygon key={x} points={pinePoints(x, base, h)} />
          ))}
        </g>
        <g fill="#03110a">
          {RIDGE_PINES.map(([x, base, h]) => (
            <polygon key={x} points={pinePoints(x, base, h)} />
          ))}
        </g>

        {/* The big slope behind the form, lit along its edge. */}
        <path d="M430 800 C700 560 980 330 1280 150 V800 Z" fill="url(#omis-scene-slope)" />
        <path
          d="M430 800 C700 560 980 330 1280 150"
          fill="none"
          stroke="#ffd98a"
          strokeOpacity="0.4"
          strokeWidth="2"
        />
        <g fill="none" stroke="#2c6a50" strokeOpacity="0.35" strokeWidth="1.5">
          <path d="M620 800 C820 640 1000 500 1280 330" />
          <path d="M820 800 C960 690 1110 590 1280 500" />
          <path d="M1010 800 C1100 740 1190 690 1280 660" />
        </g>
      </svg>

      <div className={styles.shade} />

      {SHOOTING_STARS.map((star) => (
        <span
          key={star.left}
          className={styles.shootingStar}
          style={{
            top: star.top,
            left: star.left,
            animationDuration: star.duration,
            animationDelay: star.delay,
          }}
        />
      ))}
    </div>
  )
}
