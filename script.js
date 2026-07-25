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
        this.booksGrid = document.getElementById('booksGrid');
        this.zoomControls = document.getElementById('zoomControls');

        // State
        this.pdf = null;
        this.epub = null;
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
            const icon = book.type === 'epub' ? '📖' : '📕';
            
            card.innerHTML = `
                <div>
                    <div class="book-icon">${icon}</div>
                    <div class="book-info">
                        <h3>${book.title}</h3>
                        <span>${book.type.toUpperCase()}</span>
                    </div>
                </div>
                <div style="margin-top:1rem; color:#2b6cb0; font-weight:500;">Read Book &rarr;</div>
            `;
            
            card.addEventListener('click', () => this.loadBookFromLibrary(book.file, book.type));
            this.booksGrid.appendChild(card);
        });
    }

    async loadBookFromLibrary(url, type) {
        this.showLibrary(false); 
        
        try {
            this.isLoading = true;
            this.showLoading(true);
            this.showStatus('Loading book...');
            this.contentContainer.innerHTML = '';
            this.placeholders = [];

            if (type === 'pdf') {
                await this.loadPDFFromUrl(url);
            } else if (type === 'epub') {
                await this.loadEpubFromUrl(url);
            }
        } catch (error) {
            console.error(error);
            this.showStatus('Error loading book. Check console for details.', 'error');
            this.showLibrary(true);
        } finally {
            this.isLoading = false;
            this.showLoading(false);
        }
    }

    async loadPDFFromUrl(url) {
        try {
            const response = await fetch(url);
            if (!response.ok) throw new Error("Network response was not ok");
            const arrayBuffer = await response.arrayBuffer();
            
            this.pdf = await pdfjsLib.getDocument({ data: arrayBuffer }).promise;
            this.totalPages = this.pdf.numPages;
            this.buildPlaceholders();
            this.showStatus('Book loaded successfully');
        } catch (err) {
            throw err;
        }
    }

    async loadEpubFromUrl(url) {
        if (!window.ePub) throw new Error("ePub.js library not loaded");
        
        this.showStatus('Parsing ePub...');
        
        // FIXED: Pass URL directly to ePub.js instead of manual fetch
        const book = ePub(url);
        await book.ready;
        
        const spine = book.spine;
        let chapterCount = 0;
        const totalChapters = spine.spineItems.length;
        this.totalPages = totalChapters;

        for (const item of spine.spineItems) {
            chapterCount++;
            this.showStatus(`Processing chapter ${chapterCount} of ${totalChapters}`);
            
            const doc = await item.load(book.load.bind(book));
            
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

        this.showStatus('ePub loaded');
    }

    showLibrary(show) {
        if (show) {
            this.libraryView.style.display = 'flex';
            this.scrollContainer.style.display = 'none';
            this.uploadBtn.style.display = 'none';
            this.zoomControls.style.display = 'none';
            this.backToLibBtn.style.display = 'none';
        } else {
            this.libraryView.style.display = 'none';
            this.scrollContainer.style.display = 'block';
            this.uploadBtn.style.display = 'block';
            this.zoomControls.style.display = 'flex';
            this.backToLibBtn.style.display = 'block';
        }
    }

    setupEventListeners() {
        this.backToLibBtn.addEventListener('click', () => {
            this.pdf = null;
            this.contentContainer.innerHTML = '';
            this.showLibrary(true);
        });

        this.uploadBtn.addEventListener('click', () => this.fileInput.click());
        this.fileInput.addEventListener('change', (e) => {
            if (e.target.files.length > 0) {
                this.showLibrary(false);
                this.loadPDF(e.target.files[0]);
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

        document.addEventListener('keydown', (e) => this.handleKeydown(e));
    }

    setupDragAndDrop() {
        const dropZone = this.dropZone;
        const self = this;
        
        ['dragenter', 'dragover', 'dragleave', 'drop'].forEach(eventName => {
            dropZone.addEventListener(eventName, preventDefaults, false);
            document.body.addEventListener(eventName, preventDefaults, false);
        });

        function preventDefaults(e) {
            e.preventDefault();
            e.stopPropagation();
        }

        ['dragenter', 'dragover'].forEach(eventName => {
            dropZone.addEventListener(eventName, () => dropZone.classList.add('drag-over'), false);
        });

        ['dragleave', 'drop'].forEach(eventName => {
            dropZone.addEventListener(eventName, () => dropZone.classList.remove('drag-over'), false);
        });

        dropZone.addEventListener('drop', (e) => {
            const dt = e.dataTransfer;
            const files = dt.files;
            if (files.length > 0) {
                self.showLibrary(false);
                self.loadPDF(files[0]);
            }
        }, false);
    }

    async loadPDF(file) {
        this.teardownPages();
        this.totalPages = 0;
        try {
            this.isLoading = true;
            this.showLoading(true);
            this.showStatus('Loading PDF...');

            const arrayBuffer = await file.arrayBuffer();
            this.pdf = await pdfjsLib.getDocument({ data: arrayBuffer }).promise;
            this.totalPages = this.pdf.numPages;

            this.buildPlaceholders();
            this.updatePageInfo();
            this.showStatus(`Loaded: ${file.name}`);
        } catch (error) {
            console.error('Error loading PDF:', error);
            this.showStatus('Could not open this PDF.', 'error');
            this.showLibrary(true);
        } finally {
            this.isLoading = false;
            this.showLoading(false);
        }
    }

    teardownPages() {
        if (this.renderObserver) this.renderObserver.disconnect();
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

            pageDiv.style.minHeight = '';
            pageDiv.dataset.rendered = 'true';
        } catch (error) {
            console.error(`Error rendering page ${pageNum}:`, error);
        } finally {
            delete pageDiv.dataset.rendering;
        }
    }

    unloadPage(pageNum, pageDiv) {
        if (pageDiv.dataset.rendered !== 'true') return;
        this.renderTokens.set(pageNum, (this.renderTokens.get(pageNum) || 0) + 1);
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
        if (e.key === 'ArrowDown') this.scrollContainer.scrollBy({ top: 80 });
        if (e.key === 'ArrowUp') this.scrollContainer.scrollBy({ top: -80 });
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