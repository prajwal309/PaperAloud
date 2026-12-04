#!/bin/bash

# Script to test PDF extraction improvements against real arxiv papers
# This extracts text from the specified papers and compares results

cd "$(dirname "$0")" || exit 1

echo "======================================="
echo "PDF Extraction Testing Script"
echo "======================================="
echo

# Check if papers have been downloaded
if [ ! -f "test-papers/2612.02596v1.pdf" ] && [ ! -f "test-papers/2612.02520v1.pdf" ]; then
    echo "No test papers found in test-papers/ directory."
    echo "To run validation, download the papers and place them in test-papers/:"
    echo "  - https://arxiv.org/pdf/2612.02596v1 (A&A two-column format)"
    echo "  - https://arxiv.org/pdf/2612.02520v1 (arXiv single-column format)"
    echo
    echo "Then run: npm run extract-test"
    exit 0
fi

echo "Test Papers Found:"
[ -f "test-papers/2612.02596v1.pdf" ] && echo "✓ 2612.02596v1.pdf (A&A format - two-column)"
[ -f "test-papers/2612.02520v1.pdf" ] && echo "✓ 2612.02520v1.pdf (arXiv format - single-column)"
echo

echo "Running extraction tests..."
npm test -- src/lib/pdf-text-extraction.test.ts
npm test -- src/lib/pdf-extractor-regression.test.ts
npm test -- src/lib/section-heading-detection.test.ts

echo
echo "======================================="
echo "All extraction tests completed!"
echo "======================================="
