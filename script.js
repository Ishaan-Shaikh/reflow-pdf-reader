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

// --- SAFE EPUB CHAPTER CONTENT BUILDER ---
const EPUB_SKIP_TAGS = new Set([
    'HEAD', 'TITLE', 'META', 'LINK', 'BASE', 'SCRIPT', 'STYLE', 'NOSCRIPT',
    'TEMPLATE', 'SVG', 'IMG', 'PICTURE', 'IFRAME', 'OBJECT', 'EMBED', 'VIDEO',
    'AUDIO', 'CANVAS', 'SOURCE', 'TRACK', 'MAP', 'AREA', 'INPUT', 'BUTTON',
    'SELECT', 'TEXTAREA', 'FORM',
]);

const EPUB_BLOCK_TAGS = new Set([
    'HTML', 'BODY', 'DIV', 'SECTION', 'ARTICLE', 'MAIN', 'HEADER', 'FOOTER',
    'ASIDE', 'NAV', 'ADDRESS', 'P', 'H1', 'H2', 'H3', 'H4', 'H5', 'H6',
    'UL', 'OL', 'LI', 'BLOCKQUOTE', 'PRE', 'HR', 'FIGURE', 'FIGCAPTION',
    'TABLE', 'THEAD', 'TBODY', 'TFOOT', 'TR', 'TD', 'TH', 'CAPTION', 'DL',
    'DT', 'DD', 'DETAILS', 'SUMMARY', 'FIELDSET', 'LEGEND', 'HGROUP', 'CENTER',
]);

const EPUB_OUTPUT_TAGS = {
    H1: 'h1', H2: 'h2', H3: 'h3', H4: 'h4', H5: 'h5', H6: 'h6',
    P: 'p', UL: 'ul', OL: 'ol', LI: 'li', BLOCKQUOTE: 'blockquote',
    PRE: 'pre', HR: 'hr', FIGURE: 'figure', FIGCAPTION: 'figcaption',
};

function epubOutputTag(tagName) {
    if (EPUB_OUTPUT_TAGS[tagName]) return EPUB_OUTPUT_TAGS[tagName];
    if (['TD', 'TH', 'DT', 'DD', 'ADDRESS', 'SUMMARY', 'LEGEND', 'CAPTION'].includes(tagName)) {
        return 'p';
    }
    return 'div';
}

function buildEpubChapterFragment(sourceDoc, targetDoc = document) {
    const fragment = targetDoc.createDocumentFragment();
    const root = sourceDoc && (sourceDoc.body || sourceDoc.documentElement || sourceDoc);
    if (!root) return fragment;

    const tagOf = (node) => (node && node.tagName ? node.tagName.toUpperCase() : '');

    const isSkipped = (node) => {
        if (!node || node.nodeType !== 1) return false;
        if (EPUB_SKIP_TAGS.has(tagOf(node))) return true;
        if (node.hasAttribute && node.hasAttribute('hidden')) return true;
        return false;
    };

    const isBlock = (node) => node && node.nodeType === 1 && EPUB_BLOCK_TAGS.has(tagOf(node));

    const containsBlock = (node) => {
        if (!node || node.nodeType !== 1 || isSkipped(node)) return false;
        for (const child of node.childNodes) {
            if (child.nodeType === 1 && (isBlock(child) || containsBlock(child))) return true;
        }
        return false;
    };

    const inlineText = (node) => {
        if (!node) return '';
        if (node.nodeType === 3) return node.nodeValue || '';
        if (node.nodeType !== 1 || isSkipped(node)) return '';
        if (tagOf(node) === 'BR') return ' ';
        let out = '';
        for (const child of node.childNodes) {
            if (child.nodeType === 1 && isBlock(child)) {
                out += ` ${inlineText(child)} `;
            } else {
                out += inlineText(child);
            }
        }
        return out;
    };

    const normalize = (text) => text.replace(/\u00a0/g, ' ').replace(/\s+/g, ' ').trim();

    const makeTextElement = (tag, text) => {
        const el = targetDoc.createElement(tag);
        el.textContent = text;
        return el;
    };

    const processContainer = (node, target) => {
        let buffer = '';
        const targetTag = tagOf(target);
        const flush = () => {
            const text = normalize(buffer);
            buffer = '';
            if (!text) return;
            if (targetTag === 'UL' || targetTag === 'OL') {
                target.appendChild(makeTextElement('li', text));
            } else {
                target.appendChild(makeTextElement('p', text));
            }
        };

        for (const child of node.childNodes) {
            if (child.nodeType === 3) {
                buffer += child.nodeValue || '';
                continue;
            }
            if (child.nodeType !== 1 || isSkipped(child)) continue;
            const tag = tagOf(child);
            if (tag === 'BR') {
                buffer += ' ';
                continue;
            }
            if (isBlock(child) || containsBlock(child)) {
                flush();
                appendBlock(child, target);
            } else {
                buffer += inlineText(child);
            }
        }
        flush();
    };

    const appendBlock = (node, target) => {
        if (!node || node.nodeType !== 1 || isSkipped(node)) return;
        const tag = tagOf(node);
        if (tag === 'HR') {
            target.appendChild(targetDoc.createElement('hr'));
            return;
        }
        if (containsBlock(node)) {
            const outTag = epubOutputTag(tag);
            const containerTag = (outTag === 'p' || outTag === 'h1' || outTag === 'h2' ||
                outTag === 'h3' || outTag === 'h4' || outTag === 'h5' || outTag === 'h6')
                ? 'div'
                : outTag;
            const container = targetDoc.createElement(containerTag);
            processContainer(node, container);
            if (container.childNodes.length > 0) {
                target.appendChild(container);
            }
            return;
        }

        if (tag === 'UL' || tag === 'OL') return;
        const text = normalize(inlineText(node));
        if (!text) return;
        target.appendChild(makeTextElement(epubOutputTag(tag), text));
    };

    processContainer(root, fragment);
    return fragment;
}

class PDFReader {
    constructor() {
        // DOM Elements
        this.libraryView = document.getElementById('libraryView');
        this.scrollContainer = document.getElementById('scrollContainer');
        this.contentContainer = document.getElementById('contentContainer');
        this.loadingIndicator = document.getElementById('loadingIndicator');
        this.loadingText = document.getElementById('loadingText');
        this.pageInfo = document.getElementById('pageInfo');
        this.statusMessage = document.getElementById('statusMessage');
        this.zoomLevelEl = document.getElementById('zoomLevel');
        this.zoomInBtn = document.getElementById('zoomIn');
        this.zoomOutBtn = document.getElementById('zoomOut');
        this.resetViewBtn = document.getElementById('resetView');
        this.backToLibBtn = document.getElementById('backToLibrary');
        this.uploadBtn = document.getElementById('uploadBtn');
        this.themeToggle = document.getElementById('themeToggle');
        this.fileInput = document.getElementById('fileInput');
        this.dropZone = document.getElementById('dropZone');
        this.readerDropOverlay = document.getElementById('readerDropOverlay');
        this.booksGrid = document.getElementById('booksGrid');
        this.zoomControls = document.getElementById('zoomControls');

        // State
        this.pdf = null;
        this.pdfLoadingTask = null;
        this.epub = null;
        this.epubSpineItems = [];
        this.bookType = null;
        this.loadGeneration = 0;
        this.totalPages = 0;
        this.currentZoom = CONFIG.defaultZoom;
        this.currentVisiblePage = 1;
        this.isLoading = false;
        this.placeholders = [];
        this.renderTokens = new Map();
        this._scrollTicking = false;
        this.currentBookKey = null;
        this.currentBookName = null;
        this.currentBookSize = 0;
        this._saveTimer = null;
        this._zoomAnchorRaf = null;
        this._zoomAnchorTimer = null;
        this._zoomAnchorToken = 0;
        this._pendingJump = null;
        this._pendingJumpAlign = null;
        this.explicitTheme = null;
        this.darkModeQuery = null;

        // Initialize PDF.js
        if (window.pdfjsLib) {
            pdfjsLib.GlobalWorkerOptions.workerSrc = 
                'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js';
        }

        this.initTheme();
        this.applyZoom({ preservePosition: false, clearPlaceholderHeights: false, save: false });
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
        this.saveReadingState();
        this.clearScheduledSave();
        this.clearZoomAnchorAdjustments();
        this.clearPendingPageJump();
        this.currentBookKey = null;
        const generation = ++this.loadGeneration;
        this.destroyCurrentBook();
        this.teardownPages();
        this.bookType = null;
        this.epubSpineItems = [];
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
        this.epubSpineItems = [];
    }

    readStorage(key) {
        try {
            const raw = window.localStorage.getItem(key);
            if (raw === null) return null;
            return JSON.parse(raw);
        } catch (error) {
            return null;
        }
    }

    writeStorage(key, value) {
        try {
            window.localStorage.setItem(key, JSON.stringify(value));
        } catch (error) {
            // localStorage may be unavailable or full; reading should still work.
        }
    }

    makeBookKey(name, size) {
        return `reflow-reader:book:${encodeURIComponent(name || 'Untitled')}:${size || 0}`;
    }

    getSourceSize(source) {
        if (source && Number.isFinite(source.byteLength)) return source.byteLength;
        if (source && Number.isFinite(source.size)) return source.size;
        return 0;
    }

    prepareBook(name, size) {
        this.currentBookName = name || 'Untitled';
        this.currentBookSize = Number.isFinite(Number(size)) ? Number(size) : 0;
        this.currentBookKey = this.makeBookKey(this.currentBookName, this.currentBookSize);

        const saved = this.readStorage(this.currentBookKey);
        let zoom = CONFIG.defaultZoom;
        if (saved && typeof saved === 'object' && Number.isFinite(saved.zoom)) {
            zoom = Math.max(CONFIG.minZoom, Math.min(CONFIG.maxZoom, saved.zoom));
        }
        this.currentZoom = zoom;
        this.applyZoom({ preservePosition: false, clearPlaceholderHeights: false, save: false });
        return (saved && typeof saved === 'object') ? saved : null;
    }

    restoreReadingPosition(saved) {
        if (!saved || !this.placeholders.length) return;
        let top = 0;
        const page = Number(saved.page);
        if (Number.isFinite(page) && page >= 1 && page <= this.placeholders.length) {
            const target = this.placeholders[page - 1];
            const offset = Number.isFinite(saved.offset) ? saved.offset : 0;
            top = target.offsetTop + offset;
        } else if (Number.isFinite(saved.scrollTop)) {
            top = saved.scrollTop;
        }
        this.scrollContainer.scrollTop = Math.max(0, top);
        this.updateCurrentPage();
    }

    saveReadingState() {
        if (!this.currentBookKey) return;
        const scrollTop = this.scrollContainer.scrollTop;
        let page = this.currentVisiblePage;
        let offset = scrollTop;
        if (this.placeholders.length > 0) {
            const probe = scrollTop + 120;
            let index = 0;
            for (let i = 0; i < this.placeholders.length; i++) {
                if (this.placeholders[i].offsetTop <= probe) {
                    index = i;
                } else {
                    break;
                }
            }
            page = index + 1;
            offset = scrollTop - this.placeholders[index].offsetTop;
        }
        this.writeStorage(this.currentBookKey, {
            zoom: this.currentZoom,
            page,
            offset,
            scrollTop,
        });
    }

    scheduleSaveReadingState() {
        if (!this.currentBookKey) return;
        if (this._saveTimer) clearTimeout(this._saveTimer);
        this._saveTimer = setTimeout(() => {
            this._saveTimer = null;
            this.saveReadingState();
        }, 200);
    }

    clearScheduledSave() {
        if (this._saveTimer) {
            clearTimeout(this._saveTimer);
            this._saveTimer = null;
        }
    }

    initTheme() {
        if (window.matchMedia) {
            this.darkModeQuery = window.matchMedia('(prefers-color-scheme: dark)');
        }
        const saved = this.readStorage('reflow-reader:theme');
        this.explicitTheme = (saved === 'light' || saved === 'dark') ? saved : null;
        this.applyTheme();

        if (this.darkModeQuery) {
            const onChange = () => {
                if (!this.explicitTheme) this.applyTheme();
            };
            if (this.darkModeQuery.addEventListener) {
                this.darkModeQuery.addEventListener('change', onChange);
            } else if (this.darkModeQuery.addListener) {
                this.darkModeQuery.addListener(onChange);
            }
        }
        if (this.themeToggle) {
            this.themeToggle.addEventListener('click', () => this.toggleTheme());
        }
    }

    isDarkTheme() {
        if (this.explicitTheme) return this.explicitTheme === 'dark';
        if (this.darkModeQuery) return this.darkModeQuery.matches;
        return !!(window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches);
    }

    applyTheme() {
        if (this.explicitTheme) {
            document.documentElement.dataset.theme = this.explicitTheme;
        } else {
            document.documentElement.removeAttribute('data-theme');
        }
        if (this.themeToggle) {
            const dark = this.isDarkTheme();
            this.themeToggle.textContent = dark ? '☀️ Light' : '🌙 Dark';
            this.themeToggle.setAttribute('aria-pressed', dark ? 'true' : 'false');
            this.themeToggle.setAttribute('aria-label', dark ? 'Switch to light mode' : 'Switch to dark mode');
        }
    }

    toggleTheme() {
        this.explicitTheme = this.isDarkTheme() ? 'light' : 'dark';
        this.writeStorage('reflow-reader:theme', this.explicitTheme);
        this.applyTheme();
    }

    createEpubError(kind, detail) {
        const message = kind === 'drm'
            ? 'This EPUB is DRM-protected and cannot be opened.'
            : 'This EPUB is corrupted or is not a valid EPUB file.';
        const error = new Error(detail ? `${message} (${detail})` : message);
        error.code = kind === 'drm' ? 'EPUB_DRM' : 'EPUB_CORRUPTED';
        error.userMessage = message;
        return error;
    }

    normalizeEpubError(error) {
        if (error && error.userMessage) return error;
        const message = String((error && (error.message || error)) || '');
        if (/drm|encrypt|decrypt|rights/i.test(message)) {
            return this.createEpubError('drm', message);
        }
        return this.createEpubError('corrupted', message);
    }

    getLoadErrorMessage(error, format = this.bookType) {
        if (error && error.userMessage) return error.userMessage;
        const name = error && error.name ? String(error.name) : '';
        const message = error && error.message ? String(error.message) : String(error || '');

        if (format === 'epub') {
            const normalized = this.normalizeEpubError(error);
            return normalized.userMessage;
        }
        if (name === 'PasswordException' || (error && (error.code === 1 || error.code === 2)) ||
            /password/i.test(message)) {
            if (error && error.code === 2) {
                return 'This PDF is password-protected (the supplied password is incorrect).';
            }
            return 'This PDF is password-protected and cannot be opened.';
        }
        if (name === 'InvalidPDFException' ||
            /invalid pdf|invalid pdf structure|missing pdf header|not a pdf|corrupt/i.test(message)) {
            return 'This PDF appears to be corrupted or is not a valid PDF file.';
        }
        if (name === 'MissingPDFException' ||
            /missing pdf|network response was not ok|failed to fetch|load failed|networkerror/i.test(message)) {
            return 'Could not load the PDF file. Check that the file is available and try again.';
        }
        return 'Could not open this PDF file.';
    }

    async validateEpubArchive(source) {
        if (!window.JSZip) {
            const error = new Error('JSZip library not loaded');
            error.userMessage = 'EPUB support failed to load. Check your connection and reload the page.';
            throw error;
        }
        let zip;
        try {
            zip = await window.JSZip.loadAsync(source);
        } catch (error) {
            throw this.createEpubError('corrupted', error && error.message);
        }

        const names = Object.keys(zip.files || {});
        const lower = names.map((name) => name.toLowerCase());
        if (!lower.includes('meta-inf/container.xml') || !lower.some((name) => name.endsWith('.opf'))) {
            throw this.createEpubError('corrupted', 'missing container or package document');
        }
        if (lower.some((name) => name === 'meta-inf/rights.xml' || name.endsWith('/meta-inf/rights.xml'))) {
            throw this.createEpubError('drm', 'rights management file present');
        }
        const encryptionName = names.find((name) => {
            const n = name.toLowerCase();
            return n === 'meta-inf/encryption.xml' || n.endsWith('/meta-inf/encryption.xml');
        });
        if (encryptionName) {
            let xml = '';
            try {
                xml = await zip.file(encryptionName).async('string');
            } catch (error) {
                throw this.createEpubError('corrupted', error && error.message);
            }
            const hasEncryptedData = /<(?:\w+:)?EncryptedData\b/i.test(xml);
            const hasEncryptedKey = /<(?:\w+:)?EncryptedKey\b/i.test(xml);
            const usesXmlEnc = /xmlenc#(?:aes|tripledes|rsa|kw|dsa)/i.test(xml);
            const onlyFontObfuscation = hasEncryptedData && !hasEncryptedKey && !usesXmlEnc &&
                /(?:idpf\.org\/2008\/embedding|ns\.adobe\.com\/pdf\/enc#RC)/i.test(xml);
            if (hasEncryptedKey || (hasEncryptedData && !onlyFontObfuscation)) {
                throw this.createEpubError('drm', 'encrypted content in encryption.xml');
            }
        }
    }

    async loadBookFromLibrary(url, type) {
        this.showLibrary(false);
        const generation = this.beginLoad();

        try {
            this.showLoading(true, type === 'epub' ? 'Loading chapters...' : 'Loading pages...');
            this.showStatus('Loading book...');

            if (type === 'pdf') {
                await this.loadPDFFromUrl(url, generation);
            } else if (type === 'epub') {
                await this.loadEpubFromUrl(url, generation);
            }
        } catch (error) {
            if (generation !== this.loadGeneration) return;
            console.error(error);
            this.showStatus(this.getLoadErrorMessage(error, type), 'error');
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
        if (!window.ePub) {
            const error = new Error('ePub.js library not loaded');
            error.userMessage = 'EPUB support failed to load. Check your connection and reload the page.';
            throw error;
        }

        this.showStatus('Opening EPUB...');
        try {
            await this.validateEpubArchive(source);
            if (generation !== this.loadGeneration) return;

            const book = ePub(source);
            this.epub = book;
            await book.ready;
            if (generation !== this.loadGeneration) return;

            const items = (book.spine && Array.isArray(book.spine.spineItems))
                ? book.spine.spineItems.slice()
                : [];
            if (items.length === 0) {
                throw this.createEpubError('corrupted', 'no spine items found');
            }

            this.epubSpineItems = items;
            this.bookType = 'epub';
            this.totalPages = items.length;
            const saved = this.prepareBook(name || 'EPUB', this.getSourceSize(source));
            this.buildPlaceholders();
            this.updatePageInfo();
            this.restoreReadingPosition(saved);
            this.updateCurrentPage();
            this.showStatus(`Loaded: ${name || 'EPUB'}`);
        } catch (error) {
            if (generation !== this.loadGeneration) return;
            const normalized = this.normalizeEpubError(error);
            if (this.epub) {
                this.destroyQuietly(this.epub);
                this.epub = null;
            }
            this.epubSpineItems = [];
            throw normalized;
        }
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
                this.scheduleSaveReadingState();
            });
        }, { passive: true });

        this.scrollContainer.addEventListener('wheel', (e) => {
            if (!e.ctrlKey) this.clearPendingPageJump();
            this.handleWheel(e);
        }, { passive: false });
        this.scrollContainer.addEventListener('pointerdown', () => this.clearPendingPageJump(), { passive: true });
        this.scrollContainer.addEventListener('touchstart', () => this.clearPendingPageJump(), { passive: true });

        document.addEventListener('keydown', (e) => this.handleKeydown(e));
        window.addEventListener('beforeunload', () => this.saveReadingState());
        window.addEventListener('pagehide', () => this.saveReadingState());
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
        const isEpub = this.isEpubFile(file);
        try {
            this.showLoading(true, isEpub ? 'Loading chapters...' : 'Loading pages...');

            if (isEpub) {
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
            this.showStatus(this.getLoadErrorMessage(error, isEpub ? 'epub' : 'pdf'), 'error');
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
        } catch (error) {
            this.destroyQuietly(loadingTask);
            throw error;
        } finally {
            if (this.pdfLoadingTask === loadingTask) this.pdfLoadingTask = null;
        }
        if (generation !== this.loadGeneration) {
            this.destroyQuietly(pdf);
            return;
        }
        this.pdf = pdf;
        this.bookType = 'pdf';
        this.totalPages = pdf.numPages;
        const saved = this.prepareBook(name || 'PDF', this.getSourceSize(arrayBuffer));

        this.buildPlaceholders();
        this.updatePageInfo();
        this.restoreReadingPosition(saved);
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
        this.saveReadingState();
        this.clearScheduledSave();
        this.clearZoomAnchorAdjustments();
        this.clearPendingPageJump();
        this.currentBookKey = null;
        this.loadGeneration++;
        this.destroyCurrentBook();
        this.teardownPages();
        this.bookType = null;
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
        const isEpub = this.bookType === 'epub';
        const unitLabel = isEpub ? 'Chapter' : 'Page';

        for (let pageNum = 1; pageNum <= this.totalPages; pageNum++) {
            const pageDiv = document.createElement('div');
            pageDiv.className = 'page-container';
            pageDiv.dataset.page = pageNum;
            pageDiv.dataset.rendered = 'false';
            pageDiv.style.minHeight = `${estimate}px`;

            const pageNumberDiv = document.createElement('div');
            pageNumberDiv.className = 'page-number';
            pageNumberDiv.textContent = `${unitLabel} ${pageNum} of ${this.totalPages}`;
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
        if (pageDiv.dataset.rendered === 'true' || pageDiv.dataset.rendering) return;
        if (this.bookType === 'epub' && !this.epub) return;
        if (this.bookType === 'pdf' && !this.pdf) return;

        const generation = this.loadGeneration;
        const token = (this.renderTokens.get(pageNum) || 0) + 1;
        this.renderTokens.set(pageNum, token);
        pageDiv.dataset.rendering = String(token);

        try {
            let rendered = false;
            if (this.bookType === 'epub') {
                rendered = await this.renderEpubChapter(pageNum, pageDiv, generation, token);
            } else if (this.bookType === 'pdf') {
                rendered = await this.renderPdfPage(pageNum, pageDiv, generation, token);
            }
            if (!rendered) return;
            if (generation !== this.loadGeneration || this.renderTokens.get(pageNum) !== token) return;

            pageDiv.style.minHeight = '';
            pageDiv.dataset.rendered = 'true';
            if (this._pendingJumpAlign) this._pendingJumpAlign();
        } catch (error) {
            if (generation !== this.loadGeneration) return;
            console.error(`Error rendering ${this.bookType === 'epub' ? 'chapter' : 'page'} ${pageNum}:`, error);
            if (this.bookType === 'epub' && this.renderTokens.get(pageNum) === token) {
                const contentDiv = pageDiv.querySelector('.page-content');
                if (contentDiv) {
                    contentDiv.textContent = this.getLoadErrorMessage(error, 'epub');
                    pageDiv.style.minHeight = '';
                    pageDiv.dataset.rendered = 'true';
                }
            }
        } finally {
            if (pageDiv.dataset.rendering === String(token)) {
                delete pageDiv.dataset.rendering;
            }
        }
    }

    async renderPdfPage(pageNum, pageDiv, generation, token) {
        if (!this.pdf || generation !== this.loadGeneration) return false;
        const page = await this.pdf.getPage(pageNum);
        const textContent = await page.getTextContent();
        if (generation !== this.loadGeneration || this.renderTokens.get(pageNum) !== token) return false;

        const contentDiv = pageDiv.querySelector('.page-content');
        if (!contentDiv) return false;
        contentDiv.innerHTML = '';

        const paragraphs = window.PDFParagraphs
            ? window.PDFParagraphs.groupTextIntoParagraphs(textContent.items)
            : [];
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
        return true;
    }

    async renderEpubChapter(pageNum, pageDiv, generation, token) {
        if (!this.epub || generation !== this.loadGeneration) return false;
        const item = this.epubSpineItems[pageNum - 1];
        if (!item) return false;

        let doc;
        try {
            doc = await item.load(this.epub.load.bind(this.epub));
        } catch (error) {
            if (generation !== this.loadGeneration) return false;
            throw this.normalizeEpubError(error);
        }

        if (generation !== this.loadGeneration || this.renderTokens.get(pageNum) !== token || !this.epub) {
            try { item.unload(); } catch (error) { /* ignore */ }
            return false;
        }

        const contentDiv = pageDiv.querySelector('.page-content');
        if (!contentDiv) {
            try { item.unload(); } catch (error) { /* ignore */ }
            return false;
        }

        const contentFragment = buildEpubChapterFragment(doc);
        if (generation !== this.loadGeneration || this.renderTokens.get(pageNum) !== token) {
            try { item.unload(); } catch (error) { /* ignore */ }
            return false;
        }

        contentDiv.replaceChildren(contentFragment);
        if (contentDiv.childNodes.length === 0) {
            const empty = document.createElement('p');
            empty.className = 'page-empty';
            empty.textContent = '(This chapter has no readable text.)';
            contentDiv.appendChild(empty);
        }
        try { item.unload(); } catch (error) { /* ignore */ }
        return true;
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

    handleKeydown(e) {
        if (e.target && /^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName)) return;
        const inReader = this.scrollContainer.style.display !== 'none';
        if (e.key === 'Escape' && inReader) {
            this.returnToLibrary();
            return;
        }
        if (!inReader) return;
        switch (e.key) {
            case 'ArrowDown': this.clearPendingPageJump(); this.scrollContainer.scrollBy({ top: 80 }); break;
            case 'ArrowUp': this.clearPendingPageJump(); this.scrollContainer.scrollBy({ top: -80 }); break;
            case 'PageDown': this.clearPendingPageJump(); this.scrollContainer.scrollBy({ top: this.scrollContainer.clientHeight * 0.9 }); break;
            case 'PageUp': this.clearPendingPageJump(); this.scrollContainer.scrollBy({ top: -this.scrollContainer.clientHeight * 0.9 }); break;
            case 'Home': this.scrollToPage(1); break;
            case 'End': this.scrollToPage(this.totalPages); break;
        }
    }

    clearPendingPageJump() {
        const jump = this._pendingJump;
        if (!jump) return;
        this._pendingJump = null;
        this._pendingJumpAlign = null;
        if (jump.raf) cancelAnimationFrame(jump.raf);
        if (jump.timer) clearTimeout(jump.timer);
    }

    scrollToPage(pageNum) {
        if (pageNum < 1 || pageNum > this.placeholders.length || !this.placeholders.length) return;
        this.clearPendingPageJump();

        const generation = this.loadGeneration;
        const jump = { raf: null, timer: null };
        const align = () => {
            if (this._pendingJump !== jump) return;
            if (generation !== this.loadGeneration) {
                this.clearPendingPageJump();
                return;
            }
            const target = this.placeholders[pageNum - 1];
            if (!target) return;
            const top = Math.max(0, target.offsetTop + this.contentContainer.offsetTop - 16);
            if (Math.abs(this.scrollContainer.scrollTop - top) > 0.5) {
                // Jump instantly so rendered neighbour heights cannot shift the target
                // while a smooth scroll is in progress.
                this.scrollContainer.scrollTop = top;
            }
            this.currentVisiblePage = pageNum;
            this.updatePageInfo();
        };

        this._pendingJump = jump;
        this._pendingJumpAlign = align;
        this.currentVisiblePage = pageNum;
        this.updatePageInfo();
        align();
        jump.raf = requestAnimationFrame(() => {
            jump.raf = null;
            align();
        });
        // Keep re-aligning while nearby pages render and change height, then stop.
        jump.timer = setTimeout(() => this.clearPendingPageJump(), 1000);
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
        const atBottom = this.scrollContainer.scrollHeight > this.scrollContainer.clientHeight + 2 &&
            scrollTop + this.scrollContainer.clientHeight >= this.scrollContainer.scrollHeight - 2;
        if (atBottom) {
            current = this.totalPages;
        } else {
            for (let i = 0; i < this.placeholders.length; i++) {
                if (this.placeholders[i].offsetTop <= probe) {
                    current = i + 1;
                } else {
                    break;
                }
            }
        }
        if (current !== this.currentVisiblePage) {
            this.currentVisiblePage = current;
            this.updatePageInfo();
        }
    }

    updatePageInfo() {
        const unit = this.bookType === 'epub' ? 'chapters' : 'pages';
        if (this.totalPages > 0) {
            this.pageInfo.textContent = `${this.currentVisiblePage} / ${this.totalPages} ${unit}`;
        } else {
            this.pageInfo.textContent = `0 / 0 ${unit}`;
        }
    }

    showStatus(message, type = 'info') {
        this.statusMessage.textContent = message;
        this.statusMessage.classList.toggle('status-error', type === 'error');
    }

    showLoading(show, text) {
        if (text && this.loadingText) this.loadingText.textContent = text;
        this.loadingIndicator.style.display = show ? 'flex' : 'none';
    }

    clearZoomAnchorAdjustments() {
        if (this._zoomAnchorRaf) {
            cancelAnimationFrame(this._zoomAnchorRaf);
            this._zoomAnchorRaf = null;
        }
        if (this._zoomAnchorTimer) {
            clearTimeout(this._zoomAnchorTimer);
            this._zoomAnchorTimer = null;
        }
        this._zoomAnchorToken++;
    }

    captureZoomAnchor() {
        if (!this.placeholders.length) return null;
        const containerRect = this.scrollContainer.getBoundingClientRect();
        const visibleTop = containerRect.top + 4;
        const visibleBottom = containerRect.bottom - 4;
        const blocks = this.contentContainer.querySelectorAll(
            '.page-container[data-rendered="true"] .page-content > *'
        );
        for (const el of blocks) {
            if (el.classList.contains('page-empty')) continue;
            const rect = el.getBoundingClientRect();
            if (rect.height <= 0) continue;
            if (rect.bottom > visibleTop && rect.top < visibleBottom) {
                return { el, offset: rect.top - containerRect.top };
            }
        }
        return null;
    }

    restoreZoomAnchor(anchor) {
        if (!anchor || !anchor.el) return;
        const token = ++this._zoomAnchorToken;
        let expectedScrollTop = this.scrollContainer.scrollTop;
        const adjust = () => {
            if (token !== this._zoomAnchorToken) return;
            if (!anchor.el.isConnected) return;
            if (Math.abs(this.scrollContainer.scrollTop - expectedScrollTop) > 1) return;
            const containerRect = this.scrollContainer.getBoundingClientRect();
            const currentOffset = anchor.el.getBoundingClientRect().top - containerRect.top;
            const delta = currentOffset - anchor.offset;
            if (Math.abs(delta) > 0.5) {
                this.scrollContainer.scrollTop += delta;
                expectedScrollTop = this.scrollContainer.scrollTop;
            }
        };
        adjust();
        this._zoomAnchorRaf = requestAnimationFrame(() => {
            this._zoomAnchorRaf = null;
            adjust();
        });
        if (this._zoomAnchorTimer) clearTimeout(this._zoomAnchorTimer);
        this._zoomAnchorTimer = setTimeout(() => {
            this._zoomAnchorTimer = null;
            adjust();
        }, 200);
    }

    adjustZoom(delta) {
        const newZoom = Math.max(CONFIG.minZoom, Math.min(CONFIG.maxZoom, this.currentZoom + delta));
        if (Math.abs(newZoom - this.currentZoom) < 0.001) return;
        this.currentZoom = newZoom;
        this.applyZoom();
    }

    applyZoom(options = {}) {
        const preservePosition = options.preservePosition !== false;
        const clearPlaceholderHeights = options.clearPlaceholderHeights !== false;
        const save = options.save !== false;

        const anchor = preservePosition ? this.captureZoomAnchor() : null;
        if (clearPlaceholderHeights) {
            for (const pageDiv of this.placeholders) {
                if (pageDiv.dataset.rendered !== 'true') {
                    pageDiv.style.minHeight = '';
                }
            }
        }
        document.documentElement.style.setProperty('--reading-zoom', this.currentZoom);
        this.zoomLevelEl.textContent = `${Math.round(this.currentZoom * 100)}%`;
        this.zoomOutBtn.disabled = this.currentZoom <= CONFIG.minZoom + 0.001;
        this.zoomInBtn.disabled = this.currentZoom >= CONFIG.maxZoom - 0.001;
        if (anchor) this.restoreZoomAnchor(anchor);
        if (save) this.saveReadingState();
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