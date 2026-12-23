import type { Ref } from 'react';
import { highlight } from '../../format';
import { useText } from '../../i18n/locale';
import { formatMessageTime, toIso } from '../../lib/datetime';
import { Avatar } from '../ui/Avatar';
import { IconMedia } from '../ui/icons';
import './message-bubble.css';

const en = { hasMedia: 'has media' };
const ru: typeof en = { hasMedia: 'с медиа' };
const bubbleText = { en, ru };

export interface MessageBubbleProps {
  /** Source name; the monogram is drawn from it. */
  name: string;
  text: string;
  /** The words that matched; highlighted in the text. */
  terms: string[];
  /** Publication time, unix seconds. */
  timestamp: number;
  hasMedia: boolean;
  /** The text paragraph; used to tell whether a selection was made inside the message. */
  textRef?: Ref<HTMLParagraphElement>;
}

/** A post as a chat message: a bubble with a tail pointing at the source monogram. */
export function MessageBubble({
  name,
  text,
  terms,
  timestamp,
  hasMedia,
  textRef,
}: MessageBubbleProps): JSX.Element {
  const t = useText(bubbleText);

  return (
    <div className="message-bubble">
      <Avatar name={name} />
      <div className="message-bubble__body">
        <p className="message-bubble__text" ref={textRef}>
          {highlight(text, terms).map((part, index) =>
            part.hit ? <mark key={index}>{part.text}</mark> : <span key={index}>{part.text}</span>,
          )}
        </p>
        <div className="message-bubble__foot">
          {hasMedia && (
            <>
              <IconMedia />
              <span>{t.hasMedia}</span>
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
