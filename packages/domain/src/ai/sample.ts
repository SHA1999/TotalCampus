// Stands in for a provider in the demo and in tests. It hides one word of a lesson's own sentences, or writes
// plain placeholders when there is no lesson text.
export function sampleQuiz(count: number, topic: string, body: string, skip: number) {
  const words = (x: string) => [...new Set(x.match(/\p{L}{5,}/gu) ?? [])]
  const pool = words(body)
  const gaps = (body.match(/[^.!?\n]+[.!?]/g) ?? [])
    .map((x) => x.trim())
    .filter((x) => x.length > 25 && x.length < 260)
    .flatMap((sentence) => {
      const [answer] = words(sentence).sort((a, b) => b.length - a.length)
      const others = pool.filter((x) => x.toLowerCase() !== answer?.toLowerCase())
      if (!answer || others.length < 3) return []
      const start = sentence.length % others.length
      const wrong = [0, 1, 2].map((n) => others[(start + n) % others.length])
      return {
        question: `Which word completes this sentence? ${sentence.replace(answer, '_____')}`,
        options: [answer, ...wrong.map((x) => x.toLowerCase())],
        why: sentence,
        right: 0,
      }
    })
  const questions = [...gaps]
  for (let n = skip + 1; questions.length < count + skip; n++)
    questions.push({
      question: `Sample question ${n} about ${topic.slice(0, 200)}`,
      options: ['The right answer', 'A common mistake', 'A half-true answer', 'An unrelated fact'],
      why: 'This is sample text, not written by AI. Connect a provider in School settings.',
      right: 0,
    })
  return { questions }
}
