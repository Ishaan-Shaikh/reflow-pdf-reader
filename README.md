# 📖 Reflow Reader

A lightweight, privacy-friendly PDF and EPUB reader that runs entirely in your browser. Text is reflowed for comfortable reading on any screen size — no page zooming or horizontal scrolling.

**Live demo:** https://ishaan-shaikh.github.io/reflow-pdf-reader/

## Features

- **PDF and EPUB support** — open files from your device or the built-in library
- **Text reflowing** — PDF text is extracted and grouped into paragraphs using line positions, page-specific line spacing, indentation and font-size changes; text is reflowed like an e-book
- **EPUB reading** — follows the book's spine order, preserves headings, paragraphs, lists, quotes and code blocks, and safely rebuilds chapter content without injecting the book's HTML, scripts or styles
- **Lazy virtualized rendering** — pages/chapters render as you scroll and unload outside the render margin, so large documents stay responsive
- **Zoom controls** — buttons or `Ctrl` + mouse wheel (60%–300%); the visible paragraph stays in place while zooming
- **Saved reading state** — zoom level and reading position are stored in `localStorage` per file name and size, with graceful fallback when storage is unavailable
- **Dark mode** — follows your system color scheme, with a manual toggle in the header
- **Keyboard navigation** — `↑`/`↓` scroll, `PgUp`/`PgDn` page jumps, `Home`/`End` first/last page/chapter, `Esc` back to library
- **Upload and drag & drop** — use the Upload button or drop a PDF/EPUB on the library drop zone or anywhere while reading; the drop zone also opens the file picker with click, `Enter` or `Space`
- **Clear errors** — specific messages for unsupported files, password-protected PDFs, corrupted PDFs/EPUBs and DRM-protected EPUBs
- **100% client-side** — files never leave your device; nothing is uploaded to a server

## Supported Formats & Limits

### PDF
- PDF parsing and text extraction use PDF.js 3.11.174 with `isEvalSupported: false`.
- Only extractable text is reflowed. **Images are not shown**, and scanned/image-only PDFs cannot be read (there is no OCR).
- Original PDF fonts, colors, columns, tables, annotations, links and exact layout are not preserved; text is presented as plain paragraphs.
- Password-protected PDFs cannot be opened; a clear message is shown. Corrupted or non-PDF files are also reported specifically.

### EPUB
- EPUB parsing uses epub.js 0.3.93 with JSZip 3.10.1.
- Supports uploaded EPUB files (ArrayBuffer) and library entries with `type: "epub"` (the bundled library currently contains PDFs).
- Chapters render lazily in spine order using the same placeholder/IntersectionObserver approach as PDF pages, so page tracking, `Home` and `End` work.
- Headings, paragraphs, lists and block quotes keep their structure. Only safe elements are created with `textContent`; the book's HTML, scripts and styles are never injected or applied.
- **Images are not shown** (including SVG images and cover art). Footnote links are rendered as plain text and are not clickable.
- Tables and other complex markup are flattened to safe headings/paragraphs/containers, so complex layouts may be simplified.
- DRM-protected EPUBs cannot be opened; a clear message is shown. Corrupted or non-EPUB files are also reported specifically.
- EPUB book CSS, custom fonts, media overlays, annotations, search and table-of-contents navigation are not supported.

### Other limits
- No annotations, bookmarks, text search or sync between devices.
- Very large files may still use significant memory while open.
- Reading position/zoom persistence depends on browser `localStorage`; if it is disabled or full, the reader continues without saving.

## Getting Started

No build step required. It's a static site:

```bash
# any static file server works, e.g.
python3 -m http.server 8000
```

Then open http://localhost:8000 in your browser.

> Serving over HTTP is recommended so the bundled books in `books/` and library fetches work correctly.

## Usage

1. Pick a book from the library, click the Upload button, or drop a `.pdf` / `.epub` file onto the library drop zone (or anywhere while reading).
2. Scroll to read — pages or chapters render automatically as you go.
3. Adjust zoom with the header controls or `Ctrl` + scroll; the paragraph you are reading stays in place.
4. Toggle the moon/sun button to switch between light and dark mode.
5. Click **← Library** (or press `Esc`) to return. Your zoom and reading position for that file are saved automatically.

## Tests

The PDF paragraph-reflow logic is a pure function in `pdf-paragraphs.js` with a small Node test suite:

```bash
node --test test/pdf-paragraphs.test.js
```

## Tech Stack

- [PDF.js](https://mozilla.github.io/pdf.js/) 3.11.174 — PDF parsing and text extraction
- [JSZip](https://stuk.github.io/jszip/) 3.10.1 — EPUB archive handling
- [epub.js](https://github.com/futurepress/epub.js/) 0.3.93 — EPUB parsing
- Vanilla HTML/CSS/JavaScript — no frameworks, no build tools

## License

See [LICENSE](LICENSE).
