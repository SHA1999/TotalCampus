// The school a family signed in to last on this device. Without storage they choose it each time.
const key = 'campus:family-school'
export function rememberedSchool() {
  try {
    return localStorage.getItem(key) ?? ''
  } catch {
    return ''
  }
}
export function rememberSchool(school: string) {
  try {
    localStorage.setItem(key, school)
  } catch {
    // Private windows may refuse to store anything.
  }
}
