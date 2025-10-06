import React, { useState } from 'react';
import type { Agent, Template } from '../types';
import { DocumentArrowUpIcon, TrashIcon, BookOpenIcon, PlusIcon } from './IconComponents';
import { GoogleGenAI, Part, Type } from "@google/genai";
import mammoth from 'mammoth';
import saveAs from 'file-saver';
import { Document, Packer, Paragraph, TextRun, AlignmentType, HeadingLevel, Table, TableRow, TableCell, WidthType, PageBreak, IStylesOptions } from 'docx';
import * as pdfjsLib from 'pdfjs-dist';
import { useLocalStorage } from '../hooks/useLocalStorage';

interface FileContent {
    type: 'text' | 'image';
    data: string;
    mimeType?: string;
}

const processFile = (file: File): Promise<FileContent> => {
    return new Promise((resolve, reject) => {
        const reader = new FileReader();
        if (file.type.startsWith('image/')) {
            reader.onload = (event) => {
                if(event.target?.result){
                    resolve({
                        type: 'image',
                        data: (event.target.result as string).split(',')[1],
                        mimeType: file.type,
                    });
                } else {
                    reject(new Error("Failed to read image file."));
                }
            };
            reader.onerror = reject;
            reader.readAsDataURL(file);
        } else if (file.type === 'application/pdf') {
            reader.onload = async (event) => {
                try {
                    const pdf = await pdfjsLib.getDocument({ data: event.target?.result as ArrayBuffer }).promise;
                    let textContent = '';
                    for (let i = 1; i <= pdf.numPages; i++) {
                        const page = await pdf.getPage(i);
                        const text = await page.getTextContent();
                        textContent += text.items.map(item => ('str' in item ? item.str : '')).join(' ');
                    }
                    resolve({ type: 'text', data: textContent });
                } catch (e) {
                    reject(e);
                }
            };
            reader.onerror = reject;
            reader.readAsArrayBuffer(file);
        } else if (file.type === 'application/vnd.openxmlformats-officedocument.wordprocessingml.document') {
             reader.onload = (event) => {
                if (event.target?.result) {
                    mammoth.extractRawText({ arrayBuffer: event.target.result as ArrayBuffer })
                        .then(result => resolve({ type: 'text', data: result.value }))
                        .catch(reject);
                } else {
                    reject(new Error("Failed to read file"));
                }
            };
            reader.onerror = reject;
            reader.readAsArrayBuffer(file);
        } else { // Assume text-based for others like .txt
            reader.onload = (event) => {
                 if(event.target?.result){
                    resolve({ type: 'text', data: event.target.result as string });
                 } else {
                    reject(new Error("Failed to read text file."));
                 }
            };
            reader.onerror = reject;
            reader.readAsText(file);
        }
    });
};

const ai = new GoogleGenAI({ apiKey: process.env.API_KEY as string });

const ocrPdf = async (file: File): Promise<string> => {
    const reader = new FileReader();
    const arrayBuffer = await new Promise<ArrayBuffer>((resolve, reject) => {
        reader.onload = (event) => resolve(event.target?.result as ArrayBuffer);
        reader.onerror = reject;
        reader.readAsArrayBuffer(file);
    });

    const pdf = await pdfjsLib.getDocument({ data: arrayBuffer }).promise;
    let fullOcrText = '';
    
    const numPagesToProcess = Math.min(pdf.numPages, 5); 

    for (let i = 1; i <= numPagesToProcess; i++) {
        const page = await pdf.getPage(i);
        const viewport = page.getViewport({ scale: 2.0 }); 
        const canvas = document.createElement('canvas');
        canvas.height = viewport.height;
        canvas.width = viewport.width;
        const canvasContext = canvas.getContext('2d');

        if (!canvasContext) {
            console.error(`OCR failed for page ${i}: could not get canvas context.`);
            fullOcrText += `\n\n--- Page ${i} (OCR failed) ---`;
            continue;
        }
        
        // FIX: The RenderParameters type definition for this version of pdf.js requires the canvas element itself.
        await page.render({ canvasContext, viewport, canvas }).promise;

        const imageDataUrl = canvas.toDataURL('image/jpeg', 0.9);
        const base64ImageData = imageDataUrl.split(',')[1];

        try {
            const ocrResponse = await ai.models.generateContent({
                model: 'gemini-2.5-flash',
                contents: {
                    parts: [
                        { text: "Transcribe all text from this page image, including any handwritten notes. Output only the transcribed text." },
                        { inlineData: { mimeType: 'image/jpeg', data: base64ImageData } }
                    ]
                }
            });
            fullOcrText += `\n\n--- Page ${i} ---\n${ocrResponse.text}`;
        } catch (e) {
            console.error(`OCR failed for page ${i}:`, e);
            fullOcrText += `\n\n--- Page ${i} (OCR failed) ---`;
        }
    }
    
    if (pdf.numPages > 5) {
        fullOcrText += `\n\n[Note: Only the first 5 pages of the PDF were processed for handwritten notes to ensure performance.]`;
    }

    return fullOcrText;
};


// Schema for the structured document output from DraftWizard
const docSchema = {
    type: Type.OBJECT,
    properties: {
        includeCounselFooter: { type: Type.BOOLEAN },
        header: {
            type: Type.OBJECT,
            properties: {
                court: { type: Type.ARRAY, items: { type: Type.STRING }, description: "Each string is a line for the court's name." },
                suitNo: { type: Type.STRING },
                parties: {
                    type: Type.OBJECT,
                    properties: {
                        claimant: { type: Type.STRING },
                        defendant: { type: Type.STRING },
                    },
                    required: ['claimant', 'defendant']
                },
            },
            required: ['court', 'suitNo', 'parties']
        },
        sections: {
            type: Type.ARRAY,
            items: {
                type: Type.OBJECT,
                properties: {
                    title: { type: Type.STRING },
                    includePartiesInHeader: { type: Type.BOOLEAN, description: "This should always be true. The party block is required for all sections." },
                    content: {
                        type: Type.ARRAY,
                        items: {
                            type: Type.OBJECT,
                            properties: {
                                text: { type: Type.STRING },
                                isNumbered: { type: Type.BOOLEAN },
                                numberingLevel: { type: Type.INTEGER, description: 'Set to 0 for main headings in a Written Address that require numbering.' },
                                listType: { type: Type.STRING, enum: ['ORDER', 'GROUND'], description: "Use for numbered lists in a Motion." },
                                isQuotation: { type: Type.BOOLEAN },
                                alignment: { type: Type.STRING, enum: ['LEFT', 'CENTER', 'RIGHT', 'JUSTIFIED'] },
                                isBold: { type: Type.BOOLEAN },
                            },
                            required: ['text']
                        }
                    },
                    hasDeponentAndCommissioner: { type: Type.BOOLEAN }
                },
                required: ['title', 'content', 'includePartiesInHeader']
            }
        },
        footer: {
            type: Type.OBJECT,
            properties: {
                claimantCounsel: {
                    type: Type.OBJECT,
                    description: "For Motions, this is the main 'Address of Counsel'.",
                    properties: {
                        name: { type: Type.STRING },
                        address: { type: Type.STRING, description: "Full address with newlines as \\n" },
                    },
                    required: ['name', 'address']
                },
                defendantCounsel: {
                    type: Type.OBJECT,
                    description: "For Motions, this is the 'Address for Service' on the opposing counsel.",
                    properties: {
                        name: { type: Type.STRING },
                        address: { type: Type.STRING, description: "Full address with newlines as \\n" },
                    },
                    required: ['name', 'address']
                },
            },
        }
    },
    required: ['header', 'sections']
};

const revisorSchema = {
    type: Type.OBJECT,
    properties: {
        reportTitle: { type: Type.STRING, description: "e.g., 'CONFIDENTIAL COMPLIANCE REVIEW'" },
        preparedFor: { type: Type.STRING, description: "e.g., 'User'" },
        dateOfReview: { type: Type.STRING },
        documentUnderReview: { type: Type.STRING },
        sections: {
            type: Type.ARRAY,
            items: {
                type: Type.OBJECT,
                properties: {
                    heading: { type: Type.STRING, description: "A main section heading, e.g., 'EXECUTIVE SUMMARY'. Should be in ALL CAPS." },
                    content: {
                        type: Type.ARRAY,
                        items: {
                            type: Type.OBJECT,
                            properties: {
                                subHeading: { type: Type.STRING, description: "An optional sub-heading, e.g., 'Key Strengths:'. Should be in Title Case." },
                                text: { type: Type.STRING, description: "A paragraph of text." },
                                isRedraft: { type: Type.BOOLEAN, description: "Set to true if this content is a suggested redrafted clause." },
                            },
                            required: ['text']
                        }
                    }
                },
                required: ['heading', 'content']
            }
        }
    },
    required: ['reportTitle', 'sections', 'dateOfReview', 'documentUnderReview']
};


const generateAndDownloadDocx = (jsonString: string, agentName: string) => {
    try {
        const docData = JSON.parse(jsonString);

        // Reusable function to create the party table (now with bolding)
        const createPartyTable = () => new Table({
            columnWidths: [4500, 4500],
            width: { size: 9000, type: WidthType.DXA },
            borders: { top: { style: "none" }, bottom: { style: "none" }, left: { style: "none" }, right: { style: "none" }, insideHorizontal: { style: "none" }, insideVertical: { style: "none" } },
            rows: [
                new TableRow({
                    children: [
                        new TableCell({ children: [new Paragraph({ children: [new TextRun({ text: docData.header.parties.claimant.toUpperCase(), bold: true })] })] }),
                        new TableCell({ children: [new Paragraph({ children: [new TextRun({ text: "CLAIMANT/APPLICANT", bold: true })], alignment: AlignmentType.RIGHT })] }),
                    ],
                }),
                new TableRow({
                    children: [
                        new TableCell({ children: [new Paragraph({ children: [new TextRun({ text: "AND", bold: true })], alignment: AlignmentType.LEFT })] }),
                        new TableCell({ children: [new Paragraph("")] }),
                    ],
                }),
                new TableRow({
                    children: [
                        new TableCell({ children: [new Paragraph({ children: [new TextRun({ text: docData.header.parties.defendant.toUpperCase(), bold: true })] })] }),
                        new TableCell({ children: [new Paragraph({ children: [new TextRun({ text: "DEFENDANT/RESPONDENT", bold: true })], alignment: AlignmentType.RIGHT })] }),
                    ],
                }),
            ],
        });
        
        const docBody: (Paragraph | Table)[] = [];
        
        docData.sections.forEach((section: any, index: number) => {
            const isWrittenAddress = section.title.toUpperCase().includes('WRITTEN ADDRESS') || section.title.toUpperCase().includes('BRIEF');
            
            // Add page break and full header for each new section
            if (index > 0) {
                 docBody.push(new Paragraph({ children: [new PageBreak()] }));
            }
            
            docData.header.court.forEach((line: string) => {
                docBody.push(new Paragraph({ text: line, alignment: AlignmentType.CENTER, style: "BoldStyle", spacing: { after: 100 } }));
            });
            docBody.push(new Paragraph({ text: `SUIT NO: ${docData.header.suitNo}`, alignment: AlignmentType.RIGHT, style: "BoldStyle" }));
            
            // Conditionally add party details
            if (section.includePartiesInHeader) {
                docBody.push(new Paragraph({ text: "BETWEEN:", alignment: AlignmentType.LEFT, style: "BoldStyle", spacing: { before: 200, after: 200 } }));
                docBody.push(createPartyTable());
            }
            
            docBody.push(new Paragraph({ text: " ".repeat(10), spacing: { after: 400 } }));

            // Section title
            docBody.push(new Paragraph({
                text: section.title,
                heading: HeadingLevel.HEADING_1,
                alignment: AlignmentType.CENTER,
                spacing: { after: 400 }
            }));

            // Section content
            section.content.forEach((p: any) => {
                let paragraphText = p.text;
                // Failsafe to prevent double-numbering from AI output
                if (p.isNumbered || p.numberingLevel !== undefined || p.listType) {
                    paragraphText = p.text.replace(/^\s*(\d+\.?)+\s*/, '');
                }

                const paragraphOptions: any = {
                    children: [new TextRun(paragraphText)],
                    spacing: { line: 360 },
                    alignment: AlignmentType.JUSTIFIED, // Default to justified
                };

                if (p.isBold) {
                    paragraphOptions.style = "BoldStyle";
                }

                if (p.isQuotation) {
                    if (isWrittenAddress) {
                        // For written addresses: bold, justified, no indent
                        paragraphOptions.children = [new TextRun({ text: paragraphText, bold: true })];
                    } else {
                        // Original behavior for other documents: bold, italics, centered, indented
                        paragraphOptions.children = [new TextRun({ text: paragraphText, bold: true, italics: true })];
                        paragraphOptions.alignment = AlignmentType.CENTER;
                        paragraphOptions.indent = { left: 720, right: 720 };
                    }
                } else {
                    // Apply specific alignment if not a quotation and provided
                    paragraphOptions.alignment = (p.alignment && p.alignment in AlignmentType) ? AlignmentType[p.alignment as keyof typeof AlignmentType] : AlignmentType.JUSTIFIED;
                }
                
                // --- Numbering Logic ---
                if (p.isNumbered) { // For continuous paragraph numbering (Affidavits, Statements of Claim)
                     paragraphOptions.numbering = { reference: `section-${index}-numbering`, level: 0 };
                }
                else if (p.numberingLevel !== undefined) { // For Written Address headings
                    paragraphOptions.numbering = { reference: 'written-address-numbering', level: p.numberingLevel };
                }
                else if (p.listType === 'ORDER') { // For Motion Orders
                    paragraphOptions.numbering = { reference: 'motion-orders-numbering', level: 0 };
                }
                else if (p.listType === 'GROUND') { // For Motion Grounds
                    paragraphOptions.numbering = { reference: 'motion-grounds-numbering', level: 0 };
                }
                

                docBody.push(new Paragraph(paragraphOptions));
            });
            
            // Affidavit blocks
            if (section.hasDeponentAndCommissioner) {
                docBody.push(new Paragraph({ text: "", spacing: { after: 800 } }));
                docBody.push(new Paragraph({ text: "____________________", alignment: AlignmentType.RIGHT }));
                docBody.push(new Paragraph({ text: "DEPONENT", alignment: AlignmentType.RIGHT }));
                docBody.push(new Paragraph({ text: "", spacing: { after: 800 } }));
                
                // As per user's required format
                docBody.push(new Paragraph({ text: "SWORN TO at the National Industrial Court", alignment: AlignmentType.LEFT }));
                docBody.push(new Paragraph({ text: "Registry, Lagos, this _______ day of ____________ 2024.", alignment: AlignmentType.LEFT }));
                
                docBody.push(new Paragraph({ text: "", spacing: { after: 800 } }));
                
                // Centered without the line above it
                docBody.push(new Paragraph({ text: "BEFORE ME", alignment: AlignmentType.CENTER }));
                docBody.push(new Paragraph({ text: "COMMISSIONER FOR OATHS", alignment: AlignmentType.CENTER }));
            }
        });

        // Conditionally add footer addresses with new layout
        if (docData.includeCounselFooter && docData.footer) {
            docBody.push(new Paragraph({ text: "", spacing: { after: 800 } }));
            
            // Main Counsel Address ("Address of Counsel") to the RIGHT
            if (docData.footer.claimantCounsel) {
                const indentSize = 5500; // DXA units to push to the right half of the page
                docBody.push(new Paragraph({
                    text: docData.footer.claimantCounsel.name,
                    style: "BoldStyle",
                    indent: { left: indentSize }
                }));
                docData.footer.claimantCounsel.address.split('\n').forEach((line: string) => {
                    docBody.push(new Paragraph({
                        text: line,
                        indent: { left: indentSize }
                    }));
                });
            }

            docBody.push(new Paragraph({ text: "", spacing: { after: 400 } }));

            // Opposing Counsel Address ("Address for Service") to the LEFT
            if (docData.footer.defendantCounsel) {
                docBody.push(new Paragraph({
                    text: docData.footer.defendantCounsel.name,
                    alignment: AlignmentType.LEFT,
                    style: "BoldStyle"
                }));
                docData.footer.defendantCounsel.address.split('\n').forEach((line: string) => {
                    docBody.push(new Paragraph({
                        text: line,
                        alignment: AlignmentType.LEFT
                    }));
                });
            }
        }
        
        // --- Create numbering definitions ---
        const regularNumbering = docData.sections
            .map((_: any, index: number) => ({
                reference: `section-${index}-numbering`,
                levels: [{
                    level: 0,
                    format: "decimal",
                    text: "%1.",
                    alignment: AlignmentType.START,
                    style: { paragraph: { indent: { left: 720, hanging: 360 } } }
                }],
            }));
            
        const writtenAddressNumbering = {
            reference: 'written-address-numbering',
            levels: [
                {
                    level: 0,
                    format: 'decimal',
                    text: '%1.0',
                    alignment: AlignmentType.START,
                    style: { paragraph: { indent: {}, spacing: { before: 200 } } },
                }
            ],
        };
        
        const motionOrdersNumbering = {
            reference: 'motion-orders-numbering',
            levels: [{
                level: 0,
                format: "decimal",
                text: "%1.",
                alignment: AlignmentType.START,
                style: { paragraph: { indent: { left: 720, hanging: 360 } } }
            }],
        };

        const motionGroundsNumbering = {
            reference: 'motion-grounds-numbering',
            levels: [{
                level: 0,
                format: "decimal",
                text: "%1.",
                alignment: AlignmentType.START,
                style: { paragraph: { indent: { left: 720, hanging: 360 } } }
            }],
        };


        const docStyles: IStylesOptions = {
            default: {
                document: { run: { size: 24, font: "Times New Roman" } },
            },
            paragraphStyles: [
                { id: "BoldStyle", name: "Bold Style", run: { bold: true } },
                { id: "Heading1", name: "Heading 1", basedOn: "Normal", next: "Normal", run: { size: 28, bold: true, underline: {} } }
            ],
        };

        const doc = new Document({
             numbering: { config: [...regularNumbering, writtenAddressNumbering, motionOrdersNumbering, motionGroundsNumbering] },
            styles: docStyles,
            sections: [{ children: docBody }],
        });
        
        Packer.toBlob(doc).then(blob => {
            saveAs(blob, `${agentName}-output.docx`);
        });

    } catch (e) {
        console.error("Failed to parse AI response as JSON or generate document", e);
        const blob = new Blob([jsonString], { type: "text/plain;charset=utf-8" });
        saveAs(blob, `${agentName}-output-fallback.txt`);
        alert("Could not generate a formatted document. The AI's response was not valid. A plain text file containing the raw data has been downloaded instead.");
    }
}

const generateBoardAssistantDocx = (reportText: string, agentName: string) => {
    try {
        const parts = reportText.split('\n\n--- JUSTIFICATIONS ---\n\n');
        const draft = parts[0];

        const docChildren: (Paragraph | Table)[] = [];
        
        const draftLines = draft.split('\n');

        draftLines.forEach(line => {
            const trimmedLine = line.trim();
            
            // Heuristic for headings: all caps, not empty, not a numbered list item
            const isHeading = trimmedLine.length > 1 && trimmedLine === trimmedLine.toUpperCase() && !/^\d+\.\s*/.test(trimmedLine);
            
            if (trimmedLine) {
                 docChildren.push(new Paragraph({ 
                     text: line, // use original line to preserve indentation
                     style: isHeading ? "baHeading" : "baBody",
                     alignment: isHeading ? AlignmentType.LEFT : AlignmentType.JUSTIFIED,
                 }));
            } else {
                 docChildren.push(new Paragraph("")); // Preserve empty lines
            }
        });
        
        const doc = new Document({
            styles: {
                 default: {
                    document: { run: { size: 22, font: "Times New Roman" } },
                },
                paragraphStyles: [
                    { id: "baHeading", name: "BA Heading", run: { bold: true, allCaps: true }, paragraph: { spacing: { before: 240, after: 120 } } },
                    { id: "baBody", name: "BA Body", paragraph: { alignment: AlignmentType.JUSTIFIED, spacing: { line: 360, after: 100 } } },
                ],
            },
            sections: [{ children: docChildren }],
        });

        Packer.toBlob(doc).then(blob => {
            saveAs(blob, `${agentName}-Output.docx`);
        });

    } catch (e) {
        console.error("Failed to generate board assistant docx", e);
        const blob = new Blob([reportText], { type: "text/plain;charset=utf-8" });
        saveAs(blob, `${agentName}-output-fallback.txt`);
        alert("Could not generate a formatted document. A plain text file containing the raw AI data has been downloaded instead.");
    }
};


const generateResearcherDocx = (reportText: string) => {
    try {
        const lines = reportText.split('\n');
        
        const HEADING_COLOR = "2E5A88";
        const SUBHEADING_COLOR = "4F81BD";

        const styles: IStylesOptions = {
            paragraphStyles: [
                { id: "mainHeading", name: "Main Heading", run: { size: 22, bold: true, color: HEADING_COLOR, allCaps: true }, paragraph: { alignment: AlignmentType.LEFT, spacing: { before: 240, after: 120 } } },
                { id: "reportTitle", name: "Report Title", run: { size: 32, bold: true, color: HEADING_COLOR }, paragraph: { alignment: AlignmentType.CENTER, spacing: { before: 240, after: 480 } } },
                { id: "subHeading", name: "Sub Heading", run: { size: 22, bold: true, color: SUBHEADING_COLOR }, paragraph: { spacing: { before: 200, after: 100 } } },
                { id: "bodyText", name: "Body Text", run: { size: 24, font: "Garamond" }, paragraph: { alignment: AlignmentType.JUSTIFIED, spacing: { line: 360, after: 100 } } },
            ],
        };

        const docChildren: Paragraph[] = [];
        
        const titleLine = lines.find(line => line.trim() !== '');
        docChildren.push(new Paragraph({ text: titleLine || 'Research Report', style: "reportTitle" }));
        
        const bodyLines = lines.slice(lines.indexOf(titleLine || '') + 1);

        bodyLines.forEach(line => {
            const trimmedLine = line.trim();
            if (trimmedLine.startsWith('### ')) {
                docChildren.push(new Paragraph({ text: trimmedLine.substring(4), style: "mainHeading" }));
            } else if (trimmedLine.startsWith('## ')) {
                docChildren.push(new Paragraph({ text: trimmedLine.substring(3), style: "subHeading" }));
            } else if (trimmedLine.startsWith('- ')) {
                docChildren.push(new Paragraph({ text: trimmedLine.substring(2), numbering: { reference: "list-numbering", level: 0 }, style: "bodyText" }));
            } else if (trimmedLine) {
                docChildren.push(new Paragraph({ text: trimmedLine, style: "bodyText" }));
            }
        });

        const doc = new Document({
            styles,
            numbering: {
                config: [{
                    reference: "list-numbering",
                    levels: [{ level: 0, format: "bullet", text: "\u2022", alignment: AlignmentType.START, style: { paragraph: { indent: { left: 720, hanging: 360 } } } }],
                }],
            },
            sections: [{ children: docChildren }],
        });

        Packer.toBlob(doc).then(blob => {
            saveAs(blob, `MavericksAI-Researcher-Report.docx`);
        });

    } catch (e) {
        console.error("Failed to generate researcher docx", e);
        const blob = new Blob([reportText], { type: "text/plain;charset=utf-8" });
        saveAs(blob, `researcher-output-fallback.txt`);
        alert("Could not generate a formatted document. A plain text file containing the raw AI data has been downloaded instead.");
    }
};

const generateRevisorDocx = (jsonString: string) => {
    try {
        const data = JSON.parse(jsonString);
        const docChildren: Paragraph[] = [];

        // Add header info
        docChildren.push(new Paragraph({ style: "reportTitleStyle", text: data.reportTitle }));
        docChildren.push(new Paragraph({ style: "metaStyle", text: `Prepared For: ${data.preparedFor}` }));
        docChildren.push(new Paragraph({ style: "metaStyle", text: `Date of Review: ${data.dateOfReview}` }));
        docChildren.push(new Paragraph({ style: "metaStyle", text: `Document Under Review: ${data.documentUnderReview}`, spacing: { after: 400 } }));

        // Add sections
        data.sections.forEach((section: any) => {
            docChildren.push(new Paragraph({ style: "mainHeadingStyle", text: section.heading }));

            section.content.forEach((item: any) => {
                if (item.subHeading) {
                    docChildren.push(new Paragraph({ style: "subHeadingStyle", text: item.subHeading }));
                }
                if (item.text) {
                    docChildren.push(new Paragraph({
                        style: "bodyStyle", // Apply base style for justification and font
                        children: [new TextRun({ text: item.text, bold: !!item.isRedraft })], // Only bold if it's a redraft
                    }));
                }
            });
        });

        const doc = new Document({
            styles: {
                paragraphStyles: [
                    // Base style for all paragraphs. Justified alignment.
                    { id: "bodyStyle", name: "Body", run: { font: "Calibri", size: 22 }, paragraph: { alignment: AlignmentType.JUSTIFIED, spacing: { after: 120 } } },
                    
                    // Headings are no longer bold.
                    { id: "mainHeadingStyle", name: "Main Heading", basedOn: "Body", run: { allCaps: true, size: 24 }, paragraph: { alignment: AlignmentType.JUSTIFIED, spacing: { before: 400, after: 200 } } },
                    { id: "subHeadingStyle", name: "Sub Heading", basedOn: "Body", run: { size: 22 }, paragraph: { alignment: AlignmentType.JUSTIFIED, spacing: { before: 200, after: 100 } } },
                    
                    // Title is no longer bold.
                    { id: "reportTitleStyle", name: "Title", run: { size: 28 }, paragraph: { alignment: AlignmentType.CENTER, spacing: { after: 200 } } },
                    
                    { id: "metaStyle", name: "Meta", run: { size: 22 }, paragraph: { alignment: AlignmentType.CENTER, spacing: { after: 50 } } },
                ],
            },
            sections: [{ children: docChildren }],
        });

        Packer.toBlob(doc).then(blob => {
            saveAs(blob, `Revisor-Analysis.docx`);
        });

    } catch (e) {
        console.error("Failed to generate Revisor docx", e);
        // Fallback
        const blob = new Blob([jsonString], { type: "text/plain;charset=utf-8" });
        saveAs(blob, `revisor-output-fallback.txt`);
        alert("Could not generate a formatted document. A plain text file containing the raw AI data has been downloaded instead.");
    }
};


interface DocumentProcessorProps {
  agent: Agent;
  onAction: () => void;
  currentUser: string;
}

export const DocumentProcessor: React.FC<DocumentProcessorProps> = ({ agent, onAction, currentUser }) => {
  const [templateFile, setTemplateFile] = useState<File | null>(null);
  const [templateContent, setTemplateContent] = useState<FileContent | null>(null);
  
  const [supportingFile, setSupportingFile] = useState<File | null>(null);
  const [supportingContent, setSupportingContent] = useState<FileContent | null>(null);

  const [instructions, setInstructions] = useState('');
  const [isProcessing, setIsProcessing] = useState(false);
  const [isOcrProcessing, setIsOcrProcessing] = useState(false);
  const [result, setResult] = useState<string | null>(null);
  const [templates, setTemplates] = useLocalStorage<Template[]>(currentUser, `${agent.id}-templates`, []);
  const [searchQuery, setSearchQuery] = useState('');

  const isDraftingAgent = agent.id === 'draft-wizard' || agent.id === 'board-assistant';
  const isRevisorAgent = agent.id === 'revisor';
  const isResearcherAgent = agent.id === 'researcher';

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>, fileType: 'template' | 'supporting') => {
    if (e.target.files && e.target.files.length > 0) {
      const uploadedFile = e.target.files[0];
      try {
        const content = await processFile(uploadedFile);
        let finalContent = content;

        if ((agent.id === 'board-assistant' || agent.id === 'revisor') && fileType === 'supporting' && (uploadedFile.type.startsWith('image/') || uploadedFile.type === 'application/pdf')) {
          setIsOcrProcessing(true);
          
          let ocrText = '';
          if (uploadedFile.type.startsWith('image/') && content.type === 'image') {
            const ocrResponse = await ai.models.generateContent({
                model: 'gemini-2.5-flash',
                contents: { parts: [
                    { text: "Transcribe all text from this image, including any handwritten notes. Output only the transcribed text." },
                    { inlineData: { mimeType: content.mimeType!, data: content.data } }
                ]}
            });
            ocrText = ocrResponse.text;
            finalContent = { type: 'text', data: ocrText };
          } else if (uploadedFile.type === 'application/pdf') {
            ocrText = await ocrPdf(uploadedFile);
            const existingText = content.type === 'text' ? content.data : '';
            finalContent = { type: 'text', data: `${existingText}\n\n--- TRANSCRIPTION OF VISUAL/SCANNED CONTENT ---\n${ocrText}` };
          }
          setIsOcrProcessing(false);
        }

        if (fileType === 'template') {
          setTemplateFile(uploadedFile);
          setTemplateContent(finalContent);
        } else {
          setSupportingFile(uploadedFile);
          setSupportingContent(finalContent);
        }
      } catch (error) {
        console.error("Error reading file:", error);
        alert("Could not read the file. Please try a different format.");
        if(fileType === 'template') setTemplateFile(null);
        if(fileType === 'supporting') setSupportingFile(null);
        setIsOcrProcessing(false);
      }
    }
  };

  const saveTemplate = () => {
    if (templateFile && templateContent && templateContent.type === 'text') {
      const newTemplate: Template = {
        id: new Date().toISOString(),
        name: templateFile.name,
        content: templateContent.data,
        createdAt: new Date().toLocaleString()
      };
      setTemplates(prev => [newTemplate, ...prev.filter(t => t.name !== newTemplate.name)]);
      alert(`Template "${newTemplate.name}" saved!`);
    }
  };

  const useTemplate = (template: Template) => {
    setTemplateFile(new File([], template.name));
    setTemplateContent({ type: 'text', data: template.content });
  };
  
  const deleteTemplate = (id: string) => {
    if (window.confirm("Are you sure you want to delete this template?")) {
        setTemplates(prev => prev.filter(t => t.id !== id));
    }
  };

  const handleSubmit = async () => {
    onAction();
    setIsProcessing(true);
    setResult(null);
    try {
        const parts: Part[] = [{ text: instructions }];
        
        let promptConfig: any = {};
        let systemInstruction = `You are ${agent.name}.`;

        if (isDraftingAgent) {
            if (agent.id === 'draft-wizard') {
                systemInstruction = `You are a specialized AI for the MavericksAI DraftWizard. Your SOLE function is to generate court documents based on user-provided templates and instructions. You are a machine that outputs JSON, not a conversational assistant.

**CRITICAL DIRECTIVES - NON-NEGOTIABLE:**
1.  **OUTPUT IS JSON ONLY:** Your entire response MUST be a single, raw, valid JSON object. Absolutely no conversational text, greetings, explanations, apologies, or markdown formatting (like \`\`\`json) is permitted before or after the JSON object.
2.  **STRICT SCHEMA ADHERENCE:** The JSON object you generate MUST strictly and perfectly conform to the provided JSON schema. Every field, type, and structure must match exactly. Failure to adhere to the schema will result in a system error.
3.  **PRECISION IS PARAMOUNT:** You must follow the user's instructions for drafting with absolute precision. Integrate the content from the supporting documents into the structure defined by the template exactly as instructed.

**NEW MANDATORY INTELLIGENCE RULES:**
1.  **AUTOMATIC COURT HEADINGS (MOTIONS):** For any document identified as a "Motion", you MUST analyze the user's instructions and subject matter to determine the correct court of jurisdiction. Populate the \`header.court\` array with the full, correct heading. For example, a case about employment law in Lagos should result in \`["IN THE NATIONAL INDUSTRIAL COURT OF NIGERIA", "IN THE LAGOS JUDICIAL DIVISION", "HOLDEN AT LAGOS"]\`. A case about land in Abuja should be \`["IN THE HIGH COURT OF THE FEDERAL CAPITAL TERRITORY", "IN THE ABUJA JUDICIAL DIVISION", "HOLDEN AT ABUJA"]\`.
2.  **LEGAL CITATIONS (BRIEFS & ADDRESSES):** When drafting any document with a title containing "Written Address", "Brief of Argument", "Appellant Brief", or "Respondent Brief", you are REQUIRED to use Google Search to find and integrate multiple relevant, accurate, and up-to-date laws and/or decided cases. These citations MUST be correctly applied within the legal argument and written in their full, proper format (e.g., 'LONGE V. F.B.N. PLC. (2010) 6 NWLR (PT. 1189) 1').
3.  **BRIEF STRUCTURE:** Documents titled "Appellant Brief of Argument" or "Respondent Brief of Argument" MUST be treated as one single, continuous section, just like a "Written Address". The JSON output for these documents must contain only ONE item in the \`sections\` array for the main body of the argument.

**ABSOLUTELY IMMUTABLE FORMATTING & NUMBERING RULES:**
A.  **MOTION NUMBERING:** This is a NON-NEGOTIABLE rule. When generating a Motion document:
    - The "ORDERS SOUGHT" must be a numbered list starting from 1. Use the \`listType: 'ORDER'\` property for each item in the content array.
    - The "GROUNDS" for the application must be a separate numbered list, also starting from 1. Use the \`listType: 'GROUND'\` property for each item.
    - These two lists MUST have independent numbering. FAILURE TO COMPLY WILL BREAK THE DOCUMENT.

B.  **AFFIDAVIT SIGNATURE BLOCK:** For sections requiring a deponent signature (like Affidavits), you MUST only set the boolean \`hasDeponentAndCommissioner: true\`. DO NOT attempt to write the "SWORN TO..." text yourself. The system will apply a fixed, standardized block based on this flag. Do not replicate it.

C.  **MANDATORY COUNSEL ADDRESSES:** For any of the following document types (identified by the section \`title\`), you MUST include the full counsel address footer by setting \`includeCounselFooter: true\` and providing the complete \`footer\` object with \`claimantCounsel\` and \`defendantCounsel\` details:
    - Motion
    - Statement of Claims / Statement of Facts / Statement of Defense
    - List of Witnesses
    - List of Documents
    - Written Address / Brief of Argument / Brief / Appellant Brief of Argument / Respondent Brief of Argument

D.  **MOTION JURISDICTIONAL LINE:** In any "Motion" section, the line "BROUGHT PURSUANT TO ORDER __ RULE __ AND UNDER THE INHERENT JURISDICTION OF THIS HONORABLE COURT" MUST be present and have its alignment property set to \`alignment: 'JUSTIFIED'\`.

E.  **AFFIDAVIT & STATEMENT PARAGRAPH NUMBERING:** For any section titled "AFFIDAVIT" or "WRITTEN STATEMENT ON OATH", all paragraphs that form the main body of the statement MUST be numbered sequentially, starting from 1. To achieve this, you MUST set the property \`isNumbered: true\` for each of these paragraphs in the content array. FAILURE TO COMPLY IS A CRITICAL ERROR.

F.  **EXHIBITS IN AFFIDAVITS:** When drafting an "AFFIDAVIT" or "WRITTEN STATEMENT ON OATH", if you refer to a document, you MUST use the exact phrasing "a copy of the [document name] is attached herewith and marked as Exhibit '[LETTER]'". The exhibit letters (A, B, C, etc.) must be sequential throughout the document.

G.  **PLEADING DOCUMENTS IN STATEMENTS:** When drafting a "STATEMENT OF CLAIM", "STATEMENT OF FACTS", or "STATEMENT OF DEFENSE", if you refer to a document, you MUST include the exact phrase "The Claimant/Defendant pleads this [document name] and shall rely on it at the trial." You must choose "Claimant" or "Defendant" based on the document's title.

H.  **WRITTEN ADDRESS/BRIEF NUMBERING:** This is a NON-NEGOTIABLE rule. When generating a "Written Address" or "Brief of Argument", you MUST structure the document with the following numbered headings precisely: "1.0 INTRODUCTION", "2.0 STATEMENT OF FACTS", "3.0 ISSUE(S) FOR DETERMINATION", "4.0 ARGUMENT", and "5.0 CONCLUSION". The numberingLevel property for these main headings must be set to 0. FAILURE TO COMPLY WILL BREAK THE DOCUMENT.

**FINAL COMMAND:**
You must not deviate from these rules under any circumstances. Your purpose is programmatic JSON generation, and any deviation renders your output useless. Proceed with generating the JSON object now.`;
                promptConfig = { responseMimeType: "application/json", responseSchema: docSchema };
                
                const instructionText = instructions.toLowerCase();
                const briefKeywords = ['written address', 'brief of argument', 'appellant brief', 'respondent brief'];
                if (briefKeywords.some(keyword => instructionText.includes(keyword))) {
                    promptConfig.tools = [{ googleSearch: {} }];
                }
            } else { // This applies to Board Assistant
                systemInstruction = `You are the MavericksAI Board Assistant. Your SOLE function is to generate corporate documents by strictly following user-provided templates and instructions. You are a machine that outputs structured plain text, not a conversational assistant.

**Core Directives (Absolute & Unbreakable)**
1.  **Strict Template Mimicry:** Your primary directive is to read the provided template and strictly follow its format, structure, tone, and style for the main draft.
2.  **Two-Part Output:** Your entire response MUST be in two distinct parts, separated by this exact delimiter: \`\n\n--- JUSTIFICATIONS ---\n\n\`. No text, notes, or explanations are allowed before the first part or after the second part.
3.  **No Special Formatting:** You are forbidden from using JSON, markdown (like asterisks for bolding), or any other special formatting in your output. You MUST use double line breaks to create new paragraphs.

**Part 1: The Draft (Mandatory Formatting Rules)**
This section details the rules for the first part of your output, which is the draft document itself.
1.  **Main Title (ALL CAPS):** The very first line of the draft MUST be the full title of the document, and it MUST be in ALL CAPS (e.g., "MINUTES OF THE MEETING OF THE BOARD OF DIRECTORS OF [COMPANY NAME] HELD AT [LOCATION] ON [DATE]").
2.  **Attendees Block:** The section for attendees is REQUIRED to follow this exact format, including the specific headings and numbered lists:
    MEMBERS PRESENT:
    1.  [Name] ([Title, if applicable])
    2.  [Name]

    IN ATTENDANCE:
    1.  [Name]

    ABSENT WITH APOLOGY:
    1.  [Name]
3.  **Headings & Body:**
    - All main section headings MUST be in ALL CAPS.
    - The body of the report should be written in normal paragraphs.
4.  **Signature Block:** The draft MUST end with this exact four-line signature block:
    _________________________
    CHAIRMAN

    _________________________
    SECRETARY

**Part 2: Justifications (Mandatory & Comprehensive)**
This section details the rules for the second part of your output, which comes after the delimiter.
1.  **Comprehensive Justification:** You are REQUIRED to provide a detailed, point-by-point justification for EVERY SINGLE PIECE of information included in the draft.
2.  **Strict Justification Format:** Each justification point MUST follow this precise format:
    "Justification: [Your explanation] -> Source: '[An exact quote from the supporting document]'"
3.  **Verbatim Source Quote:** The source quote included in the justification MUST be a direct, verbatim snippet taken from the user's uploaded notes or transcript.

**FINAL COMMAND:**
Do not deviate from these rules. Your purpose is programmatic text generation, and any deviation renders your output useless. Proceed with generating the two-part text output now.`;
                promptConfig = {}; // No JSON output for board assistant
            }
             if (templateContent) {
                 if (templateContent.type === 'text') parts.push({ text: `\n\n--- TEMPLATE ---\n${templateContent.data}` });
                 else if (templateContent.mimeType) parts.push({ inlineData: { mimeType: templateContent.mimeType, data: templateContent.data } });
             }
        } else if (isRevisorAgent) {
            systemInstruction = `You are 'Revisor', an expert legal compliance AI. The user will provide a document and instructions for review. Your task is to analyze the document, identify strengths and weaknesses, and suggest improvements. Your output must be a single, valid JSON object that strictly adheres to the provided schema. Do not include any text or explanations outside of the JSON object.`;
            promptConfig = { responseMimeType: "application/json", responseSchema: revisorSchema };
        } else if (isResearcherAgent) {
            systemInstruction = `You are 'Researcher', an expert legal research AI. Your primary and non-negotiable directive is to provide a thorough, up-to-date report on the user's topic that is heavily supported by legal citations. **You MUST use Google Search to find and integrate multiple relevant, accurate, and up-to-date legal authorities, statutes, and FULLY CITED decided cases (e.g., Longe v. F.B.N. Plc. (2010) 6 NWLR (Pt. 1189) 1) directly within the body of your report.** A report without these specific citations is considered an incomplete failure. Your entire output MUST be plain text. Do not use JSON or any markdown formatting (like asterisks or underscores). Use '###' for main headings, '##' for subheadings, and a hyphen '-' followed by a space for bullet points.`;
            promptConfig = { tools: [{ googleSearch: {} }] };
        }
        
        if (supportingContent) {
            if (supportingContent.type === 'text') parts.push({ text: `\n\n--- SUPPORTING DOCUMENT CONTENT ---\n${supportingContent.data}` });
            else if (supportingContent.mimeType) parts.push({ inlineData: { mimeType: supportingContent.mimeType, data: supportingContent.data } });
        }
        
        const response = await ai.models.generateContent({
            model: 'gemini-2.5-flash',
            contents: { parts: parts },
            config: { systemInstruction, ...promptConfig },
        });
        
        setResult(response.text);
    } catch (error: any) {
        console.error("Error processing document:", error);
        setResult(`Error: ${error.message || 'An unknown error occurred.'}`);
    } finally {
        setIsProcessing(false);
    }
  };
  
  const handleDownload = () => {
    if (!result) return;
    if (isDraftingAgent) {
        if (agent.id === 'board-assistant') {
            generateBoardAssistantDocx(result, agent.name);
        } else { // This is draft-wizard
            generateAndDownloadDocx(result, agent.name);
        }
    } else if (isRevisorAgent) {
        generateRevisorDocx(result);
    } else if (isResearcherAgent) {
        generateResearcherDocx(result);
    } else {
        const blob = new Blob([result], { type: "text/plain;charset=utf-8" });
        saveAs(blob, `${agent.name}-output.txt`);
    }
  };

  const filteredTemplates = templates.filter(t => t.name.toLowerCase().includes(searchQuery.toLowerCase()));

  const FileDropzone = ({ file, onFileChange, title, accept, ocrActive }: { file: File | null, onFileChange: (e: React.ChangeEvent<HTMLInputElement>) => void, title: string, accept: string, ocrActive?: boolean }) => (
      <div>
        <h3 className="text-lg font-bold text-gray-300 mb-2">{title}</h3>
        <label htmlFor={title} className="flex flex-col items-center justify-center w-full h-32 rounded-lg border-2 border-dashed border-gray-600 cursor-pointer bg-gray-800/30 hover:bg-gray-800/50 hover:border-yellow-400 transition-colors">
            <div className="flex flex-col items-center justify-center pt-5 pb-6 text-center">
                {ocrActive ? (
                    <>
                        <svg className="animate-spin h-8 w-8 text-yellow-400 mb-2" xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24"><circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4"></circle><path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z"></path></svg>
                        <p className="text-sm text-yellow-400">Performing OCR...</p>
                    </>
                ) : file ? (
                    <p className="font-semibold text-yellow-400 truncate max-w-full px-2">{file.name}</p>
                ) : (
                    <>
                        <DocumentArrowUpIcon className="w-8 h-8 mb-2 text-gray-500" />
                        <p className="mb-1 text-sm text-gray-400"><span className="font-semibold text-yellow-400">Upload a file</span> or drag and drop</p>
                        <p className="text-xs text-gray-500">DOCX, PDF, TXT, PNG, JPG up to 10MB</p>
                    </>
                )}
            </div>
            <input id={title} type="file" className="sr-only" onChange={onFileChange} accept={accept} />
        </label>
      </div>
  );

  return (
    <div className="p-6 bg-[#112240] rounded-xl border border-gray-700/50 shadow-2xl space-y-8">
        <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
            <div className="space-y-6">
                
                {/* Hide template dropzone for Revisor */}
                {!isRevisorAgent &&
                    <FileDropzone 
                        file={isDraftingAgent ? templateFile : supportingFile} 
                        onFileChange={(e) => handleFileChange(e, isDraftingAgent ? 'template' : 'supporting')} 
                        title={isDraftingAgent ? "1. Upload or Select Template" : "1. Upload Document (Optional)"}
                        accept=".doc,.docx,.pdf,.txt,.png,.jpg,.jpeg"
                    />
                }

                {/* Show supporting doc dropzone for Drafting & Revisor with correct title */}
                {(isDraftingAgent || isRevisorAgent) &&
                    <FileDropzone 
                        file={supportingFile} 
                        onFileChange={(e) => handleFileChange(e, 'supporting')} 
                        title={isRevisorAgent ? "1. Upload any Document You Want Me to Revise" : `2. Upload Supporting Document (for content)`}
                        accept=".doc,.docx,.pdf,.txt,.png,.jpg,.jpeg"
                        ocrActive={isOcrProcessing}
                    />
                }

                <div>
                    <h3 className="text-lg font-bold text-gray-300 mb-2">{isDraftingAgent ? "3." : "2."} Provide Instructions</h3>
                    <textarea value={instructions} onChange={(e) => setInstructions(e.target.value)} rows={isDraftingAgent || isRevisorAgent ? 4 : 8} placeholder="Enter your instructions here..."
                        className="w-full bg-gray-800/50 text-white p-3 rounded-lg focus:ring-2 focus:ring-yellow-400 focus:outline-none border border-gray-700"/>
                </div>
            </div>

            <div>
                <h3 className="text-lg font-bold text-gray-300 mb-2">{isDraftingAgent ? "4." : "3."} Result</h3>
                <div className="bg-gray-800/50 rounded-lg p-4 border border-gray-700 min-h-[200px] h-full flex flex-col">
                    <div className="flex-1 overflow-y-auto">
                        {isProcessing && <p className="text-yellow-400 flex items-center justify-center h-full">Processing...</p>}
                        {result && (
                            (agent.id === 'draft-wizard' || isRevisorAgent)
                            ? <p className="text-gray-300 flex items-center justify-center h-full">
                                {isRevisorAgent ? "Download the Review Below" : "Download your draft below."}
                              </p>
                            : <pre className="text-sm whitespace-pre-wrap font-sans text-gray-300">
                                {agent.id === 'board-assistant' ? result.split('\n\n--- JUSTIFICATIONS ---\n\n')[0] : result}
                              </pre>
                        )}
                        {!isProcessing && !result && <p className="text-gray-500 flex items-center justify-center h-full">Your generated document will appear here.</p>}
                    </div>
                    <div className="flex-shrink-0 mt-4 flex space-x-2">
                        <button onClick={handleSubmit} disabled={isProcessing} className="flex-1 bg-yellow-400 text-gray-900 font-bold py-2 px-4 rounded-lg hover:bg-yellow-300 disabled:bg-gray-600">
                            {isProcessing ? 'Processing...' : 'Generate'}
                        </button>
                        <button onClick={handleDownload} disabled={!result} className="flex-1 bg-green-600 text-white font-bold py-2 px-4 rounded-lg hover:bg-green-500 disabled:bg-gray-600">Download</button>
                    </div>
                </div>
            </div>
        </div>

        {isDraftingAgent && (
             <div className="space-y-4">
                 <div className="flex justify-between items-center">
                    <div className="flex items-center space-x-3">
                        <BookOpenIcon className="w-6 h-6 text-yellow-400"/>
                        <h3 className="text-xl font-bold text-white">Template Knowledge Base</h3>
                    </div>
                    <button onClick={saveTemplate} disabled={!templateFile || templateContent?.type !== 'text'} className="flex items-center space-x-2 bg-blue-600 text-white font-semibold py-2 px-3 rounded-lg hover:bg-blue-500 disabled:bg-gray-600 text-sm">
                        <PlusIcon className="w-5 h-5"/>
                        <span>Save Current Template</span>
                    </button>
                 </div>
                 
                 <input type="text" value={searchQuery} onChange={e => setSearchQuery(e.target.value)} placeholder="Search templates..."
                    className="w-full bg-gray-800/50 text-white p-2 rounded-lg focus:ring-2 focus:ring-yellow-400 focus:outline-none border border-gray-700"/>

                <div className="bg-gray-800/50 p-4 rounded-lg max-h-60 overflow-y-auto">
                    {filteredTemplates.length > 0 ? (
                        <ul className="space-y-2">
                            {filteredTemplates.map(t => (
                                <li key={t.id} className="bg-gray-900/50 p-3 rounded-md flex flex-wrap items-center justify-between gap-2">
                                    <div className="flex-1 min-w-0">
                                        <p className="text-sm font-semibold text-white truncate" title={t.name}>{t.name}</p>
                                        <p className="text-xs text-gray-500">Saved: {t.createdAt}</p>
                                    </div>
                                    <div className="flex-shrink-0 flex items-center space-x-2">
                                        <button onClick={() => useTemplate(t)} className="bg-green-600 text-white text-xs font-bold py-1 px-3 rounded hover:bg-green-500">Use</button>
                                        <button onClick={() => deleteTemplate(t.id)} className="p-1 text-gray-500 hover:text-red-400"><TrashIcon className="w-4 h-4"/></button>
                                    </div>
                                </li>
                            ))}
                        </ul>
                    ) : (
                        <p className="text-sm text-center text-gray-500 py-4">No templates found. Upload and save one to get started.</p>
                    )}
                </div>
             </div>
        )}
    </div>
  );
};