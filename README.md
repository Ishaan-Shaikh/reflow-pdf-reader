# 📖 Reflow Reader

A lightweight, privacy-friendly PDF and EPUB reader that runs entirely in your browser. Text is reflowed for comfortable reading on any screen size — no page zooming or horizontal scrolling.

**Live demo:** https://ishaan-shaikh.github.io/reflow-pdf-reader/

## Features

- **PDF & EPUB support** — read files from the built-in library or open your own
- **Text reflowing** — PDF text is extracted and reflowed like an e-book, adapting to your screen and zoom level
- **Virtualized rendering** — pages render lazily as you scroll, so even large documents stay fast and memory-friendly
- **Zoom controls** — buttons or `Ctrl` + mouse wheel (60%–300%)
- **Keyboard navigation** — `↑`/`↓` scroll, `PgUp`/`PgDn` page jumps, `Home`/`End` first/last page, `Esc` back to library
- **Drag & drop** — drop a PDF or EPUB anywhere on the upload zone
- **100% client-side** — files never leave your device; nothing is uploaded to a server

## Getting Started

No build step required. It's a static site:

```bash
# any static file server works, e.g.
python3 -m http.server 8000
```

Then open http://localhost:8000 in your browser.

> Serving over HTTP is recommended so the bundled books in `books/` load correctly.

## Usage

1. Pick a book from the library, or drop/upload your own `.pdf`.
2. Scroll to read — pages render automatically as you go
3. Adjust zoom with the header controls or `Ctrl` + scroll
4. Click **← Library** (or press `Esc`) to return

## Tech Stack

- [PDF.js](https://mozilla.github.io/pdf.js/) — PDF parsing and text extraction
- Vanilla HTML/CSS/JavaScript — no frameworks, no build tools

## License

See [LICENSE](LICENSE).
