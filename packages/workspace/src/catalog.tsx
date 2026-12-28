import { BookOpen, ChartNoAxesColumn, Building2, House, MessagesSquare, Users } from 'lucide-react'

export const catalog = {
  CRM: {
    icon: MessagesSquare,
    tone: 'tone1',
    name: 'Leads & relationships',
    description: 'Manage enquiries, messages and follow-ups.',
    limitedDescription: 'Review tasks assigned to you.',
    limitedLabel: 'My tasks',
  },
  ERP: {
    icon: Building2,
    tone: 'tone2',
    name: 'School operations',
    description: 'Manage students, fees, accounts and daily school work.',
  },
  LMS: {
    icon: BookOpen,
    tone: 'tone3',
    name: 'Learning',
    description: 'See lectures, lessons and classwork.',
  },
  HRMS: {
    icon: Users,
    tone: 'tone4',
    name: 'Human resources',
    description: 'Manage staff, attendance, leave and payroll.',
  },
  Portal: {
    icon: House,
    tone: 'tone1',
    name: 'Family portal',
    description: 'See attendance, timetable, results and fees.',
    limitedDescription: 'See attendance, timetable, results and fees.',
    limitedLabel: 'For parents and students',
  },
  Platform: {
    icon: ChartNoAxesColumn,
    tone: 'tone2',
    name: 'Owner portal',
    description: 'Look after every school on CampusWeave.',
  },
}
