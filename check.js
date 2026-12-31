// Runs saved tests from the command line or CI:  node check.js tests.json prompt.txt
// Exits with 1 if any saved failure has come back.
import { readFile } from 'node:fs/promises'
import { handle } from './lib/api.js'
import { createModel, settingsFrom } from './lib/model.js'

const RUNS = 3
const [testsFile, promptFile] = process.argv.slice(2)
if (!promptFile) {
  console.error('Use: node check.js tests.json prompt.txt')
  process.exit(2)
}
const tests = JSON.parse(await readFile(testsFile, 'utf8'))
const prompt = await readFile(promptFile, 'utf8')
const model = createModel(settingsFrom(process.env))

let failed = 0
for (const saved of tests) {
  const runs = await Promise.all(Array.from({ length: RUNS }, () => handle('run', { ...saved, prompt }, model)))
  const bad = runs.filter((run) => !run.pass)
  if (bad.length) failed += 1
  console.log(`${bad.length ? 'FAIL' : 'ok  '} ${RUNS - bad.length}/${RUNS}  ${saved.complaint}`)
  bad.forEach((run) => console.log(`       "${run.reply}"  ${run.why}`))
}
process.exit(failed ? 1 : 0)
