import { AnimatePresence, motion, useInView, useReducedMotion } from 'motion/react'
import { useEffect, useRef, useState } from 'react'
import styles from './landing.module.css'

/**
 * A short meeting playing on a loop: the transcript lines appear one by one,
 * then the summary, decision, risk and suggested tasks come out of it, and
 * finally a reviewer approves the tasks. It only plays while it is on screen.
 */

interface Line {
  speaker: string
  role: string
  text: string
  urdu?: boolean
}

const TRANSCRIPT: Line[] = [
  { speaker: 'Ayesha', role: 'CEO', text: 'Let’s launch the client portal on the 20th.' },
  {
    speaker: 'Bilal',
    role: 'Project Manager',
    text: 'The payment API is still not stable. That could delay us.',
  },
  { speaker: 'Sana', role: 'Employee', text: 'میں جمعہ تک ٹیسٹ رپورٹ تیار کر دوں گی۔', urdu: true },
  { speaker: 'Ayesha', role: 'CEO', text: 'Bilal, please confirm the fix with the vendor.' },
]

const TASKS = [
  { title: 'Prepare the test report', owner: 'Sana', due: 'Fri' },
  { title: 'Confirm the API fix with the vendor', owner: 'Bilal', due: 'Wed' },
]

// The steps of one loop: 4 transcript lines, then summary, decision, risk,
// tasks, and the approval. Each number is how long the step stays (ms).
const STEP_TIMES = [900, 1300, 1300, 1300, 1100, 900, 900, 1100, 1300, 4200]
const LAST_STEP = STEP_TIMES.length

const appear = {
  initial: { opacity: 0, y: 14, filter: 'blur(6px)' },
  animate: { opacity: 1, y: 0, filter: 'blur(0px)' },
  exit: { opacity: 0, transition: { duration: 0.3 } },
  transition: { duration: 0.5, ease: [0.2, 0.8, 0.2, 1] as const },
}

export default function MeetingDemo() {
  const boxRef = useRef<HTMLDivElement>(null)
  const inView = useInView(boxRef, { amount: 0.35 })
  const reduceMotion = useReducedMotion()
  // How far the loop has got; with reduced motion everything shows at once.
  const [step, setStep] = useState(0)
  const shown = reduceMotion ? LAST_STEP : step

  useEffect(() => {
    if (!inView || reduceMotion) return
    const timer = setTimeout(
      () => setStep((current) => (current >= LAST_STEP ? 0 : current + 1)),
      STEP_TIMES[Math.min(step, LAST_STEP - 1)],
    )
    return () => clearTimeout(timer)
  }, [inView, reduceMotion, step])

  const lines = TRANSCRIPT.slice(0, Math.min(shown, TRANSCRIPT.length))
  const approved = shown >= 9

  return (
    <div ref={boxRef} className={styles.demo}>
      {/* Left: the transcript */}
      <div className={`${styles.glass} ${styles.demoPanel}`}>
        <div className={styles.demoPanelHeader}>
          <span className={styles.recDot} />
          Transcript
          <span className={styles.demoHint}>Client portal launch · 12 min</span>
        </div>
        <ol className={styles.transcript}>
          <AnimatePresence>
            {lines.map((line, i) => (
              <motion.li key={i} {...appear}>
                <span className={styles.lineSpeaker}>
                  {line.speaker} <small>{line.role}</small>
                </span>
                <span
                  className={styles.lineText}
                  lang={line.urdu ? 'ur' : undefined}
                  dir={line.urdu ? 'rtl' : undefined}
                >
                  {line.text}
                </span>
              </motion.li>
            ))}
          </AnimatePresence>
          {shown < TRANSCRIPT.length && (
            <li className={styles.typing} aria-hidden="true">
              <span />
              <span />
              <span />
            </li>
          )}
        </ol>
      </div>

      {/* Middle: the processing beam */}
      <div className={styles.beam} aria-hidden="true">
        <span className={shown >= 4 ? styles.beamActive : ''} />
      </div>

      {/* Right: what OMIS produced */}
      <div className={`${styles.glass} ${styles.demoPanel}`}>
        <div className={styles.demoPanelHeader}>
          Meeting analysis
          <span className={styles.demoHint}>{shown >= 5 ? 'Ready' : 'Analyzing…'}</span>
        </div>
        <div className={styles.results}>
          <AnimatePresence>
            {shown >= 5 && (
              <motion.div key="summary" className={styles.result} {...appear}>
                <span className={styles.resultLabel}>Summary</span>
                The team agreed to launch the client portal on the 20th, pending a stable payment
                API.
              </motion.div>
            )}
            {shown >= 6 && (
              <motion.div key="decision" className={styles.result} {...appear}>
                <span className={`${styles.resultLabel} ${styles.labelDecision}`}>Decision</span>
                Launch the client portal on the 20th.
              </motion.div>
            )}
            {shown >= 7 && (
              <motion.div key="risk" className={styles.result} {...appear}>
                <span className={`${styles.resultLabel} ${styles.labelRisk}`}>Risk</span>
                The payment API may delay the launch. <small>Raised by Bilal</small>
              </motion.div>
            )}
            {shown >= 8 &&
              TASKS.map((task, i) => (
                <motion.div
                  key={task.title}
                  className={`${styles.result} ${styles.taskRow}`}
                  {...appear}
                  transition={{ ...appear.transition, delay: i * 0.15 }}
                >
                  <span className={`${styles.resultLabel} ${styles.labelTask}`}>Task</span>
                  <span className={styles.taskTitle}>
                    {task.title}
                    <small>
                      {task.owner} · due {task.due}
                    </small>
                  </span>
                  <motion.span
                    key={approved ? 'approved' : 'suggested'}
                    className={approved ? styles.statusApproved : styles.statusSuggested}
                    initial={{ scale: 0.6, opacity: 0 }}
                    animate={{ scale: 1, opacity: 1 }}
                    transition={{ type: 'spring', stiffness: 400, damping: 18, delay: i * 0.2 }}
                  >
                    {approved ? '✓ Approved' : 'Suggested'}
                  </motion.span>
                </motion.div>
              ))}
          </AnimatePresence>
        </div>
      </div>
    </div>
  )
}
