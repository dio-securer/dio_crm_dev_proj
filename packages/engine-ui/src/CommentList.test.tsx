// F15-2: the comment section of a record's detail screen: the list oldest first, who may hide which, the input, and
// the read-only record (F15-3) that hides edit and delete but keeps comments.
import { describe, expect, it, vi } from 'vitest';
import { CommentList, showComments } from './CommentList';
import { DetailView } from './DetailView';
import type { CommentItem } from './types';
import { uiModel } from './testing/fixtures';
import { all, html } from './testing/render';

const account = { ...uiModel('account'), comments: { enabled: true as const } };
const item = (id: string, more: Partial<CommentItem> = {}): CommentItem =>
  ({ id, body: `note ${id}`, createdAt: '2026-12-10T08:01:00.000Z', createdBy: 'u1', canDelete: true, ...more });
const page = { enabled: true, canAdd: true, max: 2000, items: [item('1'), item('2', { createdBy: 'u2', canDelete: false })] };
const handlers = { onDraft: vi.fn(), onAdd: vi.fn(), onAsk: vi.fn(), onCancel: vi.fn(), onDelete: vi.fn() };

describe('record comments on the detail screen (F15-2)', () => {
  it('shows only when the host can list comments and the object takes them', () => {
    expect(showComments({}, account)).toBe(false);
    expect(showComments({ comments: async () => page }, uiModel('account'))).toBe(false);
    expect(showComments({ comments: async () => page }, account)).toBe(true);
  });

  it('lists writer, time and text, delete only where allowed, and the input', () => {
    const markup = html(<CommentList model={account} page={page} draft="" {...handlers} />);
    expect(all(markup, /data-comment="(\d+)"/g)).toEqual(['1', '2']);
    expect(markup).toContain('note 2');
    expect(markup).toContain('2026-12-10 08:01');
    expect(all(markup, /data-comment-delete="(\d+)"/g)).toEqual(['1']);
    expect(markup).toContain('data-comment-input');
    expect(markup).toMatch(/data-comment-add="true" disabled=""/);
  });

  it('enables posting once something is written, hides the input when adding is not allowed, asks before hiding', () => {
    expect(html(<CommentList model={account} page={page} draft="hello" {...handlers} />)).not.toMatch(/data-comment-add="true" disabled=""/);
    expect(html(<CommentList model={account} page={{ ...page, canAdd: false }} draft="" {...handlers} />)).not.toContain('data-comment-input');
    expect(html(<CommentList model={account} page={page} draft="" confirm="1" {...handlers} />)).toContain('data-comment-confirm="1"');
    expect(html(<CommentList model={account} page={{ ...page, items: [] }} draft="" {...handlers} />)).toContain('engine-empty');
  });
});
