(function (root, factory) {
    if (typeof module === 'object' && module.exports) {
        module.exports = factory();
    } else {
        root.PDFParagraphs = factory();
    }
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
    'use strict';

    // Common first elements of genuinely hyphenated compounds. Line-end hyphens
    // are removed when rejoining unless the two parts look like one of these.
    const KEEP_HYPHEN_PREFIXES = new Set([
        'self', 'well', 'ill', 'non', 'semi', 'anti', 'multi', 'cross', 'half',
        'full', 'high', 'low', 'long', 'short', 'large', 'small', 'open', 'closed',
        'state', 'world', 'life', 'time', 'part', 'real', 'all', 'up', 'mid',
        'twenty', 'thirty', 'forty', 'fifty', 'sixty', 'seventy', 'eighty',
        'ninety', 'first', 'second', 'third', 'mother', 'father', 'brother',
        'sister', 'english', 'french', 'spanish', 'german', 'chinese', 'japanese',
        'award', 'record', 'market', 'user', 'family', 'labor', 'nation', 'middle',
        'old', 'new', 'one', 'two', 'three', 'four', 'five', 'six', 'seven',
        'eight', 'nine', 'ten', 'wide', 'narrow', 'deep', 'single', 'double',
        'triple', 'good', 'bad', 'kind', 'easy', 'hard', 'left', 'right',
    ]);

    const KEEP_HYPHEN_PAIRS = new Set([
        'well-being', 'self-esteem', 'state-of-the-art', 'up-to-date',
        'long-term', 'short-term', 'real-time', 'full-time', 'part-time',
        'high-level', 'low-level', 'high-quality', 'low-quality',
        'award-winning', 'record-breaking', 'market-driven', 'user-friendly',
        'family-friendly', 'world-famous', 'life-threatening', 'time-consuming',
        'open-minded', 'closed-minded', 'ill-advised',
    ]);

    function median(values) {
        if (!values.length) return 0;
        const sorted = values.slice().sort((a, b) => a - b);
        const mid = Math.floor(sorted.length / 2);
        return sorted.length % 2 === 1
            ? sorted[mid]
            : (sorted[mid - 1] + sorted[mid]) / 2;
    }

    function getItemHeight(item, transform) {
        if (Number.isFinite(item.height) && item.height > 0) return item.height;
        const height = Math.hypot(transform[2] || 0, transform[3] || 0);
        if (height > 0) return height;
        const d = Math.abs(transform[3] || 0);
        return d > 0 ? d : 10;
    }

    function buildLineText(items) {
        let text = '';
        let previous = null;

        for (const item of items) {
            if (!item.text) continue;
            if (!text) {
                text = item.text;
                previous = item;
                continue;
            }

            const previousHeight = Math.max(previous.height || 0, 1);
            const height = Math.min(previousHeight, item.height || previousHeight);
            const gap = item.x - (previous.x + previous.width);
            const spaceThreshold = Math.max(0.5, height * 0.16);
            const rawBoundary = /\s$/.test(previous.raw) || /^\s/.test(item.raw);
            const needsSpace = rawBoundary || gap > spaceThreshold;

            if (needsSpace && !/\s$/.test(text)) {
                text += ' ';
            }
            text += item.text;
            previous = item;
        }

        return text.replace(/\s+/g, ' ').trim();
    }

    function shouldKeepHyphen(left, right) {
        if (/^[A-Z]$/.test(left)) return true;
        if (/^[A-Z]/.test(right)) return true;
        if (/\d$/.test(left) && /^\d/.test(right)) return true;
        const lowerLeft = left.toLowerCase();
        if (KEEP_HYPHEN_PREFIXES.has(lowerLeft)) return true;
        if (KEEP_HYPHEN_PAIRS.has(`${lowerLeft}-${right.toLowerCase()}`)) return true;
        return false;
    }

    function joinLineText(previous, next) {
        const nextText = next.replace(/^\s+/, '');
        const base = previous.replace(/\s+$/, '');

        if (/[\u00ad]$/.test(base)) {
            return base.slice(0, -1) + nextText;
        }

        const hyphenMatch = base.match(/([A-Za-z\u00C0-\u024F]+)[-\u2010\u2011]$/);
        if (hyphenMatch) {
            const leftWord = hyphenMatch[1];
            const rightMatch = nextText.match(/^([^A-Za-z\u00C0-\u024F]*)([A-Za-z\u00C0-\u024F]+)/);
            if (rightMatch) {
                const rightWord = rightMatch[2];
                if (shouldKeepHyphen(leftWord, rightWord)) {
                    return base + nextText;
                }
                return base.slice(0, -1) + nextText;
            }
            return base + nextText;
        }

        return `${base} ${nextText}`;
    }

    /**
     * Reflow PDF.js text items into plain-text paragraphs.
     * Pure function: does not mutate inputs or touch the DOM.
     *
     * @param {Array} textItems - PDF.js textContent.items
     * @returns {string[]} paragraphs in reading order
     */
    function groupTextIntoParagraphs(textItems) {
        if (!Array.isArray(textItems) || textItems.length === 0) return [];

        const items = [];
        for (const rawItem of textItems) {
            if (!rawItem || typeof rawItem.str !== 'string') continue;
            const rawStr = rawItem.str.replace(/\u00a0/g, ' ');
            const text = rawStr.replace(/\s+/g, ' ').trim();
            if (!text) continue;

            const transform = Array.isArray(rawItem.transform)
                ? rawItem.transform
                : [1, 0, 0, 1, 0, 0];
            const x = Number.isFinite(transform[4]) ? transform[4] : 0;
            const y = Number.isFinite(transform[5]) ? transform[5] : 0;
            const height = getItemHeight(rawItem, transform);
            const width = Number.isFinite(rawItem.width) && rawItem.width >= 0
                ? rawItem.width
                : text.length * height * 0.5;

            items.push({ raw: rawStr, text, x, y, width, height });
        }
        if (items.length === 0) return [];

        // PDF coordinates increase upwards, so larger y comes first.
        const sortedByY = items.slice().sort((a, b) => (b.y - a.y) || (a.x - b.x));
        const lineGroups = [];

        for (const item of sortedByY) {
            let matchedLine = null;
            for (const line of lineGroups) {
                const tolerance = Math.max(2, 0.45 * Math.max(line.height, item.height));
                if (Math.abs(line.y - item.y) <= tolerance) {
                    matchedLine = line;
                    break;
                }
            }
            if (!matchedLine) {
                matchedLine = { y: item.y, height: item.height, items: [] };
                lineGroups.push(matchedLine);
            }
            matchedLine.items.push(item);
            matchedLine.height = median(matchedLine.items.map((i) => i.height));
            matchedLine.y = matchedLine.items.reduce((sum, i) => sum + i.y, 0) / matchedLine.items.length;
        }

        for (const line of lineGroups) {
            line.items.sort((a, b) => a.x - b.x);
            line.height = median(line.items.map((i) => i.height));
            line.text = buildLineText(line.items);
            line.startX = line.items[0].x;
        }

        const lines = lineGroups
            .filter((line) => line.text)
            .sort((a, b) => b.y - a.y);
        if (lines.length === 0) return [];

        const typicalHeight = median(lines.map((line) => line.height)) || 10;
        const spacings = [];
        for (let i = 1; i < lines.length; i++) {
            const diff = lines[i - 1].y - lines[i].y;
            if (diff > Math.max(0.5, typicalHeight * 0.2)) {
                spacings.push(diff);
            }
        }
        const typicalSpacing = spacings.length
            ? median(spacings)
            : typicalHeight * 1.2;

        const paragraphs = [];
        let currentParagraph = '';
        let previousLine = null;

        for (const line of lines) {
            let isNewParagraph = !currentParagraph;
            if (!isNewParagraph && previousLine) {
                const gap = previousLine.y - line.y;
                const largeGap = gap > Math.max(typicalSpacing * 1.35, typicalSpacing + 1);
                const heightDelta = Math.abs(line.height - previousLine.height);
                const largeFontChange = heightDelta >
                    Math.max(1, Math.max(line.height, previousLine.height) * 0.18);
                const firstLineIndent = line.startX - previousLine.startX >
                    Math.max(6, typicalHeight * 0.75);
                isNewParagraph = largeGap || largeFontChange || firstLineIndent;
            }

            if (isNewParagraph) {
                if (currentParagraph) paragraphs.push(currentParagraph);
                currentParagraph = line.text;
            } else {
                currentParagraph = joinLineText(currentParagraph, line.text);
            }
            previousLine = line;
        }

        if (currentParagraph) paragraphs.push(currentParagraph);
        return paragraphs;
    }

    return { groupTextIntoParagraphs };
});
