// Configuration
const CONFIG = {
    maxPagesInMemory: 6,        // Pages kept in memory
    renderThreshold: 3,          // Pages to render ahead/behind
    zoomStep: 0.1,
    minZoom: 0.5,
    maxZoom: 2.5,
    defaultZoom: 1.0,
};

// State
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
        this.zoomLevel = document.getElementById('zoomLevel');
        this.zoomIn = document.getElementById('zoomIn');
        this.zoomOut = document.getElementById('zoomOut');
        this.resetView = document.getElementById('resetView');

        // PDF State
        this.pdf = null;
        this.totalPages = 0;
        this.currentZoom = CONFIG.defaultZoom;
        this.renderedPages = new Map(); // pageNumber -> DOM element
        this.pageHeights = new Map();   // pageNumber -> height in px
        this.isLoading = false;

        // Initialize PDF.js
        pdfjsLib.GlobalWorkerOptions.workerSrc = 'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js';

        this.setupEventListeners();
        this.setupDragAndDrop();
    }

    setupEventListeners() {
        // File upload
        this.uploadBtn.addEventListener('click', () => this.fileInput.click());
        this.fileInput.addEventListener('change', (e) => {
            if (e.target.files.length > 0) {
                this.loadPDF(e.target.files[0]);
            }
        });

        // Zoom controls
        this.zoomIn.addEventListener('click', () => this.adjustZoom(CONFIG.zoomStep));
        this.zoomOut.addEventListener('click', () => this.adjustZoom(-CONFIG.zoomStep));
        this.resetView.addEventListener('click', () => {
            this.currentZoom = CONFIG.defaultZoom;
            this.updateZoomDisplay();
            this.renderVisiblePages();
        });

        // Scroll handling
        this.scrollContainer.addEventListener('scroll', () => {
            this.renderVisiblePages();
        });

        // Window resize
        window.addEventListener('resize', () => {
            this.renderVisiblePages();
        });
    }

    setupDragAndDrop() {
        let dragCounter = 0;

        this.dropZone.addEventListener('dragenter', (e) => {
            e.preventDefault();
            dragCounter++;
            this.dropZone.classList.add('drag-over');
        });

        this.dropZone.addEventListener('dragover', (e) => {
            e.preventDefault();
        });

        this.dropZone.addEventListener('dragleave', (e) => {
            e.preventDefault();
            dragCounter--;
            if (dragCounter === 0) {
                this.dropZone.classList.remove('drag-over');
            }
        });

        this.dropZone.addEventListener('drop', (e) => {
            e.preventDefault();
            dragCounter = 0;
            this.dropZone.classList.remove('drag-over');
            const files = e.dataTransfer.files;
            if (files.length > 0 && files[0].type === 'application/pdf') {
                this.loadPDF(files[0]);
            } else {
                this.showStatus('Please drop a PDF file', 'error');
            }
        });

        // Also allow dropping on the whole page
        document.addEventListener('dragover', (e) => e.preventDefault());
        document.addEventListener('drop', (e) => e.preventDefault());
    }

    async loadPDF(file) {
        if (this.isLoading) return;

        try {
            this.isLoading = true;
            this.showLoading(true);
            this.showStatus('Loading PDF...');

            // Reset state
            this.renderedPages.clear();
            this.pageHeights.clear();
            this.contentContainer.innerHTML = '';
            this.totalPages = 0;

            // Load PDF
            const arrayBuffer = await file.arrayBuffer();
            this.pdf = await pdfjsLib.getDocument({ data: arrayBuffer }).promise;
            this.totalPages = this.pdf.numPages;

            // Show reader
            this.dropZone.style.display = 'none';
            this.scrollContainer.style.display = 'block';

            // Update info
            this.updatePageInfo(0);
            this.showStatus(`Loaded: ${file.name} (${this.totalPages} pages)`);

            // Pre-calculate page heights and render initial pages
            await this.precalculateHeights();
            this.renderVisiblePages();

        } catch (error) {
            console.error('Error loading PDF:', error);
            this.showStatus('Error loading PDF. Please check the file.', 'error');
            this.dropZone.style.display = 'flex';
            this.scrollContainer.style.display = 'none';
        } finally {
            this.isLoading = false;
            this.showLoading(false);
        }
    }

    async precalculateHeights() {
        // Render first few pages to calculate average height
        const samplePages = Math.min(5, this.totalPages);
        let totalHeight = 0;
        let sampleCount = 0;

        for (let i = 1; i <= samplePages; i++) {
            try {
                const page = await this.pdf.getPage(i);
                const viewport = page.getViewport({ scale: 1 });
                // Get text content to estimate height with text
                const textContent = await page.getTextContent();
                const textHeight = this.estimateTextHeight(textContent, viewport.width);
                const pageHeight = textHeight + 100; // Add padding
                this.pageHeights.set(i, pageHeight);
                totalHeight += pageHeight;
                sampleCount++;
            } catch (error) {
                console.warn(`Could not precalculate page ${i}:`, error);
            }
        }

        // Calculate average height for unknown pages
        const avgHeight = sampleCount > 0 ? totalHeight / sampleCount : 800;
        for (let i = samplePages + 1; i <= this.totalPages; i++) {
            this.pageHeights.set(i, avgHeight);
        }
    }

    estimateTextHeight(textContent, width) {
        // Simple estimation: count lines based on text length and width
        const text = textContent.items.map(item => item.str).join(' ');
        const words = text.split(/\s+/).length;
        const charsPerLine = Math.floor(width / 10); // Approximate characters per line
        const lines = Math.max(1, Math.ceil(text.length / charsPerLine));
        const lineHeight = 28; // px per line
        return lines * lineHeight + 40; // Add some padding
    }

    async renderVisiblePages() {
        if (!this.pdf || this.isLoading) return;

        const containerRect = this.scrollContainer.getBoundingClientRect();
        const scrollTop = this.scrollContainer.scrollTop;
        const viewportHeight = containerRect.height;
        const viewportWidth = containerRect.width;

        // Calculate which pages are visible
        let startPage = 1;
        let cumulativeHeight = 0;
        let foundStart = false;

        for (let i = 1; i <= this.totalPages; i++) {
            const pageHeight = this.pageHeights.get(i) || 800;
            const pageStart = cumulativeHeight;
            const pageEnd = cumulativeHeight + pageHeight;

            if (!foundStart && pageEnd > scrollTop - 100) {
                startPage = Math.max(1, i - CONFIG.renderThreshold);
                foundStart = true;
            }

            if (foundStart && pageStart > scrollTop + viewportHeight + 100) {
                // We're beyond visible area plus buffer
                const endPage = Math.min(this.totalPages, i + CONFIG.renderThreshold);
                this.renderPageRange(startPage, endPage);
                this.cleanupPages(startPage, endPage);
                return;
            }

            cumulativeHeight += pageHeight;
        }

        // If we get here, render all remaining pages
        if (foundStart) {
            this.renderPageRange(startPage, this.totalPages);
            this.cleanupPages(startPage, this.totalPages);
        } else {
            // No pages found (shouldn't happen), render from start
            this.renderPageRange(1, Math.min(this.totalPages, 10));
        }
    }

    async renderPageRange(startPage, endPage) {
        const fragment = document.createDocumentFragment();
        const pagesToRender = [];

        for (let i = startPage; i <= endPage; i++) {
            if (!this.renderedPages.has(i)) {
                pagesToRender.push(i);
            }
        }

        if (pagesToRender.length === 0) return;

        // Update status
        this.showStatus(`Rendering pages ${Math.max(1, startPage)}-${Math.min(this.totalPages, endPage)}...`);

        // Render pages in parallel (limited concurrency)
        const batchSize = 3;
        for (let i = 0; i < pagesToRender.length; i += batchSize) {
            const batch = pagesToRender.slice(i, i + batchSize);
            await Promise.all(batch.map(pageNum => this.renderPage(pageNum, fragment)));
        }

        // Append all rendered pages to the container
        if (fragment.children.length > 0) {
            this.contentContainer.appendChild(fragment);
        }

        this.updatePageInfo(startPage);
        this.showStatus('Ready');
    }

    async renderPage(pageNum, fragment) {
        if (this.renderedPages.has(pageNum)) return;

        try {
            const page = await this.pdf.getPage(pageNum);
            const viewport = page.getViewport({ scale: 1 });

            // Get text content
            const textContent = await page.getTextContent();
            
            // Create page container
            const pageDiv = document.createElement('div');
            pageDiv.className = 'page-container';
            pageDiv.dataset.page = pageNum;
            
            // Add page number
            const pageNumberDiv = document.createElement('div');
            pageNumberDiv.className = 'page-number';
            pageNumberDiv.textContent = `Page ${pageNum} of ${this.totalPages}`;
            pageDiv.appendChild(pageNumberDiv);

            // Add text content
            const contentDiv = document.createElement('div');
            contentDiv.className = 'page-content';
            
            // Group text items by paragraph (approximate)
            const paragraphs = this.groupTextIntoParagraphs(textContent.items);
            paragraphs.forEach(paragraph => {
                const p = document.createElement('p');
                p.textContent = paragraph;
                contentDiv.appendChild(p);
            });

            pageDiv.appendChild(contentDiv);

            // Apply zoom
            pageDiv.style.transform = `scale(${this.currentZoom})`;
            pageDiv.style.transformOrigin = 'top left';
            
            // Calculate and set height
            const estimatedHeight = this.pageHeights.get(pageNum) || 800;
            pageDiv.style.height = `${estimatedHeight / this.currentZoom}px`;
            pageDiv.style.width = `${viewport.width * this.currentZoom}px`;
            
            // Store in map
            this.renderedPages.set(pageNum, pageDiv);
            
            // Append to fragment
            if (fragment) {
                fragment.appendChild(pageDiv);
            } else {
                this.contentContainer.appendChild(pageDiv);
            }

        } catch (error) {
            console.error(`Error rendering page ${pageNum}:`, error);
        }
    }

    groupTextIntoParagraphs(textItems) {
        const paragraphs = [];
        let currentParagraph = [];
        
        for (let i = 0; i < textItems.length; i++) {
            const item = textItems[i];
            const str = item.str.trim();
            
            if (!str) continue;
            
            // Check if this is a new paragraph based on position
            const nextItem = textItems[i + 1];
            const isNewParagraph = this.isNewParagraph(item, nextItem);
            
            if (isNewParagraph && currentParagraph.length > 0) {
                paragraphs.push(currentParagraph.join(' '));
                currentParagraph = [];
            }
            
            currentParagraph.push(str);
        }
        
        if (currentParagraph.length > 0) {
            paragraphs.push(currentParagraph.join(' '));
        }
        
        return paragraphs;
    }

    isNewParagraph(current, next) {
        if (!next) return false;
        
        // If there's a significant vertical gap, it's a new paragraph
        const yDiff = Math.abs((next.transform[5] || 0) - (current.transform[5] || 0));
        return yDiff > 20; // Threshold for new paragraph
    }

    cleanupPages(startPage, endPage) {
        const pagesToRemove = [];
        
        this.renderedPages.forEach((element, pageNum) => {
            if (pageNum < startPage - CONFIG.renderThreshold || 
                pageNum > endPage + CONFIG.renderThreshold) {
                pagesToRemove.push(pageNum);
            }
        });

        pagesToRemove.forEach(pageNum => {
            const element = this.renderedPages.get(pageNum);
            if (element && element.parentNode) {
                element.parentNode.removeChild(element);
            }
            this.renderedPages.delete(pageNum);
        });
    }

    adjustZoom(delta) {
        const newZoom = Math.max(CONFIG.minZoom, Math.min(CONFIG.maxZoom, this.currentZoom + delta));
        if (newZoom !== this.currentZoom) {
            this.currentZoom = newZoom;
            this.updateZoomDisplay();
            
            // Update all rendered pages
            this.renderedPages.forEach((element) => {
                element.style.transform = `scale(${this.currentZoom})`;
                const pageNum = parseInt(element.dataset.page);
                const height = this.pageHeights.get(pageNum) || 800;
                element.style.height = `${height / this.currentZoom}px`;
            });
        }
    }

    updateZoomDisplay() {
        this.zoomLevel.textContent = `${Math.round(this.currentZoom * 100)}%`;
    }

    updatePageInfo(currentPage) {
        if (this.totalPages > 0) {
            this.pageInfo.textContent = `${currentPage} / ${this.totalPages} pages`;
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

// Initialize the application when DOM is ready
document.addEventListener('DOMContentLoaded', () => {
    const reader = new PDFReader();
});

// Error handling for PDF.js
window.addEventListener('error', (e) => {
    console.error('Global error:', e);
    const status = document.querySelector('#statusMessage');
    if (status) {
        status.textContent = 'An error occurred. Please try again.';
        status.style.color = '#e53e3e';
    }
});