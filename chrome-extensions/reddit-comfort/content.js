// Click a comment's text to collapse it and its replies.
//
// Reddit's markup (read from a saved page, 2027-01-01): each comment is a
//
//   <shreddit-comment>
//     <details open>
//       <summary>    avatar, name, age, and the .threadline-strip
//       <div>        text [slot="comment"], action row, nested comments
//
// so folding is the browser's own <details> toggle. The ⊖ is only a
// picture (pointer-events: none), and the header line and the thread line
// already fold because they are in the <summary>. The text is the part
// that does nothing, so a click on it is forwarded to the summary.
//
// Only the text is listened to, not the whole comment minus a list of
// exceptions: a missed exception in the action row would turn a vote or a
// reply into a fold.
//
// One listener on the document, because comments load while scrolling and
// posts open without a page load.

const TEXT = '[slot="comment"]';

// Things inside a comment with a click of their own. Any custom element
// (a tag with a hyphen) counts too: spoilers and players are ones.
const INTERACTIVE =
  'a, button, input, textarea, select, summary, img, video, figure, ' +
  '[role="button"], [role="textbox"], [contenteditable]';

function isInteractive(target, container) {
  for (let el = target; el && el !== container; el = el.parentElement) {
    if (el.matches(INTERACTIVE) || el.localName.includes('-')) return true;
  }
  return false;
}

// Reddit's header is fixed over the page: a row landing at the top of the
// viewport would be hidden behind it.
const LANDING_PAD = 8;

function landingLine() {
  const header = document.querySelector('reddit-header-large header');
  return (header ? header.getBoundingClientRect().bottom : 56) + LANDING_PAD;
}

// The fold is instant on purpose. A flash on the folded line and a short
// closing animation (220ms, then 120ms) were both tried and removed: the
// flash was disruptive, and the sliding page felt pushed and hurried.
document.addEventListener('click', (e) => {
  if (e.defaultPrevented) return;
  if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;

  // The innermost comment: nested ones sit inside their parent's element.
  const comment = e.target.closest('shreddit-comment');
  const details = comment?.querySelector(':scope > details');
  const summary = details?.querySelector(':scope > summary');
  if (!summary) return;

  // A click on the header line or the thread line, or the one forwarded
  // below: the browser folds the comment itself, after this listener.
  //
  // Folding from deep inside a comment whose header is above the screen
  // would leave the reader at whatever moves up into view, so the folded
  // line is brought to the top, before the next paint. With the header on
  // screen nothing scrolls.
  if (summary.contains(e.target)) {
    const line = landingLine();
    const above = comment.getBoundingClientRect().top < line - LANDING_PAD;
    if (!details.open || !above) return;
    requestAnimationFrame(() => {
      if (details.open) return;
      scrollBy({ top: comment.getBoundingClientRect().top - line, behavior: 'instant' });
    });
    return;
  }

  const text = e.target.closest(TEXT);
  if (!text || !comment.contains(text)) return;
  if (isInteractive(e.target, text)) return;

  // The second click of a double-click lands on whatever moved up into
  // the folded comment's place, and would fold that as well.
  if (e.detail > 1) return;

  // Selecting text to copy.
  if (getSelection()?.type === 'Range') return;

  summary.click();
});
