
import React, { useState, useEffect } from 'react';
import type { KnowledgeBaseFile } from '../types';
import { BookOpenIcon, TrashIcon } from './IconComponents';
import mammoth from 'mammoth';
import * as pdfjsLib from 'pdfjs-dist';
import { getKnowledgeBase, saveKnowledgeBase, deleteKnowledgeBase } from '../db';

const processFileToText = (file: File): Promise<string> => {
    return new Promise((resolve, reject) => {
        const reader = new FileReader();
        if (file.type === 'application/pdf') {
            reader.onload = async (event) => {
                try {
                    const pdf = await pdfjsLib.getDocument({ data: event.target?.result as ArrayBuffer }).promise;
                    let textContent = '';
                    for (let i = 1; i <= pdf.numPages; i++) {
                        const page = await pdf.getPage(i);
                        const text = await page.getTextContent();
                        textContent += text.items.map(item => ('str' in item ? item.str : '')).join(' \n');
                    }
                    resolve(textContent);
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
                        .then(result => resolve(result.value))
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
                    resolve(event.target.result as string);
                 } else {
                    reject(new Error("Failed to read text file."));
                 }
            };
            reader.onerror = reject;
            reader.readAsText(file);
        }
    });
};

interface KnowledgeBaseManagerProps {
    dbKey: string;
    files: KnowledgeBaseFile[];
    onAddFiles: (files: File[]) => Promise<void>;
    onDeleteFile: (fileName: string) => Promise<void>;
    onClearAll: () => Promise<void>;
    title: string;
    buttonText: string;
    emptyStateText: string;
    isManagedExternally?: boolean;
    selectedFileName?: string;
    onSelectFile?: (fileName: string) => void;
}

export const KnowledgeBaseManager: React.FC<KnowledgeBaseManagerProps> = ({ 
    dbKey, 
    files,
    onAddFiles, 
    onDeleteFile, 
    onClearAll,
    title, 
    buttonText, 
    emptyStateText,
    isManagedExternally = false,
    selectedFileName,
    onSelectFile,
}) => {
    const [knowledgeBaseFiles, setKnowledgeBaseFiles] = useState<KnowledgeBaseFile[]>([]);
    const [isLoading, setIsLoading] = useState(false);
    const [processingFileNames, setProcessingFileNames] = useState<string[]>([]);
    
    // Internal state for when the component manages its own data (Study Mode)
    useEffect(() => {
        if (isManagedExternally) {
            const loadKB = async () => {
                 if (!dbKey) return;
                try {
                    const storedKb = await getKnowledgeBase(dbKey);
                    setKnowledgeBaseFiles(storedKb || []);
                } catch (error) {
                    console.error("Could not read knowledge base from IndexedDB", error);
                }
            };
            loadKB();
        }
    }, [dbKey, isManagedExternally]);

    const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
        const uploadedFiles = e.target.files;
        if (!uploadedFiles || uploadedFiles.length === 0) return;

        setIsLoading(true);
        setProcessingFileNames(Array.from(uploadedFiles).map((f: File) => f.name));

        try {
            if (isManagedExternally) {
                // Logic for self-managed component (Study Mode)
                const currentFiles = await getKnowledgeBase(dbKey) || [];
                const newFiles = await Promise.all(
                    Array.from(uploadedFiles).map(async (file: File) => ({
                        name: file.name,
                        content: await processFileToText(file)
                    }))
                );

                const combinedFilesMap = new Map<string, KnowledgeBaseFile>();
                currentFiles.forEach(file => combinedFilesMap.set(file.name, file));
                newFiles.forEach(file => combinedFilesMap.set(file.name, file));
                
                const updatedKbFiles = Array.from(combinedFilesMap.values());
                
                await saveKnowledgeBase(dbKey, updatedKbFiles);
                const freshFiles = await getKnowledgeBase(dbKey); // Re-fetch for consistency
                setKnowledgeBaseFiles(freshFiles || []);
                alert(`${newFiles.length} file(s) processed. Knowledge base now contains ${(freshFiles || []).length} document(s).`);
            } else {
                // Logic for controlled component (Practice Mode)
                await onAddFiles(Array.from(uploadedFiles));
            }
        } catch (error) {
            console.error("Error updating knowledge base:", error);
            alert("Failed to process one or more files. Please check the file formats and try again.");
        } finally {
            setIsLoading(false);
            setProcessingFileNames([]);
            e.target.value = ''; // Reset file input
        }
    };

    const deleteFile = async (fileName: string) => {
        if (isManagedExternally) {
             const currentFiles = await getKnowledgeBase(dbKey) || [];
             const updatedFiles = currentFiles.filter(f => f.name !== fileName);
             await saveKnowledgeBase(dbKey, updatedFiles);
             const freshFiles = await getKnowledgeBase(dbKey); // Re-fetch
             setKnowledgeBaseFiles(freshFiles || []);
        } else {
            await onDeleteFile(fileName);
        }
    };

    const clearKnowledgeBase = async () => {
         if (isManagedExternally) {
            await deleteKnowledgeBase(dbKey);
            setKnowledgeBaseFiles([]);
         } else {
            await onClearAll();
         }
    };

    const displayFiles = isManagedExternally ? knowledgeBaseFiles : files;

    return (
        <div className="p-6 bg-[#112240] rounded-xl border border-gray-700/50 shadow-2xl h-full flex flex-col">
            <div className="flex items-center justify-between mb-4 flex-shrink-0">
                 <div className="flex items-center space-x-3 overflow-hidden">
                    <BookOpenIcon className="h-6 w-6 text-yellow-400 flex-shrink-0"/>
                    <h3 className="text-xl font-bold text-white truncate" title={title}>{title}</h3>
                 </div>
                 <div className="flex items-center space-x-2 flex-shrink-0">
                    <label htmlFor={`kb-upload-${dbKey}`} className={`cursor-pointer bg-yellow-400 text-gray-900 font-bold py-2 px-4 rounded-lg hover:bg-yellow-300 transition-colors text-sm ${isLoading ? 'opacity-50 cursor-not-allowed' : ''}`}>
                        {isLoading ? 'Processing...' : buttonText}
                    </label>
                    <input id={`kb-upload-${dbKey}`} type="file" className="sr-only" onChange={handleFileChange} disabled={isLoading} accept=".doc,.docx,.txt,.pdf" multiple />
                    {displayFiles.length > 0 && (
                        <button onClick={clearKnowledgeBase} className="bg-red-600 text-white font-bold py-2 px-4 rounded-lg hover:bg-red-500 transition-colors text-sm">
                            Clear All
                        </button>
                    )}
                 </div>
            </div>
            <div className="bg-gray-800/50 p-4 rounded-lg min-h-[6rem] flex-1 overflow-y-auto">
                 {isLoading && (
                    <div>
                        <p className="text-sm text-yellow-400 mb-2">Processing {processingFileNames.length} file(s):</p>
                        <ul className="list-disc list-inside text-sm text-gray-300 space-y-1">
                            {processingFileNames.map(name => <li key={name}>{name}</li>)}
                        </ul>
                    </div>
                 )}
                 {!isLoading && displayFiles.length > 0 && (
                    <ul className="space-y-1">
                        {displayFiles.map(file => {
                            const isSelected = file.name === selectedFileName;
                            
                            // Render non-interactive style if no selection handler is provided (Study Mode)
                            if (!onSelectFile) {
                                return (
                                    <li key={file.name} className="flex items-center justify-between bg-gray-900/50 p-2 rounded-md">
                                        <span className="truncate text-sm text-gray-300" title={file.name}>{file.name}</span>
                                        <button onClick={() => deleteFile(file.name)} className="text-gray-500 hover:text-red-400 p-1 ml-2 flex-shrink-0" title={`Delete ${file.name}`}>
                                            <TrashIcon className="w-4 h-4" />
                                        </button>
                                    </li>
                                )
                            }
                            
                            // Render selectable style (Practice Mode)
                            return (
                                <li key={file.name}>
                                    <button
                                    onClick={() => onSelectFile(file.name)}
                                    className={`w-full flex items-center justify-between text-left p-2 rounded-md transition-colors border ${isSelected ? 'bg-yellow-400/20 border-yellow-500' : 'bg-gray-900/50 border-transparent hover:bg-gray-700/50'}`}
                                    >
                                        <span className={`truncate text-sm ${isSelected ? 'text-yellow-300 font-semibold' : 'text-gray-300'}`} title={file.name}>
                                            {file.name}
                                        </span>
                                        <button onClick={(e) => { e.stopPropagation(); deleteFile(file.name); }} className="text-gray-500 hover:text-red-400 p-1 ml-2 flex-shrink-0" title={`Delete ${file.name}`}>
                                            <TrashIcon className="w-4 h-4" />
                                        </button>
                                    </button>
                                </li>
                            );
                        })}
                    </ul>
                 )}
                 {!isLoading && displayFiles.length === 0 && (
                    <p className="text-sm text-gray-400">
                        {emptyStateText}
                    </p>
                 )}
            </div>
        </div>
    );
};