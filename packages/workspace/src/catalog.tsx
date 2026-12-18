import { BookOpen, Building2, MessagesSquare, Users } from 'lucide-react'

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
    description: 'Review student records and admission fees.',
  },
  LMS: {
    icon: BookOpen,
    tone: 'tone3',
    name: 'Learning',
    description: 'Explore courses, lessons and progress.',
  },
  HRMS: {
    icon: Users,
    tone: 'tone4',
    name: 'Human resources',
    description: 'Explore attendance, leave and staff services.',
  },
}
