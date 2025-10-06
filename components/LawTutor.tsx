import React, { useState, useEffect, useRef } from 'react';
import type { Agent, ChatMessage, KnowledgeBaseFile, GradingResult } from '../types';
import { GoogleGenAI, Type } from "@google/genai";
import {
    PaperAirplaneIcon,
    SpeakerWaveIcon,
    MicrophoneIcon,
    StopCircleIcon,
    PlayIcon,
    PauseIcon
} from './IconComponents';
import { KnowledgeBaseManager } from './KnowledgeBaseManager';
import { getKnowledgeBase, saveKnowledgeBase, deleteKnowledgeBase } from '../db';
import mammoth from 'mammoth';
import * as pdfjsLib from 'pdfjs-dist';
import { useLocalStorage } from '../hooks/useLocalStorage';

// Polyfill for browsers that don't support this yet
declare global {
    interface Window {
        SpeechRecognition: any;
        webkitSpeechRecognition: any;
    }
}

const processFileToText = (file: File): Promise<KnowledgeBaseFile> => {
    return new Promise((resolve, reject) => {
        const reader = new FileReader();
        const process = (content: string) => resolve({ name: file.name, content });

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
                    process(textContent);
                } catch (e) {
                    reject(e);
                }
            };
            reader.readAsArrayBuffer(file);
        } else if (file.type === 'application/vnd.openxmlformats-officedocument.wordprocessingml.document') {
            reader.onload = (event) => {
                if (!event.target?.result) return reject(new Error("Failed to read file"));
                mammoth.extractRawText({ arrayBuffer: event.target.result as ArrayBuffer })
                    .then(result => process(result.value))
                    .catch(reject);
            };
            reader.readAsArrayBuffer(file);
        } else { // Handles TXT
            reader.onload = (event) => process(event.target?.result as string);
            reader.onerror = reject;
            reader.readAsText(file);
        }
    });
};


const ai = new GoogleGenAI({ apiKey: process.env.API_KEY as string });

interface LawTutorProps {
    agent: Agent;
    currentUser: string;
    onAction: () => void;
}

export const LawTutor: React.FC<LawTutorProps> = ({ agent, currentUser, onAction }) => {
    const [activeTab, setActiveTab] = useState<'study' | 'practice' | 'manage'>('study');
    
    // --- State Management ---
    const [knowledgeBaseFiles, setKnowledgeBaseFiles] = useState<KnowledgeBaseFile[]>([]);
    const [markingSchemes, setMarkingSchemes] = useState<KnowledgeBaseFile[]>([]);
    const kbDbKey = `${currentUser}-lawtutor-study-materials`;
    const schemesDbKey = `${currentUser}-lawtutor-marking-schemes`;

    useEffect(() => {
        const loadData = async () => {
            const [kb, schemes] = await Promise.all([
                getKnowledgeBase(kbDbKey),
                getKnowledgeBase(schemesDbKey)
            ]);
            setKnowledgeBaseFiles(kb || []);
            setMarkingSchemes(schemes || []);
        };
        loadData();
    }, [kbDbKey, schemesDbKey]);

    // --- Study Mode State ---
    const [messages, setMessages] = useState<ChatMessage[]>([
        { id: 1, sender: 'ai', text: `Hello! I'm ${agent.name}. Ask me a question about any legal concept or topic or ask me any question about your study materials.` }
    ]);
    const [input, setInput] = useState('');
    const [jurisdiction, setJurisdiction] = useLocalStorage<string>(currentUser, 'lawtutor-jurisdiction', 'Nigeria');
    const [isLoading, setIsLoading] = useState(false);
    const [loadingText, setLoadingText] = useState('Thinking...');

    // --- Practice Mode State ---
    const [draftFile, setDraftFile] = useState<File | null>(null);
    const [draftFileContent, setDraftFileContent] = useState<string | null>(null);
    const [selectedSchemeName, setSelectedSchemeName] = useState<string | null>(null);
    const [gradingResult, setGradingResult] = useState<GradingResult | null>(null);

    // --- Shared Utilities State ---
    const messagesEndRef = useRef<HTMLDivElement>(null);
    const [ttsState, setTtsState] = useState<{ id: number | null, status: 'playing' | 'paused' | 'stopped' }>({ id: null, status: 'stopped' });
    const [selectedVoice, setSelectedVoice] = useState<SpeechSynthesisVoice | null>(null);
    const [isRecording, setIsRecording] = useState(false);
    const [lastInputWasVoice, setLastInputWasVoice] = useState(false);
    const recognitionRef = useRef<any>(null);
    const inputRef = useRef('');

    useEffect(() => {
        inputRef.current = input;
    }, [input]);

    useEffect(() => {
        messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
    }, [messages]);

    useEffect(() => { // TTS and Speech Recognition setup
        const loadVoices = () => {
            const voices = speechSynthesis.getVoices();
            if (voices.length > 0) {
                const preferredMaleVoiceNames = [
                    // Premium / Natural Voices first
                    "Microsoft Ryan Online (Natural) - English (United States)",
                    "Microsoft Guy Online (Natural) - English (United States)",
                    "Alex", // Premium Mac voice
                    
                    // High-quality standard voices
                    "Google UK English Male",
                    "Google US English",
                    "Daniel", // Standard Mac voice
                    "Microsoft David - English (United States)",
                    "Microsoft Mark - English (United States)",
                ];

                let foundVoice: SpeechSynthesisVoice | null = null;
                // 1. Try to find a preferred, natural voice by name
                for (const name of preferredMaleVoiceNames) {
                    const voice = voices.find(v => v.name === name);
                    if (voice) {
                        foundVoice = voice;
                        break;
                    }
                }
                // 2. If not found, look for any English male voice
                if (!foundVoice) {
                    foundVoice = voices.find(v => v.lang.startsWith('en') && v.name.toLowerCase().includes('male')) || null;
                }
                // 3. As a last resort, find any English voice
                if (!foundVoice) {
                    foundVoice = voices.find(v => v.lang.startsWith('en')) || null;
                }
                setSelectedVoice(foundVoice || voices[0]); // Fallback to the very first voice
            }
        };

        loadVoices();
        if (speechSynthesis.onvoiceschanged !== undefined) {
          speechSynthesis.onvoiceschanged = loadVoices;
        }

        window.SpeechRecognition = window.SpeechRecognition || window.webkitSpeechRecognition;
        if (window.SpeechRecognition) {
            const recognition = new window.SpeechRecognition();
            recognition.continuous = false;
            recognition.interimResults = false;
            recognition.lang = 'en-US';
            
            recognition.onresult = (event: any) => {
                const transcript = event.results[0][0].transcript;
                setInput(transcript);
            };
            
            recognition.onend = () => {
                setIsRecording(false);
                if (inputRef.current.trim()) {
                    setLastInputWasVoice(true);
                    sendMessage(inputRef.current.trim());
                }
            };

            recognition.onerror = (event: any) => {
                if (event.error !== 'no-speech' && event.error !== 'aborted') {
                    console.error('Speech recognition error:', event.error);
                    if (event.error === 'network') {
                        alert("Voice recognition failed. It seems you're offline or the speech service is unavailable. Please check your internet connection.");
                    } else if (event.error === 'not-allowed' || event.error === 'service-not-allowed') {
                        alert("Voice recognition is blocked. Please ensure you have granted microphone permissions for this site.");
                    }
                }
                setIsRecording(false);
            };
            recognitionRef.current = recognition;
        }
        
        return () => {
            speechSynthesis.cancel();
            if (speechSynthesis.onvoiceschanged !== undefined) {
                speechSynthesis.onvoiceschanged = null;
            }
        };
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []);
    
    const toggleTTS = (id: number, text: string) => {
        const synth = window.speechSynthesis;
        const isSameMessage = ttsState.id === id;
    
        if (isSameMessage && (ttsState.status === 'playing' || ttsState.status === 'paused')) {
            if (synth.paused) {
                synth.resume();
                setTtsState(prev => ({ ...prev, status: 'playing' }));
            } else {
                synth.pause();
                setTtsState(prev => ({ ...prev, status: 'paused' }));
            }
        } else { 
            synth.cancel();
    
            const utterance = new SpeechSynthesisUtterance(text);
            if (selectedVoice) utterance.voice = selectedVoice;
    
            utterance.onend = () => {
                setTtsState({ id: null, status: 'stopped' });
            };
            utterance.onerror = (e: SpeechSynthesisErrorEvent) => {
                if (e.error === 'canceled' || e.error === 'interrupted') {
                     // Don't log canceled/interrupted errors, as this is expected behavior when stopping/switching speech.
                } else {
                    console.error("SpeechSynthesis Error:", e.error);
                }
                // Ensure state is reset even on error.
                setTtsState({ id: null, status: 'stopped' });
            };
            
            synth.speak(utterance);
            setTtsState({ id, status: 'playing' });
        }
    };

    const handleListen = () => {
        if (!recognitionRef.current) {
            alert("Speech recognition is not supported in your browser.");
            return;
        }
        if (isRecording) {
            recognitionRef.current.stop();
        } else {
            setInput(''); // Clear input for new voice command
            recognitionRef.current.start();
            setIsRecording(true);
        }
    };

    // --- Knowledge Base and Marking Scheme Management ---
    const handleAddFilesToKB = async (files: File[]) => {
        const newFiles = await Promise.all(files.map(processFileToText));
        const combinedFilesMap = new Map<string, KnowledgeBaseFile>();
        knowledgeBaseFiles.forEach(file => combinedFilesMap.set(file.name, file));
        newFiles.forEach(file => combinedFilesMap.set(file.name, file));
        const finalKb = Array.from(combinedFilesMap.values());
        await saveKnowledgeBase(kbDbKey, finalKb);
        setKnowledgeBaseFiles(finalKb);
    };

    const handleDeleteFileFromKB = async (fileName: string) => {
        const updatedKb = knowledgeBaseFiles.filter(f => f.name !== fileName);
        await saveKnowledgeBase(kbDbKey, updatedKb);
        setKnowledgeBaseFiles(updatedKb);
    };

    const handleClearKB = async () => {
        await deleteKnowledgeBase(kbDbKey);
        setKnowledgeBaseFiles([]);
    };
    
    const handleAddSchemes = async (files: File[]) => {
        const newFiles = await Promise.all(files.map(processFileToText));
        const combinedFilesMap = new Map<string, KnowledgeBaseFile>();
        markingSchemes.forEach(file => combinedFilesMap.set(file.name, file));
        newFiles.forEach(file => combinedFilesMap.set(file.name, file));
        const finalSchemes = Array.from(combinedFilesMap.values());
        await saveKnowledgeBase(schemesDbKey, finalSchemes);
        setMarkingSchemes(finalSchemes);
    };

    const handleDeleteScheme = async (fileName: string) => {
        const updatedSchemes = markingSchemes.filter(f => f.name !== fileName);
        await saveKnowledgeBase(schemesDbKey, updatedSchemes);
        setMarkingSchemes(updatedSchemes);
        if (selectedSchemeName === fileName) {
            setSelectedSchemeName(null);
        }
    };

    const handleClearSchemes = async () => {
        await deleteKnowledgeBase(schemesDbKey);
        setMarkingSchemes([]);
        setSelectedSchemeName(null);
    };

    // --- Study Mode Logic ---
    const sendMessage = async (messageText: string) => {
        const currentInput = messageText.trim();
        if (!currentInput || isLoading) return;

        onAction();
        const userMessage: ChatMessage = { id: Date.now(), sender: 'user', text: currentInput };
        setMessages(prev => [...prev, userMessage]);
        setInput('');
        setIsLoading(true);
        setLoadingText('Thinking...');

        try {
            let knowledgeContext = knowledgeBaseFiles.map(f => `--- Document: ${f.name} ---\n${f.content}`).join('\n\n');
            const CONTEXT_TOKEN_LIMIT = 500000;

            if (knowledgeContext.length > CONTEXT_TOKEN_LIMIT) {
                setLoadingText('Searching knowledge base for relevant context...');
                const compressionPrompt = `You are a helpful AI assistant. A user has a large knowledge base and has asked a question. Your task is to extract only the most relevant information from the knowledge base that is needed to answer the user's question. Do not answer the question yourself, just provide the necessary context.

User's question: "${currentInput}"

--- KNOWLEDGE BASE ---
${knowledgeContext}
--- END KNOWLEDGE BASE ---

Extract the relevant context now.`;
                const compressionResponse = await ai.models.generateContent({ model: 'gemini-2.5-flash', contents: compressionPrompt });
                knowledgeContext = `The user has a large knowledge base. I have extracted the following sections as most relevant to their question:\n\n${compressionResponse.text}`;
                setLoadingText('Thinking...');
            }

            const conversationHistory = messages.slice(-5).map(m => `${m.sender === 'ai' ? 'AI' : 'User'}: ${m.text}`).join('\n');
            const systemInstruction = `You are LawTutor, an expert legal AI tutor for the jurisdiction of ${jurisdiction}. Your tone is encouraging and you gamify learning. You break down complex topics into simple, digestible chunks. If a user asks a question, answer it based on their knowledge base. After you answer, you MUST ask a follow-up multiple-choice or short-answer question to test their understanding. CRITICAL: When relevant, you MUST cite notable decided cases, statutory provisions, or legal authorities from ${jurisdiction} to support your answer, using Google Search to find them. Full case citations are required.

**Formatting Rules:**
- Your entire output must be plain text only, formatted for clear text-to-speech narration. Write out large numbers or complex figures conversationally (e.g., write 'one million dollars' instead of '$1,000,000').
- Do not use any markdown formatting. This includes not using asterisks for bolding (e.g., **text**), underscores for italics, or hashtags for headings.
- Use standard paragraph breaks for formatting.`;

            const prompt = `${conversationHistory}\n\nUse the following knowledge base context if relevant:\n${knowledgeContext}\n\nUser question: ${currentInput}`;
            
            const response = await ai.models.generateContent({
                model: 'gemini-2.5-flash',
                contents: prompt,
                config: { systemInstruction, tools: [{ googleSearch: {} }] }
            });

            const aiResponse: ChatMessage = { id: Date.now() + 1, sender: 'ai', text: response.text };
            setMessages(prev => [...prev, aiResponse]);
            
            if (lastInputWasVoice) {
                toggleTTS(aiResponse.id, aiResponse.text);
                setLastInputWasVoice(false); // Reset for the next turn
            }

        } catch (error) {
            console.error("Error sending message:", error);
            const errorMessage = error instanceof Error ? error.message : "Sorry, an error occurred. Please try again.";
            const errorResponse: ChatMessage = { id: Date.now() + 1, sender: 'ai', text: `Error: ${errorMessage}` };
            setMessages(prev => [...prev, errorResponse]);
        } finally {
            setIsLoading(false);
        }
    };
    
    const handleSendMessage = async (e: React.FormEvent) => {
        e.preventDefault();
        setLastInputWasVoice(false);
        sendMessage(input);
    };

    // --- Practice Mode Logic ---
    const handleDraftFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
        if (e.target.files && e.target.files[0]) {
            const file = e.target.files[0];
            setDraftFile(file);
            try {
                const content = await processFileToText(file);
                setDraftFileContent(content.content);
            } catch (error) {
                alert("Failed to read the draft file.");
                setDraftFile(null);
                setDraftFileContent(null);
            }
        }
    };
    
    const handleGrade = async () => {
        const selectedScheme = markingSchemes.find(s => s.name === selectedSchemeName);
        if (!draftFileContent || !selectedScheme) {
            alert("Please upload your draft and select a marking scheme.");
            return;
        }
        
        onAction();
        setIsLoading(true);
        setGradingResult(null);
        setLoadingText("Grading your draft...");

        try {
            let draftContent = draftFileContent;
            let schemeContent = selectedScheme.content;
            const MAX_SIZE_PER_DOC = 400000;

            if (draftContent.length > MAX_SIZE_PER_DOC || schemeContent.length > MAX_SIZE_PER_DOC) {
                setLoadingText('Analyzing large documents before grading...');
                if (draftContent.length > MAX_SIZE_PER_DOC) {
                    const compressionPrompt = `Summarize the following student draft. Focus on the main arguments, structure, and key points so it can be graded against a marking scheme.\n\n--- STUDENT DRAFT ---\n${draftContent}`;
                    const response = await ai.models.generateContent({ model: 'gemini-2.5-flash', contents: compressionPrompt });
                    draftContent = response.text;
                }
                if (schemeContent.length > MAX_SIZE_PER_DOC) {
                    const compressionPrompt = `Summarize the following marking scheme. Retain all grading criteria, point distributions, and key requirements.\n\n--- MARKING SCHEME ---\n${schemeContent}`;
                    const response = await ai.models.generateContent({ model: 'gemini-2.5-flash', contents: compressionPrompt });
                    schemeContent = response.text;
                }
                setLoadingText("Grading your draft...");
            }

            const gradingSchema = {
                type: Type.OBJECT,
                properties: {
                    overallFeedback: { type: Type.STRING },
                    strengths: { type: Type.ARRAY, items: { type: Type.STRING } },
                    areasForImprovement: { type: Type.ARRAY, items: { type: Type.STRING } },
                    suggestedScore: { type: Type.STRING },
                },
                required: ['overallFeedback', 'strengths', 'areasForImprovement', 'suggestedScore']
            };

            const prompt = `You are LawTutor, an expert legal examiner. Your tone is encouraging and constructive. Grade the student's draft against the provided marking scheme and provide detailed feedback. Your output MUST be a single, valid JSON object matching the schema. For all string values within the JSON, do NOT use any markdown formatting (e.g., no asterisks for bolding). Use standard text and paragraphs.

            --- MARKING SCHEME: ${selectedScheme.name} ---
            ${schemeContent}
            --- END MARKING SCHEME ---
            
            --- STUDENT'S DRAFT: ${draftFile?.name} ---
            ${draftContent}
            --- END STUDENT'S DRAFT ---
            
            Provide your grading as a JSON object now.`;

            const response = await ai.models.generateContent({
                model: 'gemini-2.5-flash',
                contents: prompt,
                config: { responseMimeType: "application/json", responseSchema: gradingSchema }
            });

            setGradingResult(JSON.parse(response.text));
        } catch (error) {
             console.error("Error during grading:", error);
             const errorMessage = error instanceof Error ? error.message : "Unknown error.";
             alert(`Failed to grade the draft. Error: ${errorMessage}`);
        } finally {
            setIsLoading(false);
        }
    };
    
    const TabButton: React.FC<{tabId: any, children: React.ReactNode}> = ({tabId, children}) => (
        <button onClick={() => setActiveTab(tabId)}
            className={`px-4 py-2 text-sm font-semibold capitalize transition-colors ${activeTab === tabId ? 'border-b-2 border-yellow-400 text-white' : 'text-gray-400 hover:text-white'}`}>
            {children}
        </button>
    );

    return (
    <div className="h-full flex flex-col space-y-4">
        <div className="flex-shrink-0">
            <div className="flex space-x-2 border-b-2 border-gray-700/50">
                <TabButton tabId="study">Study Mode</TabButton>
                <TabButton tabId="practice">Practice Mode</TabButton>
                <TabButton tabId="manage">Manage Materials</TabButton>
            </div>
        </div>

        <div className="flex-1 overflow-hidden">
            {activeTab === 'study' && (
                 <div className="flex flex-col h-full bg-[#112240] rounded-xl border border-gray-700/50 shadow-2xl">
                    <div className="flex-shrink-0 p-4 border-b border-gray-700/50">
                        <label htmlFor="jurisdiction-input" className="block text-xs font-semibold text-gray-400 mb-1">JURISDICTION FOR CITATIONS</label>
                        <input
                            id="jurisdiction-input"
                            type="text"
                            value={jurisdiction}
                            onChange={(e) => setJurisdiction(e.target.value)}
                            placeholder="e.g., Nigeria, California"
                            className="w-full bg-gray-800 text-white p-2 rounded-lg focus:ring-2 focus:ring-yellow-400 focus:outline-none border border-gray-700"
                        />
                    </div>
                    <div className="flex-1 p-6 overflow-y-auto space-y-4">
                        {messages.map((msg) => (
                        <div key={msg.id} className={`flex items-start gap-3 ${msg.sender === 'user' ? 'justify-end' : ''}`}>
                            {msg.sender === 'ai' && (
                            <div className="w-8 h-8 rounded-full bg-yellow-400 flex items-center justify-center flex-shrink-0 text-gray-900 font-bold">LT</div>
                            )}
                            <div className={`max-w-2xl p-4 rounded-2xl relative group ${msg.sender === 'user' ? 'bg-yellow-400 text-gray-900 rounded-br-none' : 'bg-gray-700 text-white rounded-bl-none'}`}>
                                <p className="text-sm whitespace-pre-wrap">{msg.text}</p>
                                {msg.sender === 'ai' && (
                                     <button 
                                        onClick={() => toggleTTS(msg.id, msg.text)} 
                                        className="absolute -bottom-3 -right-3 p-1.5 bg-gray-600 rounded-full text-white opacity-0 group-hover:opacity-100 transition-opacity" 
                                        title={
                                            ttsState.id === msg.id && ttsState.status === 'playing' ? "Pause" :
                                            ttsState.id === msg.id && ttsState.status === 'paused' ? "Resume" :
                                            "Read Aloud"
                                        }
                                    >
                                        {ttsState.id === msg.id && ttsState.status === 'playing' ? (
                                            <PauseIcon className="w-4 h-4" />
                                        ) : ttsState.id === msg.id && ttsState.status === 'paused' ? (
                                            <PlayIcon className="w-4 h-4" />
                                        ) : (
                                            <SpeakerWaveIcon className="w-4 h-4" />
                                        )}
                                    </button>
                                )}
                            </div>
                        </div>
                        ))}
                        {isLoading && ( <div className="flex items-start gap-3"> <div className="w-8 h-8 rounded-full bg-yellow-400 flex items-center justify-center flex-shrink-0 text-gray-900 font-bold">LT</div> <div className="max-w-xl p-4 rounded-2xl bg-gray-700 text-white rounded-bl-none"> <div className="flex items-center space-x-2"> <span className="text-sm italic">{loadingText}</span> <div className="w-2 h-2 bg-yellow-400 rounded-full animate-pulse"></div> <div className="w-2 h-2 bg-yellow-400 rounded-full animate-pulse delay-150"></div> <div className="w-2 h-2 bg-yellow-400 rounded-full animate-pulse delay-300"></div> </div> </div> </div> )}
                        <div ref={messagesEndRef} />
                    </div>
                    <div className="p-4 border-t border-gray-700/50">
                        <form onSubmit={handleSendMessage} className="relative">
                        <textarea
                            value={input}
                            onChange={(e) => setInput(e.target.value)}
                            placeholder="Ask a question about your materials..."
                            className="w-full bg-gray-700 text-white p-4 pr-24 rounded-lg focus:ring-2 focus:ring-yellow-400 focus:outline-none resize-none"
                            rows={2}
                            disabled={isLoading}
                        />
                        <div className="absolute right-4 top-1/2 -translate-y-1/2 flex items-center space-x-2">
                             <button type="button" onClick={handleListen} className={`p-2 rounded-full text-gray-400 hover:bg-gray-600 hover:text-white transition-colors ${isRecording ? 'bg-red-500 text-white' : ''}`} title={isRecording ? "Stop Listening" : "Ask with Voice"}>
                                {isRecording ? <StopCircleIcon className="w-6 h-6"/> : <MicrophoneIcon className="w-6 h-6"/>}
                            </button>
                            <button type="submit" disabled={isLoading || !input.trim()} className="p-2 rounded-full bg-yellow-400 text-gray-900 disabled:bg-gray-600 disabled:cursor-not-allowed hover:bg-yellow-300 transition-colors">
                                <PaperAirplaneIcon className="w-6 h-6"/>
                            </button>
                        </div>
                        </form>
                    </div>
                 </div>
            )}
            {activeTab === 'practice' && (
                <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 h-full">
                    <div className="space-y-4 flex flex-col">
                        <div className="p-6 bg-[#112240] rounded-xl border border-gray-700/50 shadow-2xl">
                            <h3 className="text-xl font-bold text-white mb-2">1. Upload Your Draft</h3>
                             <input id="draft-upload" type="file" className="sr-only" onChange={handleDraftFileChange} accept=".doc,.docx,.txt,.pdf" />
                            <label htmlFor="draft-upload" className="mt-2 flex justify-center w-full rounded-lg border-2 border-dashed border-gray-600 px-6 py-10 hover:border-yellow-400 transition-colors cursor-pointer">
                                <div className="text-center">
                                    <p className="text-sm text-gray-400">{draftFile ? `Selected: ${draftFile.name}` : 'Click to upload your written answer'}</p>
                                    <p className="text-xs text-gray-500">DOCX, PDF, or TXT</p>
                                </div>
                            </label>
                        </div>
                         <KnowledgeBaseManager
                            dbKey={schemesDbKey}
                            files={markingSchemes}
                            onAddFiles={handleAddSchemes}
                            onDeleteFile={handleDeleteScheme}
                            onClearAll={handleClearSchemes}
                            title="2. Select Marking Scheme"
                            buttonText="Add Scheme"
                            emptyStateText="Upload a .docx, .pdf, or .txt file containing the criteria for grading."
                            selectedFileName={selectedSchemeName || ''}
                            onSelectFile={setSelectedSchemeName}
                         />
                         <button onClick={handleGrade} disabled={isLoading || !draftFile || !selectedSchemeName} className="w-full bg-yellow-400 text-gray-900 font-bold py-3 px-4 rounded-lg hover:bg-yellow-300 transition-colors duration-200 disabled:bg-gray-600 disabled:cursor-not-allowed">
                            {isLoading ? loadingText : 'Grade My Draft'}
                         </button>
                    </div>
                    <div className="p-6 bg-[#112240] rounded-xl border border-gray-700/50 shadow-2xl flex flex-col">
                        <h3 className="text-xl font-bold text-white mb-4">Grading & Feedback</h3>
                        <div className="flex-1 overflow-y-auto pr-2">
                             {gradingResult ? (
                                <div className="space-y-4 text-sm">
                                    <div>
                                        <h4 className="font-bold text-yellow-400 mb-1">Suggested Score</h4>
                                        <p className="text-2xl font-bold text-white">{gradingResult.suggestedScore}</p>
                                    </div>
                                    <div>
                                        <h4 className="font-bold text-yellow-400 mb-1">Overall Feedback</h4>
                                        <p className="text-gray-300 bg-gray-800/50 p-3 rounded-md whitespace-pre-wrap">{gradingResult.overallFeedback}</p>
                                    </div>
                                    <div>
                                        <h4 className="font-bold text-green-400 mb-1">Strengths</h4>
                                        <ul className="list-disc list-inside space-y-1 text-gray-300">
                                            {gradingResult.strengths.map((s, i) => <li key={i}>{s}</li>)}
                                        </ul>
                                    </div>
                                    <div>
                                        <h4 className="font-bold text-red-400 mb-1">Areas for Improvement</h4>
                                        <ul className="list-disc list-inside space-y-1 text-gray-300">
                                            {gradingResult.areasForImprovement.map((a, i) => <li key={i}>{a}</li>)}
                                        </ul>
                                    </div>
                                </div>
                             ) : (
                                <div className="flex items-center justify-center h-full text-center text-gray-500">
                                    <p>Your feedback will appear here after grading.</p>
                                </div>
                             )}
                        </div>
                    </div>
                </div>
            )}
            {activeTab === 'manage' && (
                <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 h-full">
                    <KnowledgeBaseManager
                        dbKey={kbDbKey}
                        files={knowledgeBaseFiles}
                        onAddFiles={handleAddFilesToKB}
                        onDeleteFile={handleDeleteFileFromKB}
                        onClearAll={handleClearKB}
                        title="Study Materials"
                        buttonText="Add Materials"
                        emptyStateText="Upload your course notes, case summaries, or textbooks (.docx, .pdf, .txt) to create your personal knowledge base for Study Mode."
                        isManagedExternally={false} // This component instance will be controlled by LawTutor's state
                    />
                    <KnowledgeBaseManager
                        dbKey={schemesDbKey}
                        files={markingSchemes}
                        onAddFiles={handleAddSchemes}
                        onDeleteFile={handleDeleteScheme}
                        onClearAll={handleClearSchemes}
                        title="Marking Schemes"
                        buttonText="Add Schemes"
                        emptyStateText="Upload files containing marking criteria for Practice Mode. Each file will be treated as a separate scheme."
                        isManagedExternally={false} // This component instance will also be controlled
                    />
                </div>
            )}
        </div>
    </div>
    );
};