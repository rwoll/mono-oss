// What the agent reads: the user's words, and exactly where each note points.
import { after, needsAnswer, where, type Answer, type Feedback, type Question, type Review, type Target } from './model.ts'
import { questionsOf } from './store.ts'

function answerText(question: Question, answer: Answer | undefined): { answer: string; skipped: boolean } {
  const choice = answer?.choice === undefined ? undefined : question.options[answer.choice]?.text
  const said = [choice, answer?.text].filter(Boolean).join('. ')
  if (said) return { answer: said, skipped: false }
  const suggestion = question.suggested === undefined ? undefined : question.options[question.suggested]?.text
  return { answer: suggestion ? `Skipped, so go with your suggestion: ${suggestion}` : 'Skipped.', skipped: true }
}

/** The last round that was sent. `before` is the answers the user had already given earlier. */
export function feedback(review: Review, before: Record<string, Answer> = {}): Feedback {
  return {
    review: review.id,
    title: review.title,
    round: review.round,
    result: review.status === 'approved' ? 'approved' : 'changes',
    items: review.items.map(item => ({
      name: item.name,
      location: item.location,
      answers: questionsOf(item)
        // Only what's new: a question skipped in an earlier round stays skipped.
        .filter(question => !review.asked?.includes(question.id) || JSON.stringify(before[question.id]) !== JSON.stringify(review.answers[question.id]))
        .map(question => ({ question: question.text, ...answerText(question, review.answers[question.id]) })),
      notes: review.notes
        .filter(note => note.item === item.id && needsAnswer(note))
        .map(note => ({ id: note.id, where: [where(note.target), after(note.target)].filter(Boolean).join(', '), target: note.target, text: note.messages.at(-1)?.text ?? '', earlier: note.messages.slice(0, -1) })),
    })),
  }
}

const indent = (text: string, by: string): string => text.split('\n').join(`\n${by}`)

function details(target: Target): string[] {
  switch (target.type) {
    case 'text':
      return target.line ? [target.line === target.end ? `Line ${target.line}` : `Lines ${target.line}-${target.end}`] : []
    case 'element':
      return [`Element: ${target.selector}`, ...(target.html ? [`HTML: ${target.html.replace(/\s+/g, ' ')}`] : []), `Page: ${target.path || '/'} at ${target.width}px wide`]
    case 'area':
      return [target.w && target.h ? `Pixels: x ${target.x}, y ${target.y}, ${target.w} x ${target.h}, of ${target.of.join(' x ')}` : `Pixel: x ${target.x}, y ${target.y}, of ${target.of.join(' x ')}`]
    case 'all':
      return []
  }
}

export function format(result: Feedback): string {
  const count = result.items.reduce((sum, item) => sum + item.notes.length, 0)
  const lines = [`${result.title}, round ${result.round}: ${result.result === 'approved' ? 'approved' : count ? `${count} ${count === 1 ? 'note' : 'notes'} to act on` : 'answers only, not approved yet'}`, `Review: ${result.review}`]
  for (const item of result.items) {
    if (!item.notes.length && !item.answers.length) continue
    lines.push('', item.name)
    for (const { question, answer } of item.answers) lines.push(`  Q: ${question}`, `     ${indent(answer, '     ')}`)
    for (const note of item.notes) {
      lines.push(`  ${note.id}. ${note.where}`)
      for (const message of note.earlier) lines.push(`     ${message.from === 'user' ? 'User said' : message.done ? 'You did it' : "You didn't do it"}: ${indent(message.text, '       ')}`)
      lines.push(`     User says: ${indent(note.text, '       ')}`, ...details(note.target).map(line => `     ${line}`))
    }
  }
  if (count) {
    lines.push('', 'Make the changes, then answer every note:', '  feedback reply <number> --done "What you changed."', '  feedback reply <number> --not-changed "Why not."', 'Then ask again: feedback ask --again')
  } else if (result.result === 'changes') {
    lines.push('', 'Act on the answers, then ask again: feedback ask --again')
  }
  return lines.join('\n')
}
