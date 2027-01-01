# Reddit Comfort

Small Chrome extension that makes Reddit comment threads easy to fold.

- Click anywhere on a comment's text to collapse it and its replies to one
  line. Click that line to expand it again.
- Links, images, videos, spoilers, text selection and the vote / Reply /
  Share row keep their normal behaviour.
- Collapsing from deep inside a long comment doesn't lose your place: when
  the comment's header was already off the top of the screen, the folded line
  is brought to the top, and you read on from the comment below it. With the
  header on screen nothing scrolls, and the name stays exactly where it was.

Folding is Reddit's own: the click is passed to the comment's header line,
which Reddit already makes clickable. The only styling is one rule that
stops the name shifting by 2px when a comment folds. Works on
www.reddit.com, not old.reddit.com.

## Install

1. `chrome://extensions`
2. Enable **Developer mode** (top right)
3. **Load unpacked** → select this `reddit-comfort/` directory

After editing the JS or CSS, hit the reload icon on the extension card and
refresh the Reddit tab.
