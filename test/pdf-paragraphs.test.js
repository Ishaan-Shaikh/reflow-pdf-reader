const test = require('node:test');
const assert = require('node:assert/strict');
const { groupTextIntoParagraphs } = require('../pdf-paragraphs.js');

function item(str, x, y, width, height = 12) {
    return {
        str,
        width,
        height,
        transform: [height, 0, 0, height, x, y],
    };
}

test('groups items into lines and does not add spaces inside split words', () => {
    const items = [
        // Deliberately out of order.
        item('ing', 176, 700, 15),
        item('next', 100, 686, 24),
        item('lo', 118, 700, 12),
        item('Hel', 100, 700, 18),
        item('reflow', 140, 700, 36),
        item('line.', 128, 686, 25),
    ];

    assert.deepEqual(groupTextIntoParagraphs(items), [
        'Hello reflowing next line.',
    ]);
});

test('rejoins line-end hyphenation while keeping real compounds', () => {
    const items = [
        item('The exam-', 100, 700, 56),
        item('ple and well-', 100, 686, 76),
        item('known truth.', 100, 672, 72),
    ];

    assert.deepEqual(groupTextIntoParagraphs(items), [
        'The example and well-known truth.',
    ]);
});

test('starts paragraphs on gaps, first-line indents and font changes', () => {
    const items = [
        item('Big Heading', 100, 760, 110, 20),
        item('First paragraph starts', 100, 728, 140),
        item('and continues here.', 100, 714, 125),
        item('with one more line.', 100, 700, 120),
        item('Indented new paragraph', 112, 686, 140),
        item('continues flush left.', 100, 672, 120),
        item('After a larger gap', 100, 644, 130),
        item('this is still same.', 100, 630, 110),
        item('Heading Without Gap', 100, 616, 140, 20),
        item('Body after heading.', 100, 592, 115),
    ];

    assert.deepEqual(groupTextIntoParagraphs(items), [
        'Big Heading',
        'First paragraph starts and continues here. with one more line.',
        'Indented new paragraph continues flush left.',
        'After a larger gap this is still same.',
        'Heading Without Gap',
        'Body after heading.',
    ]);
});

test('returns no paragraphs for empty input and ignores whitespace-only items', () => {
    assert.deepEqual(groupTextIntoParagraphs([]), []);
    assert.deepEqual(groupTextIntoParagraphs([item('   ', 0, 0, 0)]), []);
});
