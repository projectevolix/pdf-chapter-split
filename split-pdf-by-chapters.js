//==========================================================
// CONFIGURATION SECTION
//==========================================================

const CONFIG = {
    INPUT_PDF_PATH: './book.pdf', // Replace with your PDF file path
    OUTPUT_DIRECTORY: './output_chapters', // Directory to save split PDFs
    CHAPTER_REGEX_PATTERNS: [
        /^CHAPTER\s+(\d+|[IVXLCDM]+)\s*$/im,
        /^Chapter\s+(\d+|[IVXLCDM]+)\s*$/im
    ],
    MIN_CHAPTER_TITLE_LENGTH: 8,
    MAX_CHAPTER_TITLE_LENGTH: 30
};

const fs = require('fs');
const path = require('path');
const { PDFDocument } = require('pdf-lib');
const { extractText } = require('unpdf');

//==========================================================
// UTILITY FUNCTIONS
//==========================================================

function ensureDirectoryExists(directoryPath) {
    if (!fs.existsSync(directoryPath)) {
        fs.mkdirSync(directoryPath, { recursive: true });
        console.log(`✓ Created output directory: ${directoryPath}`);
    }
}

function sanitizeFilename(title) {
    return title
        .replace(/[^a-zA-Z0-9\s-_]/g, '')
        .replace(/\s+/g, '_')
        .substring(0, 50);
}

function normalizeText(text) {
    return text.trim().replace(/\s+/g, ' ');
}

//==========================================================
// CHAPTER DETECTION LOGIC
//==========================================================

function findChapterPatterns(pageText, pageNumber, config) {
    const chapters = [];
    const lines = pageText.split('\n');

    for (const line of lines) {
        const trimmedLine = line.trim();
        
        if (trimmedLine.length < config.MIN_CHAPTER_TITLE_LENGTH || 
            trimmedLine.length > config.MAX_CHAPTER_TITLE_LENGTH) {
            continue;
        }

        for (const pattern of config.CHAPTER_REGEX_PATTERNS) {
            const match = trimmedLine.match(pattern);
            if (match) {
                const chapterTitle = normalizeText(match[0]);
                chapters.push({
                    title: chapterTitle,
                    pageNumber: pageNumber,
                    originalMatch: match[0]
                });
                console.log(`  → Detected chapter on page ${pageNumber}: "${chapterTitle}"`);
                break;
            }
        }
    }

    return chapters;
}

function analyzePdfForChapters(pdfBuffer) {
    console.log('\n//=========================');
    console.log('ANALYZING PDF FOR CHAPTERS');
    console.log('//=========================\n');

    return new Promise(async (resolve, reject) => {
        try {
            const uint8Array = new Uint8Array(pdfBuffer);
            const data = await extractText(uint8Array);
            
            const allChapters = [];
            const totalPages = data.totalPages;
            
            console.log(`Total pages in PDF: ${totalPages}`);
            console.log(`Extracting text content...\n`);

            // Iterate through each page to find chapter headings
            for (let pageNum = 1; pageNum <= totalPages; pageNum++) {
                const pageIndex = pageNum - 1;
                const pageText = data.text[pageIndex] || '';

                if (pageText.trim()) {
                    console.log(`Analyzing page ${pageNum}...`);
                    const chapters = findChapterPatterns(pageText, pageNum, CONFIG);
                    allChapters.push(...chapters);
                }
            }

            console.log(`\n✓ Total chapters detected: ${allChapters.length}`);

            if (allChapters.length === 0) {
                console.warn('\n⚠ WARNING: No chapters detected with current patterns.');
                console.warn('  You may need to customize CHAPTER_REGEX_PATTERNS in CONFIG.');
            }

            resolve({ chapters: allChapters, totalPages });
        } catch (error) {
            reject(error);
        }
    });
}

//==========================================================
// PDF SPLITTING LOGIC
//==========================================================

async function splitPdfByChapters(inputPdfPath) {
    console.log('\n//=========================');
    console.log('STARTING PDF SPLITTING PROCESS');
    console.log('//=========================\n');

    try {
        // Read the input PDF file
        console.log(`Loading PDF: ${inputPdfPath}`);
        const pdfBytes = fs.readFileSync(inputPdfPath);
        const pdfDoc = await PDFDocument.load(pdfBytes);
        const totalPages = pdfDoc.getPageCount();

        console.log(`✓ PDF loaded successfully. Total pages: ${totalPages}\n`);

        // Analyze PDF to find chapters
        const { chapters } = await analyzePdfForChapters(pdfBytes);

        if (chapters.length === 0) {
            console.error('No chapters found. Please check your PDF and configuration.');
            process.exit(1);
        }

        // Ensure output directory exists
        ensureDirectoryExists(CONFIG.OUTPUT_DIRECTORY);

        // Process chapters and create split PDFs
        console.log('\n//=========================');
        console.log('CREATING CHAPTER FILES');
        console.log('//=========================\n');

        for (let i = 0; i < chapters.length; i++) {
            const currentChapter = chapters[i];
            const nextChapter = chapters[i + 1];

            // Calculate page range for this chapter
            const startPage = currentChapter.pageNumber - 1; // 0-indexed for pdf-lib
            const endPage = nextChapter 
                ? nextChapter.pageNumber - 1 // Next chapter starts where this ends
                : totalPages - 1; // Last chapter goes to end of document

            console.log(`Processing: "${currentChapter.title}"`);
            console.log(`  Pages: ${currentChapter.pageNumber} to ${endPage + 1}`);

            // Create new PDF document for this chapter
            const newPdf = await PDFDocument.create();
            const pageIndices = [];

            for (let pageIdx = startPage; pageIdx <= endPage; pageIdx++) {
                if (pageIdx >= 0 && pageIdx < totalPages) {
                    pageIndices.push(pageIdx);
                }
            }

            // Copy pages to new document
            const copiedPages = await newPdf.copyPages(pdfDoc, pageIndices);
            copiedPages.forEach(page => newPdf.addPage(page));

            // Save the chapter PDF
            const safeFilename = sanitizeFilename(currentChapter.title);
            const outputPath = path.join(
                CONFIG.OUTPUT_DIRECTORY,
                `Chapter_${i + 1}_${safeFilename}.pdf`
            );

            const pdfBytes = await newPdf.save();
            fs.writeFileSync(outputPath, pdfBytes);

            console.log(`  ✓ Saved: ${path.basename(outputPath)}\n`);
        }

        console.log('//=========================');
        console.log('SPLITTING COMPLETE');
        console.log('//=========================');
        console.log(`\n✓ Successfully created ${chapters.length} chapter files.`);
        console.log(`  Output directory: ${path.resolve(CONFIG.OUTPUT_DIRECTORY)}`);

    } catch (error) {
        console.error('\n✗ ERROR during PDF splitting:');
        console.error(error);
        process.exit(1);
    }
}

//==========================================================
// MAIN EXECUTION
//==========================================================

function main() {
    console.log('╔═══════════════════════════════════════╗');
    console.log('║   PDF CHAPTER SPLITTER                ║');
    console.log('╚═══════════════════════════════════════╝\n');

    const inputPath = path.resolve(CONFIG.INPUT_PDF_PATH);

    // Check if input file exists
    if (!fs.existsSync(inputPath)) {
        console.error(`\n✗ ERROR: Input file not found: ${inputPath}`);
        console.error('\nPlease update CONFIG.INPUT_PDF_PATH in this script.');
        process.exit(1);
    }

    console.log(`Input PDF: ${inputPath}`);
    console.log(`Output directory: ${path.resolve(CONFIG.OUTPUT_DIRECTORY)}`);

    splitPdfByChapters(inputPath);
}

// Run the script
main();
