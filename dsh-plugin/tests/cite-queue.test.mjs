/**
 * [261207-6jwc4v] cite-queue 的单元测试。
 *
 * 运行：node --test dsh-plugin/tests/cite-queue.test.mjs
 */
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { CiteQueue, parseCiteParams } from '../dist/cite-queue.js';

test('parseCiteParams 接受合法负载', () => {
  const parsed = parseCiteParams({
    project: 'C:/p',
    paths: [
      { path: 'C:/p/a.ts', kind: 'file' },
      { path: 'C:/p/src', kind: 'directory' },
    ],
  });
  assert.ok(parsed);
  assert.equal(parsed.project, 'C:/p');
  assert.deepEqual(parsed.entries, [
    { path: 'C:/p/a.ts', kind: 'file' },
    { path: 'C:/p/src', kind: 'directory' },
  ]);
});

test('parseCiteParams 拒绝畸形负载', () => {
  assert.equal(parseCiteParams(null), undefined);
  assert.equal(parseCiteParams({}), undefined);
  assert.equal(parseCiteParams({ project: 'C:/p' }), undefined);
  assert.equal(parseCiteParams({ project: 'C:/p', paths: [] }), undefined);
  // 路径不是字符串的项被跳过；全都无效时整体拒绝
  assert.equal(parseCiteParams({ project: 'C:/p', paths: [{ path: 42 }] }), undefined);
});

test('parseCiteParams 把未知 kind 归为 file', () => {
  const parsed = parseCiteParams({ project: 'C:/p', paths: [{ path: 'C:/p/a.ts', kind: 'weird' }] });
  assert.equal(parsed.entries[0].kind, 'file');
});

test('drain 取走即清空（引用是一次性动作）', () => {
  const queue = new CiteQueue();
  queue.push({ project: 'C:/p', entries: [{ path: 'C:/p/a.ts', kind: 'file' }], at: Date.now() });
  assert.equal(queue.size, 1);
  assert.equal(queue.drain().length, 1);
  assert.equal(queue.size, 0, '取走后不应残留，否则会插入重复 chip');
  assert.equal(queue.drain().length, 0);
});

test('drain 丢弃过期项', () => {
  const queue = new CiteQueue();
  const now = Date.now();
  queue.push({ project: 'C:/p', entries: [{ path: 'C:/p/old.ts', kind: 'file' }], at: now - 60_000 });
  queue.push({ project: 'C:/p', entries: [{ path: 'C:/p/new.ts', kind: 'file' }], at: now });
  const drained = queue.drain(now);
  assert.equal(drained.length, 1);
  assert.equal(drained[0].entries[0].path, 'C:/p/new.ts');
});

test('空 entries 不入队', () => {
  const queue = new CiteQueue();
  queue.push({ project: 'C:/p', entries: [], at: Date.now() });
  assert.equal(queue.size, 0);
});

test('队列有上限，防止异常灌爆', () => {
  const queue = new CiteQueue();
  for (let i = 0; i < 200; i++) {
    queue.push({ project: 'C:/p', entries: [{ path: 'C:/p/f' + i, kind: 'file' }], at: Date.now() });
  }
  assert.ok(queue.size <= 64, 'queue should be capped, got ' + queue.size);
});
