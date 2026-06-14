# The Philosophy Forum Topic Saver

Chrome extension for saving and filtering The Philosophy Forum topics as Markdown or JSON.

## Install

1. Open `chrome://extensions`.
2. Enable `Developer mode`.
3. Click `Load unpacked`.
4. Select this folder: `thephilosophyforum-topic-saver`.

## Use

1. Open a topic page like `https://www.thephilosophyforum.com/t/text-dance-and-time/1316`.
2. Click the extension icon.
3. Choose `Result`.

The extension uses the forum's Discourse JSON endpoints and loads all post IDs listed in the topic stream, including posts that are not currently visible on the page. The `Result` dialog includes copy/save buttons for Markdown and JSON, plus `Save PDF`.

## Exchange filter

The popup scans the current topic and shows participating users as checkboxes, sorted by post count. Select one or more users, then click:

- `Show Filter` to render a filtered exchange view at the top of the current topic page.
- `Result` to open a formatted result dialog for only the matching posts.
- `Clear View` to remove that injected view.
- `Refresh Users` to scan the current topic again.
- `Select All` or `Clear Users` to quickly change the checkbox selection.

A post matches when its author is selected and the post replies to, quotes, or mentions another selected user. If only one user is selected, the filter shows that user's own posts.

Markdown exports preserve Discourse quote blocks as Markdown blockquotes with the quoted username and post number where available.

The result dialog renders headings, blockquotes, links, lists, tables, and code blocks. It also includes a collapsible `Markdown source` section plus `Copy Markdown`, `Save Markdown`, `Save PDF`, `Copy JSON`, and `Save JSON` buttons. `Save PDF` generates and downloads a PDF directly.
