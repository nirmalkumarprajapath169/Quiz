function evaluateAnswer(selectedAnswer, correctAnswers, question, elapsedMs, speedBonus = true, negativeMarking = false) {
  const selected = [...new Set((Array.isArray(selectedAnswer) ? selectedAnswer : [selectedAnswer]).map(Number))].sort((a, b) => a - b);
  const expected = [...new Set(correctAnswers.map(Number))].sort((a, b) => a - b);
  const correct = selected.length === expected.length && selected.every((v, i) => v === expected[i]);
  if (!correct) return { correct: false, points: negativeMarking ? -Math.abs(question.negativeMarks || 0) : 0, selected };
  const duration = Math.max(1, question.timeLimit * 1000);
  const pace = Math.max(0, Math.min(1, 1 - Math.max(0, elapsedMs) / duration));
  const points = Math.round(question.marks * (speedBonus ? 0.5 + 0.5 * pace : 1));
  return { correct: true, points, selected };
}

module.exports = { evaluateAnswer };
