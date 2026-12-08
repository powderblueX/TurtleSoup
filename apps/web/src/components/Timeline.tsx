import { useEffect, useRef } from 'react';
import type { GuessView, QuestionView } from '@turtlesoup/shared';
import { avatarTone, formatClock } from '../utils';

type Item = ({ kind: 'q' } & QuestionView) | ({ kind: 'g' } & GuessView);

const ANSWER_TEXT = { yes: '是', no: '否', irrelevant: '无关' } as const;
const VERDICT_TEXT = { correct: '猜中', close: '接近', wrong: '错误' } as const;

interface TimelineProps {
  questions: QuestionView[];
  guesses: GuessView[];
  emptyText?: string;
}

export default function Timeline({ questions, guesses, emptyText }: TimelineProps) {
  const items: Item[] = [
    ...questions.map((q) => ({ kind: 'q' as const, ...q })),
    ...guesses.map((g) => ({ kind: 'g' as const, ...g })),
  ].sort((a, b) => a.createdAt - b.createdAt);

  const scroller = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const el = scroller.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [items.length]);

  if (items.length === 0) {
    return (
      <div className="timeline-empty">
        {emptyText ?? '还没有人开口。第一个问题，往往最接近真相。'}
      </div>
    );
  }

  return (
    <div className="timeline" ref={scroller}>
      {items.map((item) =>
        item.kind === 'q' ? (
          <div
            key={`q-${item.id}`}
            className={`feed-item feed-q${item.answer === null ? ' pending' : ''}`}
          >
            <div className={`avatar tone-${avatarTone(item.playerId)}`}>
              {item.nickname.slice(0, 1)}
            </div>
            <div className="feed-body">
              <div className="feed-head">
                <b>{item.nickname}</b>
                <span className="feed-kind">提问</span>
                <span className="feed-time">{formatClock(item.createdAt)}</span>
              </div>
              <p className="feed-text">{item.text}</p>
            </div>
            <span className={`badge ${item.answer ?? 'pending'}`}>
              {item.answer ? ANSWER_TEXT[item.answer] : '待回答'}
            </span>
          </div>
        ) : (
          <div
            key={`g-${item.id}`}
            className={`feed-item feed-g${item.verdict === null ? ' pending' : ''}`}
          >
            <div className={`avatar tone-${avatarTone(item.playerId)}`}>
              {item.nickname.slice(0, 1)}
            </div>
            <div className="feed-body">
              <div className="feed-head">
                <b>{item.nickname}</b>
                <span className="feed-kind">猜底</span>
                <span className="feed-time">{formatClock(item.createdAt)}</span>
              </div>
              <p className="feed-text">{item.text}</p>
            </div>
            <span className={`badge ${item.verdict ?? 'pending'}`}>
              {item.verdict ? VERDICT_TEXT[item.verdict] : '待判定'}
            </span>
          </div>
        )
      )}
    </div>
  );
}
