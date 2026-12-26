// Configuration
const CONFIG = {
    zoomStep: 0.1,
    minZoom: 0.6,
    maxZoom: 3.0,
    defaultZoom: 1.0,
    estimatedPageHeight: 700,
    renderMargin: '1500px',
};

// --- CONFIGURATION FOR LIBRARY BOOKS ---
const BOOKS = [
    { title: "The Last Question", type: "pdf", file: "books/The-Last-Question.pdf" },
    { title: "Understand", type: "pdf", file: "books/Understand-ted-chiang.pdf" },
    { title: "Mistress of Nature", type: "pdf", file: "books/mistress-of-nature.pdf" },
];

class PDFReader {
    constructor() {
        // DOM Elements
        this.libraryView = document.getElementById('libraryView');
        this.scrollContainer = document.getElementById('scrollContainer');
        this.contentContainer = document.getElementById('contentContainer');
        this.loadingIndicator = document.getElementById('loadingIndicator');
        this.pageInfo = document.getElementById('pageInfo');
        this.statusMessage = document.getElementById('statusMessage');
        this.zoomLevelEl = document.getElementById('zoomLevel');
        this.zoomInBtn = document.getElementById('zoomIn');
        this.zoomOutBtn = document.getElementById('zoomOut');
        this.resetViewBtn = document.getElementById('resetView');
        this.backToLibBtn = document.getElementById('backToLibrary');
        this.uploadBtn = document.getElementById('uploadBtn');
        this.fileInput = document.getElementById('fileInput');
        this.dropZone = document.getElementById('dropZone');
        this.readerDropOverlay = document.getElementById('readerDropOverlay');
        this.booksGrid = document.getElementById('booksGrid');
        this.zoomControls = document.getElementById('zoomControls');

        // State
        this.pdf = null;
        this.pdfLoadingTask = null;
        this.epub = null;
        this.loadGeneration = 0;
        this.totalPages = 0;
        this.currentZoom = CONFIG.defaultZoom;
        this.currentVisiblePage = 1;
        this.isLoading = false;
        this.placeholders = [];
        this.renderTokens = new Map();
        this._scrollTicking = false;

        // Initialize PDF.js
        if (window.pdfjsLib) {
            pdfjsLib.GlobalWorkerOptions.workerSrc = 
                'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js';
        }

        this.applyZoom();
        this.setupEventListeners();
        this.setupDragAndDrop();
        this.setupObservers();
        this.renderLibrary();
    }

    // --- LIBRARY FUNCTIONS ---
    renderLibrary() {
        this.booksGrid.innerHTML = '';
        BOOKS.forEach((book, index) => {
            const card = document.createElement('div');
            card.className = 'book-card';
            card.setAttribute('role', 'button');
            card.tabIndex = 0;
            const icon = book.type === 'epub' ? '📖' : '📕';

            const top = document.createElement('div');
            const iconDiv = document.createElement('div');
            iconDiv.className = 'book-icon';
            iconDiv.textContent = icon;
            const info = document.createElement('div');
            info.className = 'book-info';
            const title = document.createElement('h3');
            title.textContent = book.title;
            const typeSpan = document.createElement('span');
            typeSpan.textContent = book.type.toUpperCase();
            info.append(title, typeSpan);
            top.append(iconDiv, info);

            const readLink = document.createElement('div');
            readLink.className = 'read-link';
            readLink.textContent = 'Read Book →';

            card.append(top, readLink);

            const open = () => this.loadBookFromLibrary(book.file, book.type);
            card.addEventListener('click', open);
            card.addEventListener('keydown', (e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    open();
                }
            });
            this.booksGrid.appendChild(card);
        });
    }

    beginLoad() {
        const generation = ++this.loadGeneration;
        this.destroyCurrentBook();
        this.teardownPages();
        this.totalPages = 0;
        this.currentVisiblePage = 1;
        this.scrollContainer.scrollTop = 0;
        this.updatePageInfo();
        this.isLoading = true;
        return generation;
    }

    destroyQuietly(target) {
        if (!target || typeof target.destroy !== 'function') return;
        try {
            const result = target.destroy();
            if (result && typeof result.catch === 'function') {
                result.catch(() => {});
            }
        } catch (error) {
            console.warn('Error while cleaning up previous book:', error);
        }
    }

    destroyCurrentBook() {
        if (this.pdfLoadingTask) {
            this.destroyQuietly(this.pdfLoadingTask);
            this.pdfLoadingTask = null;
        }
        if (this.pdf) {
            this.destroyQuietly(this.pdf);
            this.pdf = null;
        }
        if (this.epub) {
            this.destroyQuietly(this.epub);
            this.epub = null;
        }
    }

    async loadBookFromLibrary(url, type) {
        this.showLibrary(false);
        const generation = this.beginLoad();

        try {
            this.showLoading(true);
            this.showStatus('Loading book...');

            if (type === 'pdf') {
                await this.loadPDFFromUrl(url, generation);
            } else if (type === 'epub') {
                await this.loadEpubFromUrl(url, generation);
            }
        } catch (error) {
            if (generation !== this.loadGeneration) return;
            console.error(error);
            this.showStatus('Error loading book. Check console for details.', 'error');
            this.showLibrary(true);
        } finally {
            if (generation === this.loadGeneration) {
                this.isLoading = false;
                this.showLoading(false);
            }
        }
    }

    async loadPDFFromUrl(url, generation) {
        const response = await fetch(url);
        if (!response.ok) throw new Error("Network response was not ok");
        const arrayBuffer = await response.arrayBuffer();
        if (generation !== this.loadGeneration) return;
        await this.loadPDFFromData(arrayBuffer, url.split('/').pop(), generation);
    }

    async loadEpubFromUrl(url, generation) {
        const response = await fetch(url);
        if (!response.ok) throw new Error("Network response was not ok");
        const arrayBuffer = await response.arrayBuffer();
        if (generation !== this.loadGeneration) return;
        await this.loadEpub(arrayBuffer, url.split('/').pop(), generation);
    }

    async loadEpub(source, name, generation = this.loadGeneration) {
        if (generation !== this.loadGeneration) return;
        if (!window.ePub) throw new Error("ePub.js library not loaded");

        this.showStatus('Parsing ePub...');
        const book = ePub(source);
        this.epub = book;
        await book.ready;
        if (generation !== this.loadGeneration) return;

        const spine = book.spine;
        let chapterCount = 0;
        const totalChapters = spine.spineItems.length;
        this.totalPages = totalChapters;

        for (const item of spine.spineItems) {
            if (generation !== this.loadGeneration) return;
            chapterCount++;
            this.showStatus(`Processing chapter ${chapterCount} of ${totalChapters}`);

            const doc = await item.load(book.load.bind(book));
            if (generation !== this.loadGeneration) {
                try { item.unload(); } catch (error) { /* ignore */ }
                return;
            }

            const pageDiv = document.createElement('div');
            pageDiv.className = 'page-container';
            pageDiv.dataset.page = chapterCount;

            const pageNumberDiv = document.createElement('div');
            pageNumberDiv.className = 'page-number';
            pageNumberDiv.textContent = `Chapter ${chapterCount} of ${totalChapters}`;
            pageDiv.appendChild(pageNumberDiv);

            const contentDiv = document.createElement('div');
            contentDiv.className = 'page-content';

            const textNodes = doc.body ? doc.body.querySelectorAll('p, div, h1, h2, h3, h4, li') : doc.querySelectorAll('p, div, h1, h2, h3, h4, li');
            if (textNodes.length === 0) {
                contentDiv.textContent = (doc.body ? doc.body.textContent : doc.textContent) || "(No text content)";
            } else {
                textNodes.forEach(el => {
                    const txt = el.textContent.trim();
                    if (txt) {
                        const p = document.createElement('p');
                        p.textContent = txt;
                        contentDiv.appendChild(p);
                    }
                });
            }

            pageDiv.appendChild(contentDiv);
            this.contentContainer.appendChild(pageDiv);

            item.unload();
        }

        if (generation !== this.loadGeneration) return;
        this.updatePageInfo();
        this.showStatus('ePub loaded');
    }

    showLibrary(show) {
        if (show) {
            this.libraryView.style.display = 'flex';
            this.scrollContainer.style.display = 'none';
            this.zoomControls.style.display = 'none';
            this.backToLibBtn.style.display = 'none';
        } else {
            this.libraryView.style.display = 'none';
            this.scrollContainer.style.display = 'block';
            this.uploadBtn.style.display = 'inline-block';
            this.zoomControls.style.display = 'flex';
            this.backToLibBtn.style.display = 'inline-block';
        }
    }

    setupEventListeners() {
        this.backToLibBtn.addEventListener('click', () => this.returnToLibrary());

        this.uploadBtn.addEventListener('click', () => this.fileInput.click());
        this.fileInput.addEventListener('change', (e) => {
            if (e.target.files.length > 0) {
                this.handleFileSelection(e.target.files[0]);
            }
            e.target.value = '';
        });

        this.zoomInBtn.addEventListener('click', () => this.adjustZoom(CONFIG.zoomStep));
        this.zoomOutBtn.addEventListener('click', () => this.adjustZoom(-CONFIG.zoomStep));
        
        this.resetViewBtn.addEventListener('click', () => {
            this.currentZoom = CONFIG.defaultZoom;
            this.applyZoom();
        });

        this.scrollContainer.addEventListener('scroll', () => {
            if (this._scrollTicking) return;
            this._scrollTicking = true;
            requestAnimationFrame(() => {
                this._scrollTicking = false;
                this.updateCurrentPage();
            });
        }, { passive: true });

        this.scrollContainer.addEventListener('wheel', (e) => this.handleWheel(e), { passive: false });

        document.addEventListener('keydown', (e) => this.handleKeydown(e));
    }

    setupDragAndDrop() {
        const dropZone = this.dropZone;
        const overlay = this.readerDropOverlay;

        const hasFiles = (e) => {
            const dt = e.dataTransfer;
            if (!dt) return false;
            return Array.from(dt.types || []).includes('Files') ||
                (dt.files && dt.files.length > 0);
        };
        const setDragActive = (active) => {
            if (active) {
                if (this.libraryView.style.display !== 'none') {
                    dropZone.classList.add('drag-over');
                } else if (overlay) {
                    overlay.style.display = 'flex';
                    overlay.classList.add('drag-over');
                }
            } else {
                dropZone.classList.remove('drag-over');
                if (overlay) {
                    overlay.classList.remove('drag-over');
                    overlay.style.display = 'none';
                }
            }
        };

        dropZone.addEventListener('click', () => this.fileInput.click());
        dropZone.addEventListener('keydown', (e) => {
            if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault();
                this.fileInput.click();
            }
        });

        let dragDepth = 0;
        window.addEventListener('dragenter', (e) => {
            if (!hasFiles(e)) return;
            e.preventDefault();
            dragDepth++;
            setDragActive(true);
        }, false);
        window.addEventListener('dragover', (e) => {
            if (!hasFiles(e)) return;
            e.preventDefault();
            if (e.dataTransfer) e.dataTransfer.dropEffect = 'copy';
            setDragActive(true);
        }, false);
        window.addEventListener('dragleave', (e) => {
            if (!hasFiles(e)) return;
            e.preventDefault();
            dragDepth = Math.max(0, dragDepth - 1);
            if (dragDepth === 0) setDragActive(false);
        }, false);
        window.addEventListener('drop', (e) => {
            if (!hasFiles(e)) return;
            e.preventDefault();
            dragDepth = 0;
            setDragActive(false);
            const files = e.dataTransfer && e.dataTransfer.files;
            if (files && files.length > 0) {
                this.handleFileSelection(files[0]);
            }
        }, false);
    }

    isPdfFile(file) {
        return /\.pdf$/i.test(file.name) || file.type === 'application/pdf';
    }

    isEpubFile(file) {
        return /\.epub$/i.test(file.name) || file.type === 'application/epub+zip';
    }

    isSupportedFile(file) {
        return this.isEpubFile(file) || this.isPdfFile(file);
    }

    handleFileSelection(file) {
        if (!file) return;
        if (!this.isSupportedFile(file)) {
            this.fileInput.value = '';
            this.showStatus(`Unsupported file type: "${file.name}". Please choose a PDF or EPUB file.`, 'error');
            return;
        }
        this.showLibrary(false);
        this.loadFile(file);
    }

    async loadFile(file) {
        if (!this.isSupportedFile(file)) {
            this.showStatus(`Unsupported file type: "${file.name}". Please choose a PDF or EPUB file.`, 'error');
            return;
        }
        const generation = this.beginLoad();
        try {
            this.showLoading(true);

            if (this.isEpubFile(file)) {
                this.showStatus('Loading EPUB...');
                const arrayBuffer = await file.arrayBuffer();
                if (generation !== this.loadGeneration) return;
                await this.loadEpub(arrayBuffer, file.name, generation);
            } else {
                this.showStatus('Loading PDF...');
                const arrayBuffer = await file.arrayBuffer();
                if (generation !== this.loadGeneration) return;
                await this.loadPDFFromData(arrayBuffer, file.name, generation);
            }
        } catch (error) {
            if (generation !== this.loadGeneration) return;
            console.error(`Error loading ${file.name}:`, error);
            this.showStatus('Could not open this file.', 'error');
            this.showLibrary(true);
        } finally {
            if (generation === this.loadGeneration) {
                this.isLoading = false;
                this.showLoading(false);
            }
        }
    }

    async loadPDFFromData(arrayBuffer, name, generation = this.loadGeneration) {
        if (generation !== this.loadGeneration) return;
        const loadingTask = pdfjsLib.getDocument({
            data: arrayBuffer,
            isEvalSupported: false,
        });
        this.pdfLoadingTask = loadingTask;
        let pdf;
        try {
            pdf = await loadingTask.promise;
        } finally {
            if (this.pdfLoadingTask === loadingTask) this.pdfLoadingTask = null;
        }
        if (generation !== this.loadGeneration) {
            this.destroyQuietly(pdf);
            return;
        }
        this.pdf = pdf;
        this.totalPages = pdf.numPages;

        this.buildPlaceholders();
        this.updatePageInfo();
        this.updateCurrentPage();
        this.showStatus(`Loaded: ${name}`);
    }

    teardownPages() {
        if (this.renderObserver) this.renderObserver.disconnect();
        this.placeholders = [];
        this.renderTokens.clear();
        this.contentContainer.innerHTML = '';
    }

    returnToLibrary() {
        this.loadGeneration++;
        this.destroyCurrentBook();
        this.teardownPages();
        this.totalPages = 0;
        this.currentVisiblePage = 1;
        this.isLoading = false;
        this.updatePageInfo();
        this.scrollContainer.scrollTop = 0;
        this.showLoading(false);
        this.showStatus('Ready');
        this.showLibrary(true);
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
        if (!this.pdf || pageDiv.dataset.rendered === 'true' || pageDiv.dataset.rendering) return;

        const generation = this.loadGeneration;
        const token = (this.renderTokens.get(pageNum) || 0) + 1;
        this.renderTokens.set(pageNum, token);
        pageDiv.dataset.rendering = String(token);

        try {
            const page = await this.pdf.getPage(pageNum);
            const textContent = await page.getTextContent();

            if (generation !== this.loadGeneration || this.renderTokens.get(pageNum) !== token) return;

            const contentDiv = pageDiv.querySelector('.page-content');
            if (!contentDiv) return;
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

            pageDiv.style.minHeight = '';
            pageDiv.dataset.rendered = 'true';
        } catch (error) {
            if (generation !== this.loadGeneration) return;
            console.error(`Error rendering page ${pageNum}:`, error);
        } finally {
            if (pageDiv.dataset.rendering === String(token)) {
                delete pageDiv.dataset.rendering;
            }
        }
    }

    unloadPage(pageNum, pageDiv) {
        const wasRendering = pageDiv.dataset.rendering !== undefined;
        const wasRendered = pageDiv.dataset.rendered === 'true';
        if (!wasRendering && !wasRendered) return;

        this.renderTokens.set(pageNum, (this.renderTokens.get(pageNum) || 0) + 1);
        if (wasRendering) delete pageDiv.dataset.rendering;
        if (!wasRendered) return;

        const height = pageDiv.getBoundingClientRect().height;
        pageDiv.style.minHeight = `${Math.round(height)}px`;
        const contentDiv = pageDiv.querySelector('.page-content');
        if (contentDiv) contentDiv.innerHTML = '';
        pageDiv.dataset.rendered = 'false';
    }

    setupObservers() {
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

    groupTextIntoParagraphs(textItems) {
        const paragraphs = [];
        let currentParagraph = [];
        for (let i = 0; i < textItems.length; i++) {
            const item = textItems[i];
            const str = item.str.trim();
            if (!str) {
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
        if (currentParagraph.length > 0) paragraphs.push(currentParagraph.join(' '));
        return paragraphs;
    }

    isNewParagraph(current, next) {
        if (!next) return false;
        const yDiff = Math.abs((next.transform[5] || 0) - (current.transform[5] || 0));
        return yDiff > 20;
    }

    handleKeydown(e) {
        if (e.target && /^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName)) return;
        const inReader = this.scrollContainer.style.display !== 'none';
        if (e.key === 'Escape' && inReader) {
            this.returnToLibrary();
            return;
        }
        if (!inReader) return;
        switch (e.key) {
            case 'ArrowDown': this.scrollContainer.scrollBy({ top: 80 }); break;
            case 'ArrowUp': this.scrollContainer.scrollBy({ top: -80 }); break;
            case 'PageDown': this.scrollContainer.scrollBy({ top: this.scrollContainer.clientHeight * 0.9 }); break;
            case 'PageUp': this.scrollContainer.scrollBy({ top: -this.scrollContainer.clientHeight * 0.9 }); break;
            case 'Home': this.scrollToPage(1); break;
            case 'End': this.scrollToPage(this.totalPages); break;
        }
    }

    scrollToPage(pageNum) {
        if (pageNum < 1 || pageNum > this.placeholders.length || !this.placeholders.length) return;
        const target = this.placeholders[pageNum - 1];
        this.currentVisiblePage = pageNum;
        this.updatePageInfo();
        this.scrollContainer.scrollTo({
            top: Math.max(0, target.offsetTop + this.contentContainer.offsetTop - 16),
            behavior: 'smooth',
        });
    }

    handleWheel(e) {
        if (!e.ctrlKey) return;
        e.preventDefault();
        this.adjustZoom(e.deltaY < 0 ? CONFIG.zoomStep : -CONFIG.zoomStep);
    }

    updateCurrentPage() {
        if (this.totalPages === 0) return;
        const scrollTop = this.scrollContainer.scrollTop;
        const probe = scrollTop + 120;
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

    adjustZoom(delta) {
        const newZoom = Math.max(CONFIG.minZoom, Math.min(CONFIG.maxZoom, this.currentZoom + delta));
        if (Math.abs(newZoom - this.currentZoom) < 0.001) return;
        this.currentZoom = newZoom;
        this.applyZoom();
    }

    applyZoom() {
        document.documentElement.style.setProperty('--reading-zoom', this.currentZoom);
        this.zoomLevelEl.textContent = `${Math.round(this.currentZoom * 100)}%`;
        this.zoomOutBtn.disabled = this.currentZoom <= CONFIG.minZoom + 0.001;
        this.zoomInBtn.disabled = this.currentZoom >= CONFIG.maxZoom - 0.001;
    }
}

// Initialize
document.addEventListener('DOMContentLoaded', () => {
    if (!window.pdfjsLib) {
        const status = document.querySelector('#statusMessage');
        if (status) status.textContent = 'PDF engine failed to load.';
        return;
    }
    new PDFReader();
});