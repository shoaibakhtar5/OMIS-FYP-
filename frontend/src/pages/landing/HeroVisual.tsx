import { motion, useMotionValue, useSpring, useTransform } from 'motion/react'
import type { PointerEvent } from 'react'
import styles from './landing.module.css'

/** Bar heights (share of the card) for the sound wave on the recording card. */
const BARS = Array.from({ length: 42 }, (_, i) => 0.25 + 0.75 * Math.abs(Math.sin(i * 0.55)))

const PEOPLE = [
  { initials: 'DA', name: 'Duaa', role: 'Project Manager' },
  { initials: 'AH', name: 'Ahmed', role: 'Engineer' },
  { initials: 'SA', name: 'Sara', role: 'Marketing' },
]

/**
 * The glass cards beside the hero headline: a meeting being recorded, its
 * summary, and the participants. The whole group tilts towards the mouse.
 */
export default function HeroVisual() {
  // Mouse position over the group, from -0.5 to 0.5 on each axis.
  const mouseX = useMotionValue(0)
  const mouseY = useMotionValue(0)
  // Springs make the tilt follow the mouse smoothly instead of jumping.
  const rotateY = useSpring(useTransform(mouseX, [-0.5, 0.5], [-12, 12]), {
    stiffness: 120,
    damping: 18,
  })
  const rotateX = useSpring(useTransform(mouseY, [-0.5, 0.5], [10, -10]), {
    stiffness: 120,
    damping: 18,
  })

  function handleMove(event: PointerEvent<HTMLDivElement>) {
    const box = event.currentTarget.getBoundingClientRect()
    mouseX.set((event.clientX - box.left) / box.width - 0.5)
    mouseY.set((event.clientY - box.top) / box.height - 0.5)
  }

  function handleLeave() {
    mouseX.set(0)
    mouseY.set(0)
  }

  return (
    <div
      className={styles.heroVisual}
      onPointerMove={handleMove}
      onPointerLeave={handleLeave}
      aria-hidden="true"
    >
      <motion.div className={styles.tiltGroup} style={{ rotateX, rotateY }}>
        {/* The meeting being recorded */}
        <motion.div
          className={`${styles.glass} ${styles.recordCard}`}
          initial={{ opacity: 0, y: 40, rotateZ: -4 }}
          animate={{ opacity: 1, y: 0, rotateZ: -4 }}
          transition={{ duration: 0.9, delay: 0.4, ease: [0.2, 0.8, 0.2, 1] }}
        >
          <div className={styles.recordHeader}>
            <span className={styles.recDot} />
            Product Strategy Sync
            <span className={styles.recTime}>00:42:18</span>
          </div>
          <div className={styles.soundWave}>
            {BARS.map((height, i) => (
              <span
                key={i}
                style={{ height: `${height * 100}%`, animationDelay: `${(i % 12) * -0.11}s` }}
              />
            ))}
          </div>
          <div className={styles.recordFooter}>
            <span>English</span>
            <span>اردو</span>
            <span>Mixed</span>
          </div>
        </motion.div>

        {/* Its summary. The outer box slides in; the inner card floats (CSS), so
            the two movements do not fight over the same transform. */}
        <motion.div
          className={styles.summaryCard}
          initial={{ opacity: 0, y: 60 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.8, delay: 0.8, ease: [0.2, 0.8, 0.2, 1] }}
        >
          <div className={`${styles.glass} ${styles.float} ${styles.summaryInner}`}>
            <p className={styles.summaryTitle}>Meeting summary</p>
            <p className={styles.summaryText}>
              Key decisions, tasks and risks, each linked to the moment it was said.
            </p>
            <div className={styles.summaryStats}>
              <span>
                <strong>3</strong> decisions
              </span>
              <span>
                <strong>5</strong> tasks
              </span>
              <span>
                <strong>2</strong> risks
              </span>
            </div>
            <span className={styles.summaryButton}>View details →</span>
          </div>
        </motion.div>

        {/* The participants */}
        <div className={styles.people}>
          {PEOPLE.map((person, i) => (
            <motion.div
              key={person.name}
              initial={{ opacity: 0, x: 40 }}
              animate={{ opacity: 1, x: 0 }}
              transition={{ duration: 0.6, delay: 1 + i * 0.15 }}
            >
              <div
                className={`${styles.glass} ${styles.float} ${styles.personChip}`}
                style={{ animationDuration: `${4 + i}s` }}
              >
                <span className={styles.personAvatar}>{person.initials}</span>
                <span>
                  <strong>{person.name}</strong>
                  <small>{person.role}</small>
                </span>
                {i === 0 && <span className={styles.speaking} />}
              </div>
            </motion.div>
          ))}
        </div>

        {/* A task being approved, popping up now and then */}
        <motion.div
          className={`${styles.glass} ${styles.toast}`}
          initial={{ opacity: 0, scale: 0.8 }}
          animate={{ opacity: [0, 1, 1, 0], scale: [0.8, 1, 1, 0.9] }}
          transition={{
            duration: 4,
            times: [0, 0.15, 0.8, 1],
            delay: 2.2,
            repeat: Infinity,
            repeatDelay: 3,
          }}
        >
          <span className={styles.toastCheck}>✓</span>
          Task approved · Ahmed
        </motion.div>
      </motion.div>
    </div>
  )
}
