import {
  Atom,
  BookOpen,
  Calculator,
  Dumbbell,
  FlaskConical,
  Globe,
  Landmark,
  Languages,
  Leaf,
  Monitor,
  Music,
  Palette,
  type LucideIcon,
} from 'lucide-react'

const icons: [RegExp, LucideIcon][] = [
  [/math|algebra|geometry|arithmetic/i, Calculator],
  [/physics/i, Atom],
  [/biology|environment|evs|nature/i, Leaf],
  [/science|chemistry/i, FlaskConical],
  [/computer|coding|information|robot/i, Monitor],
  [/history|civics|politic|economics|commerce|business/i, Landmark],
  [/geography|social|world|general knowledge/i, Globe],
  [/art|craft|drawing/i, Palette],
  [/music|dance/i, Music],
  [/physical|sport|yoga|games/i, Dumbbell],
  [/hindi|sanskrit|telugu|tamil|kannada|marathi|bengali|urdu|french|german|language/i, Languages],
]

// The coloured top of a subject card. One subject always gets the same colour.
export function SubjectCover({ subject }: { subject: string }) {
  const at = icons.findIndex(([name]) => name.test(subject))
  const Icon = icons[at]?.[1] ?? BookOpen
  return (
    <span className="lms-cover-art" data-look={(at + 2) % 4} aria-hidden>
      <Icon size={30} strokeWidth={1.8} />
    </span>
  )
}
