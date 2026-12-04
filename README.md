# jotter

A lightweight, local note-taking app for Windows. Your notes stay on your computer, in plain files you own. No account, no cloud, no internet connection needed.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/screenshot-dark.png">
  <img alt="Jotter with folders and pinned pages in the sidebar, and a page with headings, a coloured quote, a checklist and a table" src="docs/screenshot-light.png">
</picture>

> **Status:** early pre-release. Jotter is usable, but it is still changing quickly. Back up your `Documents\Jotter` folder if your notes are important.

## Features

### Organize

- **Folders and pages.** Organize notes into folders, and add as many pages as you need to each one.
- **Folder icons.** Click a folder's icon to give it an emoji. Search by name, jump to a category, or press `Win` + `.` to use the Windows emoji panel. **Remove** brings back the plain folder icon.
- **Pinned pages.** Pin the pages you use most. They stay in their folder and also appear in a Pinned section at the top.
- **Duplicate pages and folders.** Make a copy of a page, or of a whole folder with all its pages, from the ⋮ menu or with `Ctrl` + `Shift` + `D`.
- **Drag and drop.** Reorder folders, and move pages from one folder to another by dragging them.
- **Search.** Filter pages by title as you type.
- **Collapsible sidebar.** Hide the sidebar for more room to write. It folds away by itself on narrow windows.

### Write

- **Rich text editor.** Headings, bold, italic, underline, strikethrough, text color, font size, alignment, bullet, numbered and task lists, links, images, quotes and tables, powered by [TipTap](https://tiptap.dev).
- **Slash menu.** Type `/` to add a heading, a list, a checklist, a quote, a table, a link, an image, or a link to another page or section. Keep typing to filter the list.
- **Links to pages.** Type `@` or `[[` and pick a page to link to it. If you rename the page, the link follows the new name. If you delete it, the link says so.
- **Links to sections.** Link straight to a heading: type `@` then `#`, choose **Link to section** in the `/` menu, or copy the link from the page outline. The link shows "Page › Heading" and opens the page at that heading. Renaming the heading keeps it working.
- **Page outline.** Pages with two or more headings show short lines on the right edge. Hover them to see the headings, and click one to jump to it. The section you are reading is highlighted as you scroll, and it works with the keyboard too.
- **Quote colors.** Give a quote a colored line and background: grey, brown, orange, yellow, green, blue, purple, pink or red. Each color has its own shade in light and dark mode.
- **Images.** Resize a picture by dragging its corners, and place it on the left, in the center or on the right of the page.
- **Video cards.** Paste a YouTube or Vimeo link and get a full-width card with the thumbnail, platform icon, title, a short description and the link. It opens in your default browser.
- **Tables.**
  - Resize columns by dragging their edges.
  - Select cells (triple-click, drag across them, or click a row or column grip) to get a small toolbar: cell fill colors, borders, bold, italic, underline, strikethrough, alignment, lists, and text at the top, middle or bottom of the cell. The eraser resets the cell style.
  - Drag a row grip up or down, or a column grip left or right, to move it. The header row and column stay in place.
- **Full page width.** Switch any page between the normal reading width and the full width of the window. Each page remembers its choice.

### Share and keep

- **Export and import.**
  - Save pages or whole folders as a single `.jot` file, and import it into another Jotter installation. Nothing is lost: titles, dates, formatting, images and pinned pages all come along.
  - Export any page as a **PDF** or a **Word document** (`.docx`).
- **Print.** Print any page straight from the toolbar. Tables fit the page.
- **Autosave.** Your page is saved half a second after you stop typing.
- **Works offline.** Everything, including the editor, is bundled with the app.
- **Automatic updates.** Jotter tells you when a new version is ready and installs it for you.

### Make it yours

- **Light and dark theme.** Follows your system by default and can be switched at any time.
- **Zoom.** Make the page bigger or smaller to suit your eyes.
- **Keyboard shortcuts** for the things you do most (see below).

## Keyboard shortcuts

| Shortcut | Action |
| --- | --- |
| `Ctrl` + `N` | New page |
| `Ctrl` + `Shift` + `N` | New folder |
| `Ctrl` + `Shift` + `P` | Pin or unpin the page |
| `Ctrl` + `R` | Rename the page or folder |
| `Ctrl` + `Shift` + `D` | Duplicate the page or folder |
| `Ctrl` + `D` | Delete the page or folder |
| `Ctrl` + `+` / `Ctrl` + `-` / `Ctrl` + `0` | Zoom in / zoom out / reset zoom |
| `Ctrl` + mouse wheel | Zoom |
| `/` | Open the slash menu in a page |
| `@` or `[[` | Link to another page |
| `@` then `#` | Link to a section |

## Exporting and importing

- **As a `.jot` file:** open the ⋮ menu of a page or a folder and choose **Export**. Checkboxes appear, so you can add or remove folders and pages, then click **Export selection**. To bring a file in, open the ⋮ menu next to the theme buttons and choose **Import a .jot file**. Imported folders are added at the top.
- **As a PDF:** choose **Export → As PDF** on a page, then pick **Save as PDF** in the print window.
- **As a Word document:** choose **Export → As Word Doc** on a page.

A `.jot` file is plain text (JSON), so your notes can always be recovered, even without Jotter.

## Where your notes are stored

Jotter keeps everything in your Documents folder:

```
Documents\Jotter\
├── jotter.json      folders, folder icons, page titles, dates, pins and page widths
└── pages\
    └── <id>.html    the content of each page
```

Theme, zoom level and the last opened page are remembered by the app itself.

## Download

Get the latest Windows installer from the [Releases page](https://github.com/iskrenDesign/jotter/releases).

> Windows may show a "Windows protected your PC" (SmartScreen) message, because the installer is not code-signed yet. Click **More info**, then **Run anyway**.

## Roadmap

- [x] Automatic updates
- [ ] Feedback prompt
- [ ] Fit-to-window zoom
- [ ] Page titles as file names, folders as real folders, and images saved as separate files
- [ ] Branded installer images
- [ ] Android version

## Built with

- Plain HTML, CSS and JavaScript (ES modules), with no framework
- [Tauri v2](https://tauri.app) for the Windows app
- [TipTap](https://tiptap.dev) for the editor
- Design tokens (colors, type, spacing, shadows) kept in sync with the Jotter design file in [Figma](https://www.figma.com), as CSS custom properties in `src/css/style.css`

## Development

You need [Node.js](https://nodejs.org), [Rust](https://www.rust-lang.org/tools/install) and the [Tauri prerequisites for Windows](https://v2.tauri.app/start/prerequisites/).

```bash
git clone https://github.com/iskrenDesign/jotter.git
cd jotter
npm install
npm run build:tiptap   # bundles the editor into src/js/vendor/tiptap.js
npx tauri dev          # run the app in development
npx tauri build        # build the Windows installer
```

The web app lives in `src/`. You can also open `src/index.html` with a local server such as VS Code Live Server. In the browser, notes are stored in `localStorage` instead of your Documents folder.

The source code is visible for information only. Please read the license before reusing any of it.

## Support

Jotter is free, and it will stay free. If it helps you, you can buy me a coffee on [Ko-fi](https://ko-fi.com/iskrendesign). The heart button at the bottom of the sidebar opens the same page.

## License

Jotter is free to use, but it is not open source. Copyright © 2026 Iskren Ivalinov Ivanov. All rights reserved.

You may install and use the official installer. Copying, modifying or distributing Jotter, or reusing any part of it, requires written permission. See [LICENSE](LICENSE) for the full terms.

Versions 0.1.0 and 0.1.1 were released under the MIT License, and that license still applies to those versions.