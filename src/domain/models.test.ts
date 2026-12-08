import { assert, test } from 'orca/testing'
import { applyQueuedModel, ModelQueue, safeModel, withModel } from './models'

const event = (workspaceId: string | null, agent: string) => ({ workspaceId, agent, command: agent })

test('a queued model reaches only the matching launch, once, within its window', () => {
  const queue = new ModelQueue(1000)
  queue.add('w1', 'claude', 'claude-opus-5-5', 0)
  queue.add('w1', 'codex', 'gpt-5-codex', 0)
  assert.equal(applyQueuedModel(queue, event('w2', 'claude'), 10), 'claude')
  assert.equal(applyQueuedModel(queue, event('w1', 'claude'), 10), 'claude --model claude-opus-5-5')
  assert.equal(applyQueuedModel(queue, event('w1', 'claude'), 20), 'claude')
  assert.equal(applyQueuedModel(queue, event('w1', 'codex'), 5000), 'codex')
})

test('release drops a model the hook never used', () => {
  const queue = new ModelQueue()
  const release = queue.add('w1', 'claude', 'claude-opus-5-5')
  release()
  assert.equal(queue.size, 0)
  assert.equal(queue.take('w1', 'claude'), null)
})

test('withModel keeps a model the command already names; safeModel refuses shell text', () => {
  assert.equal(withModel('claude --model opus', 'claude-opus-5-5'), 'claude --model opus')
  assert.equal(withModel('codex -m o3', 'gpt-5-codex'), 'codex -m o3')
  assert.equal(withModel('claude --verbose', 'claude-opus-5-5'), 'claude --verbose --model claude-opus-5-5')
  assert.equal(safeModel('claude-opus-5-5'), 'claude-opus-5-5')
  assert.equal(safeModel('x; rm -rf ~'), '')
  assert.equal(safeModel(undefined), '')
})
