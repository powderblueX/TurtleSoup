import type { SoupView } from '@turtlesoup/shared';
import { difficultyDots } from '../utils';

export default function SoupCard({ soup, isHost }: { soup: SoupView; isHost: boolean }) {
  return (
    <section className="panel soup-card">
      <div className="soup-meta">
        <span className="tag">汤面</span>
        <span className="diff" title={`难度 ${soup.difficulty}`}>
          {difficultyDots(soup.difficulty)}
        </span>
      </div>
      <h1 className="soup-title">{soup.title}</h1>
      <p className="soup-surface">{soup.surface}</p>
      {isHost && soup.base ? (
        <details className="host-base">
          <summary>查看汤底（仅主持人可见）</summary>
          <p>{soup.base}</p>
        </details>
      ) : null}
    </section>
  );
}
