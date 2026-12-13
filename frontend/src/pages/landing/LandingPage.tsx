import {
  AnimatePresence,
  MotionConfig,
  animate,
  motion,
  useInView,
  useMotionValueEvent,
  useScroll,
  useSpring,
  useTransform,
} from 'motion/react'
import { useEffect, useRef, useState, type PointerEvent, type ReactNode } from 'react'
import { Link } from 'react-router'
import Logo from '../../components/Logo/Logo'
import { Icon, type IconName } from '../../layouts/icons'
import HeroVisual from './HeroVisual'
import MeetingDemo from './MeetingDemo'
import styles from './landing.module.css'
import WaveField from './WaveField'

/*
  The public landing page at "/" for visitors who are not signed in.
  It only describes what OMIS already does and links to Sign in and Request
  access; it adds no new feature. Animations come from the motion library and
  respect the "reduce motion" setting (MotionConfig below).
*/

const EASE = [0.2, 0.8, 0.2, 1] as const

/** Fades and lifts its children into place when they scroll into view. */
function Reveal({
  children,
  delay = 0,
  className,
}: {
  children: ReactNode
  delay?: number
  className?: string
}) {
  return (
    <motion.div
      className={className}
      initial={{ opacity: 0, y: 32 }}
      whileInView={{ opacity: 1, y: 0 }}
      viewport={{ once: true, amount: 0.25 }}
      transition={{ duration: 0.7, delay, ease: EASE }}
    >
      {children}
    </motion.div>
  )
}

/** A number that counts up from 0 the first time it is seen. */
function CountUp({ to, suffix = '' }: { to: number; suffix?: string }) {
  const ref = useRef<HTMLSpanElement>(null)
  const inView = useInView(ref, { once: true })
  const [value, setValue] = useState(0)

  useEffect(() => {
    if (!inView) return
    const controls = animate(0, to, {
      duration: 1.6,
      ease: EASE,
      onUpdate: (latest) => setValue(Math.round(latest)),
    })
    return () => controls.stop()
  }, [inView, to])

  return (
    <span ref={ref}>
      {value}
      {suffix}
    </span>
  )
}

// ---------------------------------------------------------------- navigation

const NAV_LINKS = [
  { href: '#features', label: 'Features' },
  { href: '#how', label: 'How it works' },
  { href: '#demo', label: 'Demo' },
  { href: '#roles', label: 'Roles' },
  { href: '#trust', label: 'Security' },
]

function NavBar() {
  const { scrollY } = useScroll()
  const [scrolled, setScrolled] = useState(false)
  useMotionValueEvent(scrollY, 'change', (y) => setScrolled(y > 24))

  return (
    <motion.header
      className={`${styles.nav} ${scrolled ? styles.navScrolled : ''}`}
      initial={{ y: -80, opacity: 0 }}
      animate={{ y: 0, opacity: 1 }}
      transition={{ duration: 0.7, ease: EASE }}
    >
      <a href="#top" className={styles.navBrand}>
        <Logo size={28} />
        OMIS
      </a>
      <nav aria-label="Sections" className={styles.navLinks}>
        {NAV_LINKS.map((link) => (
          <a key={link.href} href={link.href}>
            {link.label}
          </a>
        ))}
      </nav>
      <div className={styles.navActions}>
        <Link to="/login" className={styles.btnGhost}>
          Sign in
        </Link>
        <Link to="/request-access" className={styles.btnGold}>
          Get started <span aria-hidden="true">→</span>
        </Link>
      </div>
    </motion.header>
  )
}

// ---------------------------------------------------------------- hero

const HEADLINE = [
  { text: 'Turn' },
  { text: 'meetings' },
  { text: 'into' },
  { text: 'meaningful', gold: true },
  { text: 'insights' },
]

function Hero() {
  return (
    <section id="top" className={styles.hero}>
      <WaveField className={styles.waves} />
      <div className={styles.heroGlow} aria-hidden="true" />

      <div className={styles.heroInner}>
        <div className={styles.heroCopy}>
          <motion.p
            className={styles.eyebrow}
            initial={{ opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.6, delay: 0.1 }}
          >
            <span className={styles.eyebrowDot} /> Organizational Meeting Intelligence
          </motion.p>

          <h1 className={styles.heroTitle}>
            {/* Screen readers read the sentence once; the animated words are hidden
                from them, since split words can be read as one long word. */}
            <span className="visually-hidden">{HEADLINE.map((word) => word.text).join(' ')}</span>
            <span aria-hidden="true">
              {/* Each word rises out of a blur, one after the other. */}
              {HEADLINE.map((word, i) => (
                <span key={word.text}>
                  <motion.span
                    className={`${styles.word} ${word.gold ? styles.goldText : ''}`}
                    initial={{ opacity: 0, y: 40, filter: 'blur(10px)' }}
                    animate={{ opacity: 1, y: 0, filter: 'blur(0px)' }}
                    transition={{ duration: 0.8, delay: 0.2 + i * 0.12, ease: EASE }}
                  >
                    {word.text}
                  </motion.span>{' '}
                </span>
              ))}
            </span>
          </h1>

          <motion.p
            className={styles.heroLead}
            initial={{ opacity: 0, y: 20 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.7, delay: 0.9, ease: EASE }}
          >
            OMIS records your meetings, writes the transcript in English, Urdu or both, and turns it
            into a summary, decisions, risks and tasks your team can track.
          </motion.p>

          <motion.div
            className={styles.heroActions}
            initial={{ opacity: 0, y: 20 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.7, delay: 1.05, ease: EASE }}
          >
            <Link to="/request-access" className={`${styles.btnGold} ${styles.btnLarge}`}>
              Get started <span aria-hidden="true">→</span>
            </Link>
            <a href="#demo" className={styles.btnPlay}>
              <span className={styles.playIcon} aria-hidden="true">
                ▶
              </span>
              Watch it work
            </a>
          </motion.div>

          <motion.dl
            className={styles.heroStats}
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            transition={{ duration: 0.8, delay: 1.3 }}
          >
            <div>
              <dt>Languages</dt>
              <dd>
                <CountUp to={3} />
              </dd>
            </div>
            <div>
              <dt>Ways to capture</dt>
              <dd>
                <CountUp to={2} />
              </dd>
            </div>
            <div>
              <dt>Tasks reviewed by a person</dt>
              <dd>
                <CountUp to={100} suffix="%" />
              </dd>
            </div>
          </motion.dl>
        </div>

        <HeroVisual />
      </div>

      <a href="#features" className={styles.scrollCue} aria-label="Scroll to features">
        <span />
      </a>
    </section>
  )
}

// ---------------------------------------------------------------- marquee

const MARQUEE = [
  'Transcripts',
  'Summaries',
  'Decisions',
  'Risks',
  'Action items',
  'Speaker mapping',
  'English · اردو · Mixed',
  'Task tracking',
  'Role-based access',
]

function Marquee() {
  // The list is shown twice so the loop has no gap.
  const items = [...MARQUEE, ...MARQUEE]
  return (
    <div className={styles.marquee} aria-hidden="true">
      <div className={styles.marqueeTrack}>
        {items.map((item, i) => (
          <span key={i}>
            {item}
            <span className={styles.marqueeStar}>✦</span>
          </span>
        ))}
      </div>
    </div>
  )
}

// ---------------------------------------------------------------- features

const FEATURES: { icon: IconName; title: string; text: string }[] = [
  {
    icon: 'mic',
    title: 'Live meetings',
    text: 'Meet inside OMIS. Every participant is recorded on their own track, so each line is already credited to the right person.',
  },
  {
    icon: 'upload',
    title: 'Upload a recording',
    text: 'Had the meeting somewhere else? Upload the file. OMIS separates the voices and you match each one to a colleague.',
  },
  {
    icon: 'audit',
    title: 'English, Urdu or both',
    text: 'Transcripts in English, Urdu and the mixed way people really talk, with right-to-left Urdu shown properly.',
  },
  {
    icon: 'review',
    title: 'Decisions and risks',
    text: 'A clear summary with the decisions taken and the risks raised, each linked to the moment it was said.',
  },
  {
    icon: 'tasks',
    title: 'Suggested tasks',
    text: 'Commitments become tasks. Owners are matched to real people in your organization, and a reviewer approves each one.',
  },
  {
    icon: 'dashboard',
    title: 'Track the follow-up',
    text: 'See what is in progress and what is done across your meetings, on a dashboard made for your role.',
  },
]

/** A card with a soft light that follows the mouse. */
function SpotlightCard({ children, delay }: { children: ReactNode; delay: number }) {
  function handleMove(event: PointerEvent<HTMLDivElement>) {
    const box = event.currentTarget.getBoundingClientRect()
    event.currentTarget.style.setProperty('--spot-x', `${event.clientX - box.left}px`)
    event.currentTarget.style.setProperty('--spot-y', `${event.clientY - box.top}px`)
  }
  return (
    <Reveal delay={delay}>
      <div className={`${styles.glass} ${styles.featureCard}`} onPointerMove={handleMove}>
        {children}
      </div>
    </Reveal>
  )
}

function Features() {
  return (
    <section id="features" className={styles.section}>
      <Reveal className={styles.sectionHead}>
        <p className={styles.kicker}>Features</p>
        <h2>
          Everything a meeting leaves behind, <span className={styles.goldText}>in one place</span>
        </h2>
        <p>From the first word spoken to the last task closed.</p>
      </Reveal>
      <div className={styles.featureGrid}>
        {FEATURES.map((feature, i) => (
          <SpotlightCard key={feature.title} delay={(i % 3) * 0.1}>
            <span className={styles.featureIcon}>
              <Icon name={feature.icon} size={22} />
            </span>
            <h3>{feature.title}</h3>
            <p>{feature.text}</p>
          </SpotlightCard>
        ))}
      </div>
    </section>
  )
}

// ---------------------------------------------------------------- how it works

const STEPS = [
  {
    title: 'Meet or upload',
    text: 'Hold the meeting live in OMIS, or upload the recording of one held elsewhere.',
  },
  {
    title: 'Transcribe',
    text: 'Speech becomes text in English, Urdu or both, with a time for every line.',
  },
  {
    title: 'Know who spoke',
    text: 'Live meetings already know. For uploads, you match each voice to a person.',
  },
  {
    title: 'Analyse',
    text: 'A summary, the decisions, the risks and the suggested tasks are drawn out.',
  },
  { title: 'Review and track', text: 'A reviewer approves the tasks; owners move them to done.' },
]

function HowItWorks() {
  const listRef = useRef<HTMLDivElement>(null)
  // 0 when the list's top reaches the middle of the screen, 1 when its end does.
  const { scrollYProgress } = useScroll({ target: listRef, offset: ['start 60%', 'end 60%'] })
  const progress = useSpring(scrollYProgress, { stiffness: 120, damping: 24 })
  const [active, setActive] = useState(0)
  useMotionValueEvent(scrollYProgress, 'change', (p) =>
    setActive(Math.min(STEPS.length - 1, Math.floor(p * STEPS.length))),
  )

  return (
    <section id="how" className={styles.section}>
      <Reveal className={styles.sectionHead}>
        <p className={styles.kicker}>How it works</p>
        <h2>
          From conversation to <span className={styles.goldText}>committed work</span>
        </h2>
        <p>Five steps, and you can watch each one happen on the meeting page.</p>
      </Reveal>
      <div ref={listRef} className={styles.stepsWrap}>
        {/* The rail fills with gold as the steps scroll past. */}
        <div className={styles.stepsRail} aria-hidden="true">
          <motion.span style={{ scaleY: progress }} />
        </div>
        <ol className={styles.steps}>
          {STEPS.map((step, i) => (
            <li key={step.title} className={i <= active ? styles.stepDone : ''}>
              <span className={styles.stepNumber}>{i + 1}</span>
              <Reveal className={`${styles.glass} ${styles.stepCard}`}>
                <h3>{step.title}</h3>
                <p>{step.text}</p>
              </Reveal>
            </li>
          ))}
        </ol>
      </div>
    </section>
  )
}

// ---------------------------------------------------------------- demo

function Demo() {
  return (
    <section id="demo" className={styles.section}>
      <Reveal className={styles.sectionHead}>
        <p className={styles.kicker}>Watch it work</p>
        <h2>
          A four-line meeting, <span className={styles.goldText}>turned into work</span>
        </h2>
        <p>The same steps run on every meeting you hold or upload.</p>
      </Reveal>
      <Reveal>
        <MeetingDemo />
      </Reveal>
    </section>
  )
}

// ---------------------------------------------------------------- roles

const ROLES = [
  {
    name: 'CEO',
    points: [
      'Sees the meetings across the organization',
      'Manages users and the organization settings',
      'Reviews suggested tasks and reads the audit log',
    ],
  },
  {
    name: 'Managers',
    points: [
      'Schedule and host meetings, or upload recordings',
      'Approve, reject or reassign the suggested tasks',
      'Follow their team’s progress on a dashboard',
    ],
  },
  {
    name: 'Employees',
    points: [
      'Join the meetings they are invited to',
      'See the tasks given to them, with the moment they were agreed',
      'Move their tasks to in progress and done',
    ],
  },
  {
    name: 'HR',
    points: [
      'Hosts and reviews their own meetings like any manager',
      'Sees participation grouped by department',
      'Never sees individuals in that view',
    ],
  },
]

function Roles() {
  const [current, setCurrent] = useState(0)
  const role = ROLES[current]
  return (
    <section id="roles" className={styles.section}>
      <Reveal className={styles.sectionHead}>
        <p className={styles.kicker}>Built for every role</p>
        <h2>
          Everyone sees <span className={styles.goldText}>what they need</span>, and nothing more
        </h2>
      </Reveal>
      <Reveal className={styles.roles}>
        <div className={styles.roleTabs} role="tablist" aria-label="Roles">
          {ROLES.map((item, i) => (
            <button
              key={item.name}
              type="button"
              role="tab"
              aria-selected={i === current}
              className={styles.roleTab}
              onClick={() => setCurrent(i)}
            >
              {i === current && <motion.span layoutId="role-pill" className={styles.rolePill} />}
              <span className={styles.roleTabText}>{item.name}</span>
            </button>
          ))}
        </div>
        <div className={`${styles.glass} ${styles.rolePanel}`} role="tabpanel">
          <AnimatePresence mode="wait">
            <motion.ul
              key={role.name}
              initial={{ opacity: 0, x: 24 }}
              animate={{ opacity: 1, x: 0 }}
              exit={{ opacity: 0, x: -24 }}
              transition={{ duration: 0.35, ease: EASE }}
            >
              {role.points.map((point) => (
                <li key={point}>
                  <span className={styles.check} aria-hidden="true">
                    ✓
                  </span>
                  {point}
                </li>
              ))}
            </motion.ul>
          </AnimatePresence>
        </div>
      </Reveal>
    </section>
  )
}

// ---------------------------------------------------------------- trust

const TRUST: { icon: IconName; title: string; text: string }[] = [
  {
    icon: 'building',
    title: 'Your organization only',
    text: 'Every meeting, transcript and task belongs to one organization and is never shown to another.',
  },
  {
    icon: 'users',
    title: 'Access by role',
    text: 'The server checks each request against the user’s role. The platform owner never reads meeting content.',
  },
  {
    icon: 'review',
    title: 'People stay in charge',
    text: 'Suggested tasks wait for a reviewer. Owners are matched to real colleagues by clear rules, not guessed.',
  },
]

function Trust() {
  return (
    <section id="trust" className={styles.section}>
      <Reveal className={styles.sectionHead}>
        <p className={styles.kicker}>Security and trust</p>
        <h2>
          Private by design, <span className={styles.goldText}>reviewed by people</span>
        </h2>
      </Reveal>
      <div className={styles.trustGrid}>
        {TRUST.map((item, i) => (
          <Reveal key={item.title} delay={i * 0.12}>
            <div className={`${styles.glass} ${styles.trustCard}`}>
              <span className={styles.trustIcon}>
                <Icon name={item.icon} size={24} />
              </span>
              <h3>{item.title}</h3>
              <p>{item.text}</p>
            </div>
          </Reveal>
        ))}
      </div>
    </section>
  )
}

// ---------------------------------------------------------------- call to action

function CallToAction() {
  const boxRef = useRef<HTMLDivElement>(null)
  const { scrollYProgress } = useScroll({ target: boxRef, offset: ['start end', 'end start'] })
  // The glow behind the box drifts slowly as the page scrolls past.
  const glowX = useTransform(scrollYProgress, [0, 1], ['-20%', '20%'])

  return (
    <section className={styles.section}>
      <Reveal>
        <div ref={boxRef} className={styles.cta}>
          <motion.div className={styles.ctaGlow} style={{ x: glowX }} aria-hidden="true" />
          <h2>
            Make your next meeting <span className={styles.goldText}>count</span>
          </h2>
          <p>Ask for access for your organization. Once approved, your CEO account is ready.</p>
          <div className={styles.heroActions}>
            <Link to="/request-access" className={`${styles.btnGold} ${styles.btnLarge}`}>
              Request access <span aria-hidden="true">→</span>
            </Link>
            <Link to="/login" className={`${styles.btnGhost} ${styles.btnLarge}`}>
              Sign in
            </Link>
          </div>
        </div>
      </Reveal>
    </section>
  )
}

// ---------------------------------------------------------------- page

export default function LandingPage() {
  // A thin gold bar at the top that fills as the page is read.
  const { scrollYProgress } = useScroll()
  const progress = useSpring(scrollYProgress, { stiffness: 140, damping: 26 })

  return (
    <MotionConfig reducedMotion="user">
      <div className={styles.page}>
        <motion.div
          className={styles.progressBar}
          style={{ scaleX: progress }}
          aria-hidden="true"
        />
        <NavBar />
        <main>
          <Hero />
          <Marquee />
          <Features />
          <HowItWorks />
          <Demo />
          <Roles />
          <Trust />
          <CallToAction />
        </main>
        <footer className={styles.footer}>
          <span className={styles.navBrand}>
            <Logo size={22} />
            OMIS
          </span>
          <span>Organizational Meeting Intelligence System</span>
          <span>Final year project · Bahria University Islamabad</span>
        </footer>
      </div>
    </MotionConfig>
  )
}
