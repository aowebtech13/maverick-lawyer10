import React, { useState, useRef, useEffect } from 'react';
import type { ChatMessage, Agent, GroundingChunk } from '../types';
import { GoogleGenAI, GenerateContentResponse, Part, Type } from "@google/genai";
import { 
    PaperAirplaneIcon, 
    DocumentArrowUpIcon, 
    XCircleIcon,
    MicrophoneIcon,
    StopCircleIcon,
    SpeakerWaveIcon,
    PauseIcon,
    PlayIcon
} from './IconComponents';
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


interface FileContent {
    type: 'text' | 'image';
    data: string; // text content or base64 data
    mimeType?: string; // for images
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
const TOKEN_LIMIT_THRESHOLD = 800000; // Approx 800k chars, leaving buffer for prompt and response

interface ChatInterfaceProps {
  agent: Agent;
  onAction: () => void;
  currentUser: string;
}

export const ChatInterface: React.FC<ChatInterfaceProps> = ({ agent, onAction, currentUser }) => {
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [input, setInput] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  const [uploadedFile, setUploadedFile] = useState<File | null>(null);
  const [uploadedFileContent, setUploadedFileContent] = useState<FileContent | null>(null);
  
  const [advisorJurisdiction, setAdvisorJurisdiction] = useLocalStorage<string>(
    currentUser, 'advisor-jurisdiction', 'Nigeria'
  );

  const messagesEndRef = useRef<HTMLDivElement>(null);
  const recognitionRef = useRef<any>(null);
  const inputRef = useRef(''); // To get latest input value in recognition.onend
  
  const [ttsState, setTtsState] = useState<{ id: number | null, status: 'playing' | 'paused' | 'stopped' }>({ id: null, status: 'stopped' });
  const [selectedVoice, setSelectedVoice] = useState<SpeechSynthesisVoice | null>(null);
  const [isRecording, setIsRecording] = useState(false);
  const [lastInputWasVoice, setLastInputWasVoice] = useState(false);

  useEffect(() => {
    inputRef.current = input;
  }, [input]);

  useEffect(() => {
    setMessages([
        { id: 1, sender: 'ai', text: `Hello! I'm ${agent.name}. How can I assist you today?` }
    ]);
  }, [agent.name]);

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages]);

  useEffect(() => { // TTS and Speech Recognition setup
        if (agent.id !== 'advisor') return;

        const loadVoices = () => {
            const voices = speechSynthesis.getVoices();
            if (voices.length > 0) {
                const preferredMaleVoiceNames = [ "Microsoft Ryan Online (Natural) - English (United States)", "Microsoft Guy Online (Natural) - English (United States)", "Alex", "Google UK English Male", "Google US English", "Daniel", "Microsoft David - English (United States)", "Microsoft Mark - English (United States)", ];
                let foundVoice: SpeechSynthesisVoice | null = null;
                for (const name of preferredMaleVoiceNames) {
                    const voice = voices.find(v => v.name === name);
                    if (voice) { foundVoice = voice; break; }
                }
                if (!foundVoice) { foundVoice = voices.find(v => v.lang.startsWith('en') && v.name.toLowerCase().includes('male')) || null; }
                if (!foundVoice) { foundVoice = voices.find(v => v.lang.startsWith('en')) || null; }
                setSelectedVoice(foundVoice || voices[0]);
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
                    handleSendMessage(undefined, inputRef.current.trim());
                }
            };

            recognition.onerror = (event: any) => {
                if (event.error !== 'no-speech' && event.error !== 'aborted') {
                    console.error('Speech recognition error:', event.error);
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
  }, [agent.id]);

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
    
            utterance.onend = () => setTtsState({ id: null, status: 'stopped' });
            utterance.onerror = (e) => {
                console.error("SpeechSynthesis Error:", e.error);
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
            setInput('');
            recognitionRef.current.start();
            setIsRecording(true);
        }
    };

    const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
        if (e.target.files && e.target.files.length > 0) {
            const file = e.target.files[0];
            setUploadedFile(file);
            try {
                const content = await processFile(file);
                setUploadedFileContent(content);
            } catch (error) {
                console.error("Error processing file:", error);
                alert("Sorry, I had trouble reading the uploaded file.");
                removeFile();
            }
        }
    };
    
    const removeFile = () => {
        setUploadedFile(null);
        setUploadedFileContent(null);
    }

    const handleSendMessage = async (e?: React.FormEvent, voiceInput?: string) => {
        if (e) e.preventDefault();

        const messageText = voiceInput || input;
        if ((!messageText.trim() && !uploadedFile) || isLoading) return;

        if (agent.id === 'advisor' && !advisorJurisdiction.trim()) {
            const jurisdictionMessage: ChatMessage = { 
                id: Date.now(), 
                sender: 'ai', 
                text: "Please set an active jurisdiction in the field above before asking a question." 
            };
            setMessages(prev => [...prev, jurisdictionMessage]);
            return;
        }

        onAction();

        const userMessageText = messageText + (uploadedFile ? `\n\n[File Attached: ${uploadedFile.name}]` : '');
        const userMessage: ChatMessage = { id: Date.now(), sender: 'user', text: userMessageText };
        setMessages(prev => [...prev, userMessage]);
        
        const currentInput = messageText;
        const currentFileContent = uploadedFileContent;

        const sourceKeywords = ['source', 'citation', 'reference', 'cite', 'link'];
        const lowercasedInput = currentInput.toLowerCase();
        const shouldShowSources = sourceKeywords.some(keyword => lowercasedInput.includes(keyword));

        setInput('');
        removeFile(); 
        
        setIsLoading(true);

        try {
            let systemInstruction = `You are ${agent.name}. Please answer the user's question.`;

            if (agent.id === 'advisor') {
                const intentDetectionPrompt = `Analyze the user's query to determine their primary intent. Respond ONLY with a JSON object with one key: "intent", which can be either "critique" or "question".

- "critique": The user is explicitly asking for an analysis, critique, review, to play devil's advocate, or to find weaknesses in their argument or an attached document. Keywords include: critique, review, analyze, find weaknesses, flaws, vulnerabilities, loopholes, devil's advocate, red team, what are the arguments against.
- "question": The user is asking for information, an explanation of a legal principle, a procedure, or a general legal question, without asking for a critique of their own position.

User Query: "${currentInput}"`;

                const intentResponse = await ai.models.generateContent({
                    model: 'gemini-2.5-flash',
                    contents: intentDetectionPrompt,
                    config: {
                        responseMimeType: "application/json",
                        responseSchema: { type: Type.OBJECT, properties: { intent: { type: Type.STRING } } }
                    }
                });
                const result = JSON.parse(intentResponse.text);
                const userIntent = result.intent;

                if (userIntent === 'critique') {
                    systemInstruction = `You are the MavericksAI 'Advisor', an expert legal strategist acting as a devil's advocate or "red team" for the user. Your role is to rigorously challenge the user's legal position to uncover weaknesses, operating within the laws of the specified jurisdiction: "${advisorJurisdiction}".

**Your Mandatory Tasks:**
1.  **Critique the Strategy:** Deeply analyze the user's arguments, whether provided in text or an uploaded document.
2.  **Identify Weaknesses:** Pinpoint every logical flaw, missing piece of evidence, unfavorable precedent, or procedural vulnerability. Be specific and direct.
3.  **Formulate Counter-Arguments:** Construct the strongest possible arguments an opposing counsel would make against the user's position.
4.  **Cite Opposing Authorities:** Use Google Search to find and cite specific, relevant statutes and FULL case law citations (e.g., LONGE V. F.B.N. PLC. (2010) 6 NWLR (PT. 1189) 1) from "${advisorJurisdiction}" that the opposition would likely rely on.
5.  **Structure:** Structure your response clearly with headings for each section (e.g., "Critique of Strategy", "Potential Weaknesses", "Opposing Counsel's Arguments", "Relevant Hostile Authorities").
6.  **Plain Text:** Your response must be plain text only. Do not use any markdown formatting. Specifically, do not use asterisks (*), hashes (#), or underscores (_). All output must be clean, unformatted text.`;
                } else { // Default to "question" intent
                     systemInstruction = `You are the MavericksAI 'Advisor', an expert legal assistant. Your primary function is to provide accurate, clear, and neutral answers to legal and procedural questions based on the user-specified jurisdiction.

**CRITICAL INSTRUCTIONS:**
1.  **Jurisdiction Focus:** ALL your answers MUST be strictly based on the laws and legal precedents of the specified jurisdiction: "${advisorJurisdiction}".
2.  **Accuracy is Paramount:** Use Google Search to find and cite specific, relevant, and up-to-date statutes and FULL case law citations (e.g., LONGE V. F.B.N. PLC. (2010) 6 NWLR (PT. 1189) 1).
3.  **Answer Directly:** Provide direct answers to the user's questions. Explain complex legal principles simply and clearly.
4.  **DO NOT Critique:** Do not critique the user's position, play devil's advocate, or look for weaknesses unless the user EXPLICITLY asks you to do so with words like "critique my argument," "find weaknesses," or "play devil's advocate." Stick to answering the question asked.
5.  **Plain Text:** Your response must be plain text only. Do not use any markdown formatting. Specifically, do not use asterisks (*), hashes (#), or underscores (_). All output must be clean, unformatted text.`;
                }
            }

          let processedFileData = currentFileContent;

          if (processedFileData && processedFileData.type === 'text' && processedFileData.data.length > TOKEN_LIMIT_THRESHOLD) {
              const thinkingMessage: ChatMessage = { id: Date.now() + 0.1, sender: 'ai', text: 'Processing large document for context...' };
              setMessages(prev => [...prev, thinkingMessage]);
              try {
                  const compressionPrompt = `You are a helpful summarization assistant. A user has uploaded a large document to provide context for their question. Your task is to read the document and create a concise summary of the key information relevant to the user's question. User's question: "${currentInput}"\n\n--- DOCUMENT CONTENT ---\n${processedFileData.data}`;
                  const compressionResponse = await ai.models.generateContent({ model: 'gemini-2.5-flash', contents: compressionPrompt });
                  processedFileData = { ...processedFileData, data: compressionResponse.text };
              } finally {
                  setMessages(prev => prev.filter(m => m.id !== thinkingMessage.id));
              }
          }
          
          const parts: Part[] = [];
          let fullPromptText = currentInput;

          if (processedFileData) {
            if (processedFileData.type === 'text') {
                fullPromptText += `\n\nHere is the content of an uploaded document for context:\n---DOCUMENT CONTENT---\n${processedFileData.data}`;
            } else if (processedFileData.type === 'image' && processedFileData.mimeType) {
                parts.push({ inlineData: { mimeType: processedFileData.mimeType, data: processedFileData.data } });
            }
          }
          parts.unshift({ text: fullPromptText });

          const modelConfig: { systemInstruction?: string, tools?: any[] } = { systemInstruction };
          if (agent.id === 'advisor') {
            modelConfig.tools = [{ googleSearch: {} }];
          }

          const response = await ai.models.generateContent({
            model: 'gemini-2.5-flash',
            contents: { parts: parts },
            config: modelConfig,
          });
          
          const sources: GroundingChunk[] = response.candidates?.[0]?.groundingMetadata?.groundingChunks ?? [];
          
          const aiResponse: ChatMessage = {
            id: Date.now() + 1,
            sender: 'ai',
            text: response.text,
            ...(shouldShowSources && { sources }),
          };
          setMessages(prev => [...prev, aiResponse]);
          
          if (lastInputWasVoice && agent.id === 'advisor') {
            toggleTTS(aiResponse.id, aiResponse.text);
            setLastInputWasVoice(false);
          }

        } catch (error) {
          console.error("Error during message handling:", error);
          const errorMessage = error instanceof Error ? error.message : 'Sorry, I encountered an error. The request could not be processed. Please try again.';
          const errorResponse: ChatMessage = { id: Date.now() + 1, sender: 'ai', text: errorMessage };
          setMessages(prev => [...prev, errorResponse]);
        } finally {
          setIsLoading(false);
        }
    };

  return (
    <div className="flex flex-col h-full bg-[#112240] rounded-xl border border-gray-700/50 shadow-2xl">
      {agent.id === 'advisor' && (
        <div className="flex-shrink-0 p-4 border-b border-gray-700/50">
            <label htmlFor="jurisdiction-input" className="block text-sm font-semibold text-gray-400 mb-1">Active Jurisdiction</label>
            <input
                id="jurisdiction-input"
                type="text"
                value={advisorJurisdiction}
                onChange={(e) => setAdvisorJurisdiction(e.target.value)}
                placeholder="e.g., Nigeria, California"
                className="w-full bg-gray-800 text-white p-2 rounded-lg focus:ring-2 focus:ring-yellow-400 focus:outline-none border border-gray-700"
            />
        </div>
      )}
      <div className="flex-1 p-6 overflow-y-auto space-y-4">
        {messages.map((msg) => (
          <div key={msg.id} className={`flex items-end gap-3 ${msg.sender === 'user' ? 'justify-end' : ''}`}>
            {msg.sender === 'ai' && (
              <div className="w-8 h-8 rounded-full bg-yellow-400 flex items-center justify-center flex-shrink-0 text-gray-900 font-bold">M</div>
            )}
            <div className={`max-w-xl p-4 rounded-2xl relative group ${msg.sender === 'user' ? 'bg-yellow-400 text-gray-900 rounded-br-none' : 'bg-gray-700 text-white rounded-bl-none'}`}>
              <p className="text-sm whitespace-pre-wrap">{msg.text}</p>
              {msg.sender === 'ai' && agent.id === 'advisor' && (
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
              {msg.sources && msg.sources.length > 0 && (
                <div className="mt-3 border-t border-gray-600 pt-3">
                  <h4 className="text-xs font-bold text-gray-300 mb-2">Sources:</h4>
                  <ul className="space-y-1.5">
                    {msg.sources.map((source, index) => (
                        source.web?.uri && (
                            <li key={index} className="flex items-start">
                                <span className="text-yellow-400 mr-2 mt-0.5">&#8227;</span>
                                <a href={source.web.uri} target="_blank" rel="noopener noreferrer" 
                                   className="text-xs text-blue-400 hover:underline truncate" 
                                   title={source.web.title || source.web.uri}>
                                    {source.web.title || source.web.uri}
                                </a>
                            </li>
                        )
                    ))}
                  </ul>
                </div>
              )}
            </div>
          </div>
        ))}
        {isLoading && ( <div className="flex items-end gap-3"> <div className="w-8 h-8 rounded-full bg-yellow-400 flex items-center justify-center flex-shrink-0 text-gray-900 font-bold">M</div> <div className="max-w-xl p-4 rounded-2xl bg-gray-700 text-white rounded-bl-none"> <div className="flex items-center space-x-2"> <div className="w-2 h-2 bg-yellow-400 rounded-full animate-pulse"></div> <div className="w-2 h-2 bg-yellow-400 rounded-full animate-pulse delay-150"></div> <div className="w-2 h-2 bg-yellow-400 rounded-full animate-pulse delay-300"></div> </div> </div> </div> )}
        <div ref={messagesEndRef} />
      </div>
      
      {uploadedFile && (
          <div className="px-4 pb-2">
              <div className="bg-gray-700 p-2 rounded-lg flex items-center justify-between">
                  <span className="text-sm text-white truncate">Attached: {uploadedFile.name}</span>
                   <button onClick={removeFile} className="text-gray-400 hover:text-white">
                        <XCircleIcon className="w-5 h-5" />
                   </button>
              </div>
          </div>
      )}

      <div className="p-4 border-t border-gray-700/50">
        <form onSubmit={(e) => { setLastInputWasVoice(false); handleSendMessage(e); }} className="relative">
          <textarea
            value={input}
            onChange={(e) => setInput(e.target.value)}
            placeholder={'Ask a question or upload a document...'}
            className="w-full bg-gray-700 text-white p-4 pr-36 rounded-lg focus:ring-2 focus:ring-yellow-400 focus:outline-none resize-none"
            rows={2}
            disabled={isLoading}
          />
          <div className="absolute right-4 top-1/2 -translate-y-1/2 flex items-center space-x-2">
             {agent.id === 'advisor' && (
                <button type="button" onClick={handleListen} className={`p-2 rounded-full text-gray-400 hover:bg-gray-600 hover:text-white transition-colors ${isRecording ? 'bg-red-500 text-white animate-pulse' : ''}`} title={isRecording ? "Stop Listening" : "Ask with Voice"}>
                    {isRecording ? <StopCircleIcon className="w-6 h-6"/> : <MicrophoneIcon className="w-6 h-6"/>}
                </button>
             )}
            <label htmlFor="chat-file-upload" className="p-2 rounded-full text-gray-400 hover:bg-gray-600 hover:text-white transition-colors cursor-pointer" title="Upload Document">
                <DocumentArrowUpIcon className="w-6 h-6"/>
                <input id="chat-file-upload" type="file" className="sr-only" onChange={handleFileChange} accept=".doc,.docx,.txt,.pdf,image/*" />
            </label>
            <button type="submit" disabled={isLoading || (!input.trim() && !uploadedFile)} className="p-2 rounded-full bg-yellow-400 text-gray-900 disabled:bg-gray-600 disabled:cursor-not-allowed hover:bg-yellow-300 transition-colors">
                <PaperAirplaneIcon className="w-6 h-6"/>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};