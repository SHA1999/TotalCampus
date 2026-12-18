'use client'
import { AppHome } from '@campus/workspace/AppHome'

export default function Page() {
  const samples: [string, string][] = [
    ['Fractions and decimals', '6 lessons'],
    ['Introduction to science', '4 lessons'],
  ]
  return <AppHome app="LMS" title="Learning" samples={samples}></AppHome>
}
