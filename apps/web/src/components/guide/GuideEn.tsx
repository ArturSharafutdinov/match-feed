import { StatusPill } from '../ui/StatusPill';
import type { GuideContent } from './content';

const sections = {
  start: 'Three steps to start',
  keywords: 'How keywords work',
  notify: 'Notifications',
  pause: 'Pause instead of deleting',
  sets: 'Shared source sets',
  share: 'Sharing a subscription',
  services: 'Feeding data to a service',
  dups: 'Duplicates',
  nothing: 'If nothing is found',
  account: 'Signing in and language',
};

function Body(): JSX.Element {
  return (
    <>
      <h2 id="guide-start">{sections.start}</h2>

      <ol className="guide__steps">
        <li>
          <div>
            <h3>Create a subscription</h3>
            <p>
              A subscription is one topic you watch, with its own list of sources, its own keywords
              and its own feed. For example, “Game consoles”, “Flats for rent” or “AI news”. Use the{' '}
              <b>“New subscription”</b> button at the top of the left column.
            </p>
            <p className="guide__note">
              Keep topics in separate subscriptions, because keywords and notifications are set for
              a whole subscription. A flea market needs instant notifications, news needs a digest
              once an hour.
            </p>
          </div>
        </li>
        <li>
          <div>
            <h3>Add sources</h3>
            <p>
              Open the <b>Sources</b> tab and paste a link like <code>t.me/group_name</code> or just{' '}
              <code>@group_name</code>.
            </p>
            <p>
              Only <b>public</b> groups and channels with open history work. If a source gets the{' '}
              <StatusPill status="needs_join" /> status, it can’t be read without joining: join the
              group yourself with your account.
            </p>
            <p className="guide__note">
              One source can serve several subscriptions: Telegram is polled once, and the findings
              are sorted by each subscription’s rules. If several subscriptions need the same list
              of groups, put them in a <b>source set</b> and attach it as a whole: add a group to
              the set and it appears everywhere.
            </p>
          </div>
        </li>
        <li>
          <div>
            <h3>Set keywords</h3>
            <p>This is what matters most, and where mistakes come easiest. Details below.</p>
            <p className="guide__note">
              Set keywords <b>before</b> adding sources. Without them a subscription is set to “take
              everything”, and the first source you add pours its last 50 messages into the feed.
              The app warns you and asks for confirmation.
            </p>
          </div>
        </li>
      </ol>

      <h2 id="guide-keywords">{sections.keywords}</h2>
      <p>There are three lists. A message is checked against them in this order:</p>

      <table className="guide__table">
        <thead>
          <tr>
            <th scope="col">List</th>
            <th scope="col">Rule</th>
            <th scope="col">Use it to</th>
          </tr>
        </thead>
        <tbody>
          <tr>
            <th scope="row">Stop words</th>
            <td data-label="Rule">Any hit drops the message at once</td>
            <td data-label="Use it to">
              Cut off what you surely don’t want: <code>wanted</code>, <code>swap</code>,{' '}
              <code>sponsored</code>
            </td>
          </tr>
          <tr>
            <th scope="row">Required</th>
            <td data-label="Rule">
              <b>All</b> of them must appear
            </td>
            <td data-label="Use it to">
              Narrow the topic: <code>apple</code> and <code>chip</code> in one post
            </td>
          </tr>
          <tr>
            <th scope="row">Any of</th>
            <td data-label="Rule">One hit is enough</td>
            <td data-label="Use it to">
              The main list: <code>PS5</code>, <code>Xbox</code>, <code>Steam Deck</code>
            </td>
          </tr>
        </tbody>
      </table>

      <p>
        <b>An empty “any of” list lets everything through.</b> That is not a mistake but the way to
        follow a whole channel: add a source without a single keyword, and all its posts land in the
        feed. Stop words still work as a noise filter.
      </p>

      <h3>How words are compared</h3>
      <ul>
        <li>
          Case doesn’t matter: <code>PlayStation</code> and <code>playstation</code> are the same.
        </li>
        <li>
          In Russian text, <code>ё</code> and <code>е</code> are treated as the same letter.
        </li>
        <li>
          Punctuation, hyphens and emoji count as spaces. So <code>playstation 5</code> finds{' '}
          <code>PlayStation-5</code> in a text.
        </li>
        <li>
          Only <b>whole</b> words match. <code>disc</code> won’t find “discount”, and that is good.
        </li>
        <li>
          <b>But word forms are not guessed.</b> <code>disc</code> won’t find “discs”, and{' '}
          <code>console</code> won’t find “consoles”. Add the forms you need as separate words.
        </li>
        <li>
          Several words make an exact phrase. <code>ghost of</code> finds “Ghost of Tsushima”, but
          not a message where “ghost” and “of” are apart.
        </li>
      </ul>

      <p className="guide__note">
        There is deliberately no stemming: automatic inflection gives too many false matches,
        especially in Russian. Adding two or three forms by hand is simpler, and you know exactly
        what is searched for.
      </p>

      <h3>A common mistake: a word that is too broad</h3>
      <p>
        The classic example is <code>disc</code> in a subscription about consoles. It dutifully
        catches brake discs, hard discs and wheel discs.
      </p>
      <p>Fix it like this, most useful first:</p>
      <ul>
        <li>
          <b>Make the word more precise.</b> Instead of <code>disc</code>, list game titles and{' '}
          <code>PS5</code>, <code>PS4</code>. A precise word always beats a broad one with a list of
          exceptions.
        </li>
        <li>
          <b>Add stop words</b> for the particular junk: <code>brake</code>, <code>hard</code>,{' '}
          <code>ssd</code>, <code>wheel</code>.
        </li>
        <li>
          <b>Remove needless sources.</b> A car parts market simply doesn’t belong in a subscription
          about consoles.
        </li>
      </ul>
      <p className="guide__note">
        Required words won’t help here: they are required in <b>every</b> message. With{' '}
        <code>playstation</code> as a required word you would drop the ads that only say “PS5”.
      </p>

      <h3>Adding a word straight from a message</h3>
      <p>
        Select a word or phrase in a message in the feed: a popup with <b>“Required”</b>,{' '}
        <b>“Any of”</b> and <b>“Stop word”</b> buttons appears above the selection. The word joins
        the shared keywords of this subscription and works for all its sources. If the selection
        cuts a word in half, it is stretched to the word boundaries.
      </p>
      <p className="guide__note">
        A word applies to messages that arrive after you add it: those already in the feed stay.
        Made a mistake? Press “Undo” in the popup or delete the word on the “Keywords” tab.
      </p>

      <h3>Adding many words at once</h3>
      <p>
        On the <b>Keywords</b> tab press <b>“Add a list”</b> and paste words into the fields you
        need: required, “any of” and stop words. Separate them with new lines, commas or semicolons.
        Under each field you see how many words will be added, which are already there and which
        won’t do. Words that differ only in case, “ё” versus “е” or punctuation count as the same:
        “Vue.js” and “vue js”.
      </p>
      <p className="guide__note">
        You can add up to 300 words at a time. They apply to the whole subscription, like words
        added from a message. If a word is both among the stop words and the wanted ones, the dialog
        warns you: such messages would never arrive.
      </p>

      <h3>Keywords for a single source</h3>
      <p>
        On the <b>Keywords</b> tab every source has its own collapsible block. By default its words
        are <b>added</b> to the shared ones.
      </p>
      <p>
        The <b>“Own keywords only”</b> checkbox on the “Sources” tab changes that: the shared “any
        of” list no longer applies to that source, only its own words do. Handy when a subscription
        has one unusual channel.
      </p>
      <p className="guide__note">
        Required and stop words are always added, even with the box checked: they are limits, and
        turning them off per source would be surprising.
      </p>

      <h3>Test without waiting for new messages</h3>
      <p>
        Every source on the “Sources” tab has a <b>“Test on the last 50”</b> button. It runs your
        words over the latest messages and shows what would have matched, saving nothing to the
        feed. It is the best way to tune keywords: change, press, look.
      </p>

      <h2 id="guide-notify">{sections.notify}</h2>
      <p>
        The <b>Settings</b> tab, “Notifications” field:
      </p>
      <ul>
        <li>
          <b>Instant</b>: every match as a separate message. For ads where minutes count.
        </li>
        <li>
          <b>Digest</b>: matches pile up and arrive together every N minutes. For news channels.
        </li>
        <li>
          <b>Silent</b>: nothing arrives in Telegram, everything just collects in the feed. This is
          how you switch off messages for a subscription: the feed and the archive work as usual.
          When you go back to “Instant” or “Digest”, what piled up is not sent to Telegram, only new
          matches.
        </li>
      </ul>
      <p>
        <b>Quiet hours</b> are a window when nothing pops up; what piled up arrives with the first
        notification after it ends.
      </p>
      <p>
        In the bot every match has a <b>“Mark as read”</b> button that does the same as in the app.
        The message collapses into a line with a link, and “Mark as unread” reverts it. A digest
        arrives as a separate message per match.
      </p>
      <p className="guide__note">
        If a subscription produces more than 50 matches an hour, the service switches it to a digest
        itself and shows a warning. It is a sign of words that are too broad: revisit the section
        above.
      </p>

      <h2 id="guide-pause">{sections.pause}</h2>
      <p>
        Is a topic no longer relevant but may be needed later? Use the switch at the top of the
        subscription page. Polling stops, while the sources, keywords and everything found stay. In
        the list on the left such a subscription moves down, marked “paused”.
      </p>
      <p>
        You can do the same from the bot without opening the app: the <b>“📋 Subscriptions”</b>{' '}
        button below the chat (or the <code>/subscriptions</code> command) lists all your
        subscriptions, marked “Active” or “Inactive”, each with a “Turn off” or “Turn on” button.
        Shared subscriptions where you are a member are listed too: turning one off there affects
        only you. If its owner stopped a subscription, it has no button.
      </p>
      <p>
        When turned back on, a subscription continues <b>from now</b>: what was posted during the
        pause is not fetched. That is by design: month-old ads are no use anyway.
      </p>

      <h2 id="guide-sets">{sections.sets}</h2>
      <p>
        You can <b>share</b> a source set with the “shared” switch in the “Source sets” section.
        Other members see a shared set and can attach it to their subscriptions.
      </p>
      <p>
        Only the author changes what is in it, and the changes reach everyone automatically: add a
        market to the set, and it appears for everybody who attached it. Keywords, matches and the
        subscriptions themselves stay private: only the list of channels is shared.
      </p>
      <p className="guide__note">
        Stopping sharing doesn’t take away sources already attached: they stay in other people’s
        subscriptions as if added by hand, they just no longer follow the set.
      </p>

      <h2 id="guide-share">{sections.share}</h2>
      <p>
        If someone else wants to use a subscription you run, add them as a member: the{' '}
        <b>Settings</b> tab, “Members” section. Pick a person from those who have signed in to the
        app, and the subscription appears in their sidebar under “Shared with me”.
      </p>
      <p>A member gets the subscription like their own, but read-only. A member:</p>
      <ul>
        <li>
          <b>sees</b> the feed, sources, attached sets and keywords, so it is clear why a match came
          up;
        </li>
        <li>
          <b>cannot</b> change sources, words, the name, polling or retention: that stays with the
          owner;
        </li>
        <li>
          <b>sets</b> only what concerns them: the notification mode, quiet hours, digest interval
          and “mute for me”. It all reaches their Telegram and doesn’t affect the owner or other
          members.
        </li>
      </ul>
      <p>
        Everyone has their own read marks: a message you mark as read stays new for the owner. What
        piled up before a member joined doesn’t count as new, they only get what appears from then
        on.
      </p>
      <p className="guide__note">
        The owner’s pause stops the subscription for everyone. So does deleting it or removing
        access: it disappears from the member’s list. A member can leave someone else’s subscription
        themselves, at the bottom of “Settings”.
      </p>

      <h2 id="guide-services">{sections.services}</h2>
      <p>
        Found posts can be picked up not only by a person but also by a program: say, your service
        that sorts through job postings. In the <b>Settings</b> tab, “Other services” section,
        create a token and give it to the service. The token is shown once: if you lose it, revoke
        it and create a new one.
      </p>
      <ul>
        <li>
          <b>The service reads and acknowledges.</b> It takes posts in batches at its own pace and
          reports what it has processed. It cannot change the subscription, sources or words.
        </li>
        <li>
          <b>History can be loaded.</b> “Load history” sets how far back the attached sources hand
          over posts right away, a month for instance. After that only new ones follow. This history
          sends no notifications and counts as read in the feed. It is read slowly so that Telegram
          doesn’t restrict the account: a month of 30 channels takes about an hour, and if Telegram
          asks to wait, the loading waits.
        </li>
        <li>
          <b>Keywords are optional.</b> Without them everything from the sources is taken, and the
          service can filter by itself. Stop words like “resume” remove noise up front.
        </li>
        <li>
          <b>The service sees no duplicates.</b> It gets only the first of repeating posts.
        </li>
      </ul>
      <p className="guide__note">
        Set such a subscription to “Silent”, or Telegram will send you every post. While a
        subscription is paused no new posts are collected, and after you turn it on the service
        won’t get what was posted during the pause. If a service stays away for more than a month,
        the archive stops waiting for it, and old posts are deleted by the usual retention period.
      </p>

      <h2 id="guide-dups">{sections.dups}</h2>
      <p>
        The same ad often sits in several markets at once, and a news item in every channel. Such
        repeats collapse into one entry marked “also in N other sources”. The time window is set in
        “Settings”.
      </p>

      <h2 id="guide-nothing">{sections.nothing}</h2>
      <ul>
        <li>
          Check the status of the sources: it should be <StatusPill status="ok" />.
        </li>
        <li>
          Press <b>“Test on the last 50”</b>: it shows whether the words or the source are at fault.
        </li>
        <li>Remember word forms: you may search for “disc” while the ads say “discs”.</li>
        <li>
          Check the stop words: is something too general, like <code>wanted</code>, cutting off what
          you need?
        </li>
        <li>Make sure the subscription isn’t paused: it is marked so in the list on the left.</li>
      </ul>
      <p className="guide__note">
        It takes from one to several minutes for a message to get from Telegram into the feed:
        sources are polled in turn to stay within Telegram’s limits.
      </p>

      <h2 id="guide-account">{sections.account}</h2>
      <p>
        There are no passwords. The sign-in page shows a code: send it to the bot as{' '}
        <code>/login code</code> (or press <b>“Open bot”</b>, which fills the command in), then
        press <b>“✓ Confirm sign-in”</b> under the bot’s reply. The page signs you in by itself.
      </p>
      <p className="guide__note">
        Confirm only a sign-in that you started. If someone sends you a code or asks you to send
        one, press <b>“✕ It’s not me”</b>: otherwise they get into your account. A code lasts five
        minutes.
      </p>
      <p>
        The app and the bot speak English and Russian, and share one setting. Switch it at the
        bottom of the sidebar or on the sign-in page, or send <code>/language</code> to the bot.
      </p>
    </>
  );
}

export const guideEn: GuideContent = {
  title: 'How it works',
  lead: 'The service watches public Telegram groups and channels. As soon as a message with your words appears there, it lands in the feed and the bot notifies you.',
  contentsLabel: 'Contents',
  sections,
  Body,
};
