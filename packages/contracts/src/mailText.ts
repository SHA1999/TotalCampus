// Splits an email into what the person wrote and the earlier email that their mail app copied below it.
export type MailPart = { quoted: boolean; text: string }

const clock = /\b\d{1,2}[:.]\d{2}\b|\b(19|20)\d{2}\b/
const blank = (line: string) => !line.trim()
const isQuote = (line: string) => /^\s?>/.test(line)
const headerLine = /^\s*\*?(From|Sent|Date|To|Cc|Subject)\s*:\*?/i

// Where the line that introduces a quote starts, when it ends just above `end`:
// "On Sat, 26 Dec 2026 at 2:13 PM, School <a@b.c> wrote:", in any language and over up to four lines.
function introduction(lines: string[], end: number) {
  let last = end - 1
  while (last >= 0 && blank(lines[last])) last--
  if (last < 0 || !/:\s*$/.test(lines[last])) return end
  for (let i = last; i >= 0 && i > last - 4 && !blank(lines[i]); i--) {
    const text = lines.slice(i, last + 1).join(' ')
    if (clock.test(text)) {
      // The wrapped English form starts at "On", which may be a line above the date.
      if (!/^\s*On\b/.test(lines[i]) && /^\s*On\b/.test(lines[i - 1] ?? '') && i - 1 > last - 4)
        return i - 1
      return i
    }
  }
  return end
}

// Where a copy without ">" marks starts: Outlook, Samsung Mail, and some phone apps. Nothing in it can
// be told apart from the reply, so it runs to the end.
function copyStart(lines: string[]) {
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]
    if (/^\s*-{2,}\s*original message\s*-{2,}\s*$/i.test(line)) return i
    if (/^\s*\*?(From|Sent)\s*:/i.test(line)) {
      const near = lines.slice(i, i + 8).filter((l) => headerLine.test(l))
      const kinds = new Set(
        near.map((l) =>
          l
            .replace(/[^a-z:]/gi, '')
            .split(':')[0]
            .toLowerCase(),
        ),
      )
      if (kinds.size >= 3 && kinds.has('from')) {
        let start = i
        while (start > 0 && blank(lines[start - 1])) start--
        return start > 0 && /^\s*_{5,}\s*$/.test(lines[start - 1]) ? start - 1 : i
      }
    }
    if (/^\s*On\b/.test(line)) {
      for (let end = i; end < Math.min(lines.length, i + 4) && !blank(lines[end]); end++) {
        if (!/\bwrote:\s*$/.test(lines[end])) continue
        const text = lines.slice(i, end + 1).join(' ')
        const next = lines.slice(end + 1).find((l) => !blank(l))
        if (clock.test(text) && next !== undefined && !isQuote(next)) return i
        break
      }
    }
  }
  return -1
}

export function mailParts(body: string, subject = ''): MailPart[] {
  const whole = [{ quoted: false, text: body }]
  // A forwarded email is what the person wanted to show.
  if (/^\s*(fwd?|wg|tr)\s*:/i.test(subject) || /^\s*-+ ?forwarded message ?-+/im.test(body))
    return whole
  const lines = body.replace(/\r\n?/g, '\n').split('\n')
  const quoted = lines.map(() => false)

  for (let i = 0; i < lines.length; i++) {
    if (!isQuote(lines[i])) continue
    let end = i
    // Blank lines inside a quote belong to it.
    for (let j = i; j < lines.length && (isQuote(lines[j]) || blank(lines[j])); j++)
      if (isQuote(lines[j])) end = j
    const start = introduction(lines, i)
    // One line that starts with ">" and has no introduction may be the person's own.
    if (start < i || end > i || quoted.includes(true)) quoted.fill(true, start, end + 1)
    i = end
  }

  const copy = copyStart(lines)
  if (copy >= 0) {
    const above = lines.filter((l, i) => i < copy && !quoted[i]).join('\n')
    // "Please see my answers below": they are inside the copy, so it stays in view.
    if (!/\b(below|in-?line|in red|in blue)\b/i.test(above)) quoted.fill(true, copy)
  }

  const parts: MailPart[] = []
  let from = 0
  for (let i = 1; i <= lines.length; i++) {
    if (i < lines.length && (quoted[i] === quoted[from] || blank(lines[i]))) continue
    const text = lines
      .slice(from, i)
      .join('\n')
      .replace(/^\s*\n/, '')
      .trimEnd()
    if (text.trim()) parts.push({ quoted: quoted[from], text })
    from = i
  }
  // A reply with nothing of its own is shown as it came.
  return parts.some((p) => !p.quoted) ? parts : whole
}

// Only what the person wrote.
export const mailWords = (body: string, subject = '') =>
  mailParts(body, subject)
    .filter((p) => !p.quoted)
    .map((p) => p.text)
    .join('\n\n')
