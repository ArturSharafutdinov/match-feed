import { highlight } from '../../format';
import { formatMessageTime, toIso } from '../../lib/datetime';
import { Avatar } from '../ui/Avatar';
import { IconMedia } from '../ui/icons';
import './message-bubble.css';

export interface MessageBubbleProps {
  /** Название источника: из него рисуется монограмма. */
  name: string;
  text: string;
  /** Слова, которые сработали: в тексте они подсвечены. */
  terms: string[];
  /** Время публикации, unix-секунды. */
  timestamp: number;
  hasMedia: boolean;
}

/** Пост как сообщение в чате: пузырь с «хвостиком» у монограммы источника. */
export function MessageBubble({ name, text, terms, timestamp, hasMedia }: MessageBubbleProps): JSX.Element {
  return (
    <div className="message-bubble">
      <Avatar name={name} />
      <div className="message-bubble__body">
        <p className="message-bubble__text">
          {highlight(text, terms).map((part, index) =>
            part.hit ? <mark key={index}>{part.text}</mark> : <span key={index}>{part.text}</span>,
          )}
        </p>
        <div className="message-bubble__foot">
          {hasMedia && (
            <>
              <IconMedia />
              <span>с медиа</span>
            </>
          )}
          <time className="num" dateTime={toIso(timestamp)}>
            {formatMessageTime(timestamp)}
          </time>
        </div>
      </div>
    </div>
  );
}
