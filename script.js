// Configuration
const CONFIG = {
    zoomStep: 0.1,
    minZoom: 0.6,
    maxZoom: 3.0,
    defaultZoom: 1.0,
    estimatedPageHeight: 700, // px placeholder height before a page is rendered
    renderMargin: '1500px',   // how far ahead/behind the viewport to render pages
};

class PDFReader {
    constructor() {
        // DOM Elements
        this.dropZone = document.getElementById('dropZone');
        this.fileInput = document.getElementById('fileInput');
        this.uploadBtn = document.getElementById('uploadBtn');
        this.scrollContainer = document.getElementById('scrollContainer');
        this.contentContainer = document.getElementById('contentContainer');
        this.loadingIndicator = document.getElementById('loadingIndicator');
        this.pageInfo = document.getElementById('pageInfo');
        this.statusMessage = document.getElementById('statusMessage');
        this.zoomLevelEl = document.getElementById('zoomLevel');
        this.zoomInBtn = document.getElementById('zoomIn');
        this.zoomOutBtn = document.getElementById('zoomOut');
        this.resetViewBtn = document.getElementById('resetView');

        // State
        this.pdf = null;
        this.totalPages = 0;
        this.currentZoom = CONFIG.defaultZoom;
        this.currentVisiblePage = 1;
        this.isLoading = false;
        this.placeholders = [];        // index -> page-container element (1-based logical page = index+1)
        this.renderTokens = new Map(); // pageNum -> token to guard against stale async renders
        this._scrollTicking = false;

        // Initialize PDF.js worker (loaded from CDN -> works on static hosts like GitHub Pages)
        if (window.pdfjsLib) {
            pdfjsLib.GlobalWorkerOptions.workerSrc =
                'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js';
        }

        this.applyZoom();
        this.setupEventListeners();
        this.setupDragAndDrop();
        this.setupObservers();
    }

    setupEventListeners() {
        // File upload
        this.uploadBtn.addEventListener('click', () => this.fileInput.click());
        this.fileInput.addEventListener('change', (e) => {
            if (e.target.files.length > 0) {
                this.loadPDF(e.target.files[0]);
            }
            // Allow re-selecting the same file later
            e.target.value = '';
        });

        // Zoom controls
        this.zoomInBtn.addEventListener('click', () => this.adjustZoom(CONFIG.zoomStep));
        this.zoomOutBtn.addEventListener('click', () => this.adjustZoom(-CONFIG.zoomStep));
        this.resetViewBtn.addEventListener('click', () => {
            this.currentZoom = CONFIG.defaultZoom;
            this.applyZoom();
            this.scrollContainer.scrollTop = 0;
        });

        // Track the page currently in view (throttled with rAF)
        this.scrollContainer.addEventListener('scroll', () => {
            if (this._scrollTicking) return;
            this._scrollTicking = true;
            requestAnimationFrame(() => {
                this._scrollTicking = false;
                this.updateCurrentPage();
            });
        }, { passive: true });

        // Keyboard navigation & zoom shortcuts
        document.addEventListener('keydown', (e) => this.handleKeydown(e));
    }

    handleKeydown(e) {
        if (!this.pdf) return;
        // Ignore when typing in an input
        if (e.target && /^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName)) return;

        const page = this.scrollContainer.clientHeight * 0.9;
        switch (e.key) {
            case 'ArrowDown':
                this.scrollContainer.scrollBy({ top: 80 }); e.preventDefault(); break;
            case 'ArrowUp':
                this.scrollContainer.scrollBy({ top: -80 }); e.preventDefault(); break;
            case 'PageDown':
            case ' ':
                this.scrollContainer.scrollBy({ top: page, behavior: 'smooth' }); e.preventDefault(); break;
            case 'PageUp':
                this.scrollContainer.scrollBy({ top: -page, behavior: 'smooth' }); e.preventDefault(); break;
            case 'Home':
                this.scrollContainer.scrollTo({ top: 0, behavior: 'smooth' }); e.preventDefault(); break;
            case 'End':
                this.scrollContainer.scrollTo({ top: this.scrollContainer.scrollHeight, behavior: 'smooth' });
                e.preventDefault(); break;
            case '+':
            case '=':
                this.adjustZoom(CONFIG.zoomStep); e.preventDefault(); break;
            case '-':
            case '_':
                this.adjustZoom(-CONFIG.zoomStep); e.preventDefault(); break;
            case '0':
                this.currentZoom = CONFIG.defaultZoom; this.applyZoom(); e.preventDefault(); break;
        }
    }

    setupDragAndDrop() {
        let dragCounter = 0;

        const showDragState = (on) => this.dropZone.classList.toggle('drag-over', on);

        this.dropZone.addEventListener('dragenter', (e) => {
            e.preventDefault();
            dragCounter++;
            showDragState(true);
        });

        this.dropZone.addEventListener('dragover', (e) => e.preventDefault());

        this.dropZone.addEventListener('dragleave', (e) => {
            e.preventDefault();
            dragCounter = Math.max(0, dragCounter - 1);
            if (dragCounter === 0) showDragState(false);
        });

        this.dropZone.addEventListener('drop', (e) => {
            e.preventDefault();
            dragCounter = 0;
            showDragState(false);
            this.handleDroppedFiles(e.dataTransfer.files);
        });

        // Prevent the browser from opening a dropped file in the whole window
        document.addEventListener('dragover', (e) => e.preventDefault());
        document.addEventListener('drop', (e) => e.preventDefault());
    }

    handleDroppedFiles(files) {
        if (files.length === 0) return;
        const file = files[0];
        if (file.type === 'application/pdf' || /\.pdf$/i.test(file.name)) {
            this.loadPDF(file);
        } else {
            this.showStatus('Please drop a PDF file', 'error');
        }
    }

    setupObservers() {
        // Renders pages as they approach the viewport, unloads them as they leave.
        this.renderObserver = new IntersectionObserver((entries) => {
            entries.forEach((entry) => {
                const pageNum = Number(entry.target.dataset.page);
                if (entry.isIntersecting) {
                    this.renderPage(pageNum, entry.target);
                } else {
                    this.unloadPage(pageNum, entry.target);
                }
            });
        }, { root: this.scrollContainer, rootMargin: CONFIG.renderMargin });
    }

    async loadPDF(file) {
        if (this.isLoading) return;

        try {
            this.isLoading = true;
            this.showLoading(true);
            this.showStatus('Loading PDF…');

            // Reset state
            this.teardownPages();
            this.totalPages = 0;
            this.currentVisiblePage = 1;

            const arrayBuffer = await file.arrayBuffer();
            this.pdf = await pdfjsLib.getDocument({ data: arrayBuffer }).promise;
            this.totalPages = this.pdf.numPages;

            // Show reader
            this.dropZone.style.display = 'none';
            this.scrollContainer.style.display = 'block';
            this.scrollContainer.scrollTop = 0;

            // Build a placeholder per page so the scrollbar reflects the whole document.
            this.buildPlaceholders();

            this.updatePageInfo();
            this.showStatus(`Loaded: ${file.name} (${this.totalPages} pages)`);
        } catch (error) {
            console.error('Error loading PDF:', error);
            this.showStatus('Could not open this PDF. The file may be corrupt or protected.', 'error');
            this.pdf = null;
            this.dropZone.style.display = 'flex';
            this.scrollContainer.style.display = 'none';
        } finally {
            this.isLoading = false;
            this.showLoading(false);
        }
    }

    teardownPages() {
        // Stop observing the old placeholders and clear everything before loading a new file.
        this.renderObserver.disconnect();
        this.placeholders = [];
        this.renderTokens.clear();
        this.contentContainer.innerHTML = '';
    }

    buildPlaceholders() {
        const fragment = document.createDocumentFragment();
        const estimate = Math.round(CONFIG.estimatedPageHeight);

        for (let pageNum = 1; pageNum <= this.totalPages; pageNum++) {
            const pageDiv = document.createElement('div');
            pageDiv.className = 'page-container';
            pageDiv.dataset.page = pageNum;
            pageDiv.dataset.rendered = 'false';
            pageDiv.style.minHeight = `${estimate}px`;

            const pageNumberDiv = document.createElement('div');
            pageNumberDiv.className = 'page-number';
            pageNumberDiv.textContent = `Page ${pageNum} of ${this.totalPages}`;
            pageDiv.appendChild(pageNumberDiv);

            const contentDiv = document.createElement('div');
            contentDiv.className = 'page-content';
            pageDiv.appendChild(contentDiv);

            fragment.appendChild(pageDiv);
            this.placeholders.push(pageDiv);
        }

        this.contentContainer.appendChild(fragment);
        this.placeholders.forEach((el) => this.renderObserver.observe(el));
    }

    async renderPage(pageNum, pageDiv) {
        if (!this.pdf || pageDiv.dataset.rendered === 'true' || pageDiv.dataset.rendering === 'true') return;

        pageDiv.dataset.rendering = 'true';
        const token = (this.renderTokens.get(pageNum) || 0) + 1;
        this.renderTokens.set(pageNum, token);

        try {
            const page = await this.pdf.getPage(pageNum);
            const textContent = await page.getTextContent();

            // A newer render/unload happened while we were awaiting — discard this result.
            if (this.renderTokens.get(pageNum) !== token) return;

            const contentDiv = pageDiv.querySelector('.page-content');
            contentDiv.innerHTML = '';

            const paragraphs = this.groupTextIntoParagraphs(textContent.items);
            if (paragraphs.length === 0) {
                const empty = document.createElement('p');
                empty.className = 'page-empty';
                empty.textContent = '(No extractable text on this page — it may be a scanned image.)';
                contentDiv.appendChild(empty);
            } else {
                const frag = document.createDocumentFragment();
                paragraphs.forEach((paragraph) => {
                    const p = document.createElement('p');
                    p.textContent = paragraph;
                    frag.appendChild(p);
                });
                contentDiv.appendChild(frag);
            }

            // Let the page size itself to its real content — no clipping, no partial lines.
            pageDiv.style.minHeight = '';
            pageDiv.dataset.rendered = 'true';
        } catch (error) {
            console.error(`Error rendering page ${pageNum}:`, error);
            const contentDiv = pageDiv.querySelector('.page-content');
            if (contentDiv && this.renderTokens.get(pageNum) === token) {
                contentDiv.innerHTML = '<p class="page-empty">Could not read this page.</p>';
            }
        } finally {
            delete pageDiv.dataset.rendering;
        }
    }

    unloadPage(pageNum, pageDiv) {
        if (pageDiv.dataset.rendered !== 'true') return;

        // Invalidate any in-flight render and freeze the current height to avoid scroll jumps.
        this.renderTokens.set(pageNum, (this.renderTokens.get(pageNum) || 0) + 1);
        const height = pageDiv.getBoundingClientRect().height;
        pageDiv.style.minHeight = `${Math.round(height)}px`;

        const contentDiv = pageDiv.querySelector('.page-content');
        if (contentDiv) contentDiv.innerHTML = '';
        pageDiv.dataset.rendered = 'false';
    }

    groupTextIntoParagraphs(textItems) {
        const paragraphs = [];
        let currentParagraph = [];

        for (let i = 0; i < textItems.length; i++) {
            const item = textItems[i];
            const str = item.str.trim();

            if (!str) {
                // PDF.js marks hard line breaks with hasEOL; a blank EOL often ends a paragraph.
                if (item.hasEOL && currentParagraph.length > 0) {
                    paragraphs.push(currentParagraph.join(' '));
                    currentParagraph = [];
                }
                continue;
            }

            const nextItem = textItems[i + 1];
            currentParagraph.push(str);

            if (this.isNewParagraph(item, nextItem) && currentParagraph.length > 0) {
                paragraphs.push(currentParagraph.join(' '));
                currentParagraph = [];
            }
        }

        if (currentParagraph.length > 0) {
            paragraphs.push(currentParagraph.join(' '));
        }

        return paragraphs;
    }

    isNewParagraph(current, next) {
        if (!next) return false;
        const yDiff = Math.abs((next.transform[5] || 0) - (current.transform[5] || 0));
        return yDiff > 20; // significant vertical gap => likely a new paragraph
    }

    adjustZoom(delta) {
        const newZoom = Math.max(CONFIG.minZoom, Math.min(CONFIG.maxZoom, this.currentZoom + delta));
        if (Math.abs(newZoom - this.currentZoom) < 0.001) return;
        this.currentZoom = newZoom;
        this.applyZoom();
    }

    applyZoom() {
        // Zoom changes the reading font size so text genuinely reflows (no pixel scaling/clipping).
        document.documentElement.style.setProperty('--reading-zoom', this.currentZoom);
        this.zoomLevelEl.textContent = `${Math.round(this.currentZoom * 100)}%`;
        this.zoomOutBtn.disabled = this.currentZoom <= CONFIG.minZoom + 0.001;
        this.zoomInBtn.disabled = this.currentZoom >= CONFIG.maxZoom - 0.001;
    }

    updateCurrentPage() {
        if (this.totalPages === 0) return;
        const scrollTop = this.scrollContainer.scrollTop;
        const probe = scrollTop + 120; // a little below the top edge

        let current = 1;
        for (let i = 0; i < this.placeholders.length; i++) {
            if (this.placeholders[i].offsetTop <= probe) {
                current = i + 1;
            } else {
                break;
            }
        }

        if (current !== this.currentVisiblePage) {
            this.currentVisiblePage = current;
            this.updatePageInfo();
        }
    }

    updatePageInfo() {
        if (this.totalPages > 0) {
            this.pageInfo.textContent = `${this.currentVisiblePage} / ${this.totalPages} pages`;
        } else {
            this.pageInfo.textContent = '0 / 0 pages';
        }
    }

    showStatus(message, type = 'info') {
        this.statusMessage.textContent = message;
        this.statusMessage.style.color = type === 'error' ? '#e53e3e' : '#718096';
    }

    showLoading(show) {
        this.loadingIndicator.style.display = show ? 'flex' : 'none';
    }
}

// Initialize the application when the DOM is ready
document.addEventListener('DOMContentLoaded', () => {
    if (!window.pdfjsLib) {
        const status = document.querySelector('#statusMessage');
        if (status) {
            status.textContent = 'PDF engine failed to load. Check your internet connection and refresh.';
            status.style.color = '#e53e3e';
        }
        return;
    }
    new PDFReader();
});

// Global safety net for unexpected runtime errors
window.addEventListener('error', (e) => {
    console.error('Global error:', e);
});
