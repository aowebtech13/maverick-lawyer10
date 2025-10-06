import React, { useState, useEffect } from 'react';
import type { Agent, SocialPost, SocialPostBrief, SocialPostDraft } from '../types';
// FIX: Add Type for responseSchema and correct package import
import { GoogleGenAI, Type } from "@google/genai";
import { PlusIcon, LinkedInIcon, TwitterIcon, RefreshIcon } from './IconComponents';
import { useLocalStorage } from '../hooks/useLocalStorage';

const ai = new GoogleGenAI({ apiKey: process.env.API_KEY as string });

// --- Toast Component (copied from another component for self-containment) ---
const Toast: React.FC<{ message: string; type: 'success' | 'error'; onDismiss: () => void }> = ({ message, type, onDismiss }) => {
    useEffect(() => {
        const timer = setTimeout(() => {
            onDismiss();
        }, 5000);
        return () => clearTimeout(timer);
    }, [onDismiss]);

    const bgColor = type === 'success' ? 'bg-green-600' : 'bg-red-600';
    const borderColor = type === 'success' ? 'border-green-500' : 'border-red-500';

    return (
        <div className={`fixed bottom-5 right-5 z-50 p-4 rounded-lg text-white shadow-lg border-l-4 ${bgColor} ${borderColor} animate-pulse-once`}>
            {message}
        </div>
    );
};

// --- Helper Components ---
const LoadingView: React.FC<{ message: string }> = ({ message }) => (
    <div className="flex flex-col items-center justify-center h-full text-center p-8 bg-[#112240] rounded-xl border-2 border-dashed border-gray-700/50">
        <svg className="animate-spin h-8 w-8 text-yellow-400 mb-4" xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24">
            <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4"></circle>
            <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z"></path>
        </svg>
        <h3 className="text-xl font-bold text-white">{message}</h3>
        <p className="text-gray-400">The AI is working its magic...</p>
    </div>
);

const ErrorView: React.FC<{ message: string; onRetry: () => void }> = ({ message, onRetry }) => (
    <div className="flex flex-col items-center justify-center h-full text-center p-8 bg-red-900/20 rounded-xl border-2 border-dashed border-red-500/50">
         <h3 className="text-xl font-bold text-red-300">An Error Occurred</h3>
        <p className="text-red-400/80 mt-2 mb-6">{message}</p>
        <button onClick={onRetry} className="bg-yellow-400 text-gray-900 font-bold py-2 px-6 rounded-lg hover:bg-yellow-300 transition-colors">
            Try Again
        </button>
    </div>
);


// --- Workflow Stage Components ---

const ContentBriefForm: React.FC<{
    onSubmit: (brief: SocialPostBrief) => void;
    onCancel: () => void;
    isLoading: boolean;
}> = ({ onSubmit, onCancel, isLoading }) => {
    const [brief, setBrief] = useState<SocialPostBrief>({
        topic: '',
        jurisdiction: 'Nigeria',
        contentType: 'Legal Explainer',
        tone: 'Professional',
        context: '',
        postLength: 'Medium',
    });

    const handleSubmit = (e: React.FormEvent) => {
        e.preventDefault();
        onSubmit(brief);
    };

    return (
        <div className="p-6 bg-[#112240] rounded-xl border border-gray-700/50 shadow-2xl animate-fade-in">
            <h3 className="text-xl font-bold text-white mb-4">Step 1: Create a Content Brief</h3>
            <form onSubmit={handleSubmit} className="space-y-4">
                <div>
                    <label htmlFor="topic" className="block text-sm font-semibold text-gray-300 mb-1">Topic</label>
                    <input type="text" id="topic" value={brief.topic} onChange={e => setBrief(b => ({...b, topic: e.target.value}))} required
                        className="w-full bg-gray-800 text-white p-2 rounded-md focus:ring-2 focus:ring-yellow-400 outline-none border border-gray-600"/>
                </div>
                 <div>
                    <label className="block text-sm font-semibold text-gray-300 mb-2">Post Length</label>
                    <div className="flex rounded-md bg-gray-800 border border-gray-600 p-1">
                        {(['Short', 'Medium', 'Lengthy'] as const).map((length) => (
                            <button
                                type="button"
                                key={length}
                                onClick={() => setBrief(b => ({ ...b, postLength: length }))}
                                className={`w-full py-1.5 text-sm font-semibold rounded transition-colors ${
                                    brief.postLength === length
                                        ? 'bg-yellow-400 text-gray-900 shadow-sm'
                                        : 'text-gray-300 hover:bg-gray-700'
                                }`}
                            >
                                {length}{length === 'Lengthy' && ' (Article)'}
                            </button>
                        ))}
                    </div>
                </div>
                <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                    <div>
                        <label htmlFor="jurisdiction" className="block text-sm font-semibold text-gray-300 mb-1">Jurisdiction</label>
                        <input type="text" id="jurisdiction" value={brief.jurisdiction} onChange={e => setBrief(b => ({...b, jurisdiction: e.target.value}))} required
                        className="w-full bg-gray-800 text-white p-2 rounded-md focus:ring-2 focus:ring-yellow-400 outline-none border border-gray-600"/>
                    </div>
                    <div>
                        <label htmlFor="content-type" className="block text-sm font-semibold text-gray-300 mb-1">Content Type</label>
                        <select id="content-type" value={brief.contentType} onChange={e => setBrief(b => ({...b, contentType: e.target.value}))}
                            className="w-full bg-gray-800 text-white p-2 rounded-md focus:ring-2 focus:ring-yellow-400 outline-none border border-gray-600">
                            <option>Legal Explainer</option><option>News Update</option><option>Case Study</option><option>Opinion Piece</option>
                        </select>
                    </div>
                     <div>
                        <label htmlFor="tone" className="block text-sm font-semibold text-gray-300 mb-1">Tone of Voice</label>
                        <select id="tone" value={brief.tone} onChange={e => setBrief(b => ({...b, tone: e.target.value}))}
                            className="w-full bg-gray-800 text-white p-2 rounded-md focus:ring-2 focus:ring-yellow-400 outline-none border border-gray-600">
                            <option>Professional</option><option>Authoritative</option><option>Approachable</option><option>Formal</option>
                        </select>
                    </div>
                </div>
                <div>
                    <label htmlFor="context" className="block text-sm font-semibold text-gray-300 mb-1">Optional Context</label>
                    <textarea id="context" value={brief.context} onChange={e => setBrief(b => ({...b, context: e.target.value}))} rows={4}
                        className="w-full bg-gray-800 text-white p-2 rounded-md focus:ring-2 focus:ring-yellow-400 outline-none border border-gray-600"
                        placeholder="Paste an article link, notes, or specific points to include..."/>
                </div>
                <div className="flex justify-end space-x-3 pt-2">
                    <button type="button" onClick={onCancel} className="bg-gray-600 text-white font-bold py-2 px-4 rounded-lg hover:bg-gray-500">Cancel</button>
                    <button type="submit" disabled={isLoading} className="bg-yellow-400 text-gray-900 font-bold py-2 px-4 rounded-lg hover:bg-yellow-300 disabled:bg-gray-500">
                        {isLoading ? 'Generating...' : 'Generate Drafts'}
                    </button>
                </div>
            </form>
        </div>
    );
};


const DraftReview: React.FC<{
    post: SocialPost;
    onSelect: (index: number) => void;
    onRedraft: () => void;
}> = ({ post, onSelect, onRedraft }) => (
    <div className="animate-fade-in">
        <div className="p-6 bg-[#112240] rounded-xl border border-gray-700/50 shadow-2xl mb-6">
            <div className="flex justify-between items-center">
                <div>
                    <h3 className="text-xl font-bold text-white">Step 2: Review & Select a Draft</h3>
                    <p className="text-gray-400 text-sm mt-1">Choose one to refine, or redraft if you're not satisfied.</p>
                </div>
                <button onClick={onRedraft} className="flex items-center space-x-2 bg-gray-600 text-white font-semibold py-2 px-4 rounded-lg hover:bg-gray-500 transition-colors">
                    <RefreshIcon className="w-5 h-5" />
                    <span>Redraft All</span>
                </button>
            </div>
        </div>
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
            {post.drafts.map((draft, index) => (
                <div key={index} className="bg-gray-800/60 p-4 rounded-lg border border-gray-700/50 flex flex-col">
                    <div className="flex-grow max-h-80 overflow-y-auto pr-2">
                        <pre className="text-sm text-gray-300 whitespace-pre-wrap font-sans">{draft.text}</pre>
                        <p className="text-sm text-blue-400 mt-4">{draft.hashtags}</p>
                    </div>
                    <button onClick={() => onSelect(index)} className="w-full mt-4 bg-yellow-400 text-gray-900 font-bold py-2 px-4 rounded-lg hover:bg-yellow-300">
                        Select & Refine
                    </button>
                </div>
            ))}
        </div>
    </div>
);

const FinalPost: React.FC<{
    post: SocialPost;
    onTextChange: (text: string) => void;
    onGenerateImage: () => void;
    onSave: () => void;
    onDelete: () => void;
    onShare: (platform: 'linkedin' | 'twitter') => void;
}> = ({ post, onTextChange, onGenerateImage, onSave, onDelete, onShare }) => {
    const isImageLoading = post.status === 'generating_image_prompt' || post.status === 'generating_image';
    return (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-8 animate-fade-in">
            {/* Left Column: Text & Actions */}
            <div className="p-6 bg-[#112240] rounded-xl border border-gray-700/50 shadow-2xl flex flex-col">
                <h3 className="text-xl font-bold text-white mb-2">Step 3: Finalize Your Post</h3>
                <p className="text-gray-400 text-sm mb-4">Edit the text and generate a supporting image.</p>
                <textarea
                    value={post.finalText ?? ''}
                    onChange={e => onTextChange(e.target.value)}
                    className="w-full flex-grow bg-gray-800 text-white p-3 rounded-md focus:ring-2 focus:ring-yellow-400 outline-none border border-gray-600 resize-none"
                />
                 <div className="mt-4 border-t border-gray-700/50 pt-4 flex flex-col space-y-4">
                    <div className="flex space-x-3">
                        <button onClick={onDelete} className="bg-red-600 text-white font-bold py-2 px-4 rounded-lg hover:bg-red-500">Discard</button>
                        <button onClick={onSave} className="bg-green-600 text-white font-bold py-2 px-4 rounded-lg hover:bg-green-500 flex-grow">Save Post</button>
                    </div>
                    <div className="flex items-center space-x-3">
                        <p className="text-sm font-semibold text-gray-300">Share to:</p>
                        <button onClick={() => onShare('linkedin')} className="flex items-center space-x-2 bg-[#0077b5] text-white font-semibold py-2 px-4 rounded-lg hover:bg-[#005e8e] transition-colors">
                            <LinkedInIcon className="w-5 h-5"/>
                            <span>LinkedIn</span>
                        </button>
                        <button onClick={() => onShare('twitter')} className="flex items-center space-x-2 bg-[#1DA1F2] text-white font-semibold py-2 px-4 rounded-lg hover:bg-[#0c85d0] transition-colors">
                            <TwitterIcon className="w-5 h-5"/>
                            <span>Twitter/X</span>
                        </button>
                    </div>
                 </div>
            </div>
            
            {/* Right Column: Image Generation */}
            <div className="p-6 bg-gray-800/60 rounded-xl border border-gray-700/50 shadow-2xl flex flex-col items-center justify-center space-y-4">
                 {isImageLoading && <LoadingView message={post.status === 'generating_image_prompt' ? 'Generating image concept...' : 'Generating your image...'} />}
                 
                 {!isImageLoading && post.imageUrl && (
                    <div className="w-full">
                        <img src={post.imageUrl} alt="Generated post" className="w-full h-auto object-contain rounded-lg max-h-96" />
                        <p className="text-xs text-gray-500 mt-2 italic text-center">Image Prompt: {post.imagePrompt}</p>
                    </div>
                 )}

                 {!isImageLoading && !post.imageUrl && (
                    <div className="text-center">
                        <p className="text-gray-400">No image generated yet.</p>
                        <p className="text-xs text-gray-500">Generate an image to go with your post.</p>
                    </div>
                 )}

                 <button onClick={onGenerateImage} disabled={isImageLoading} className="w-full bg-blue-600 text-white font-bold py-3 px-4 rounded-lg hover:bg-blue-500 disabled:bg-gray-600">
                    {isImageLoading ? 'Generating...' : post.imageUrl ? 'Regenerate Image' : 'Generate Image'}
                </button>
            </div>
        </div>
    );
};

interface SocialMediaManagerProps {
    agent: Agent;
    onAction: () => void;
    currentUser: string;
}

export const SocialMediaManager: React.FC<SocialMediaManagerProps> = ({ agent, onAction, currentUser }) => {
    const [posts, setPosts] = useLocalStorage<SocialPost[]>(currentUser, 'social-media-posts', []);
    const [activePostId, setActivePostId] = useState<string | null>(null);
    const [toast, setToast] = useState<{message: string, type: 'success' | 'error'} | null>(null);

    const activePost = posts.find(p => p.id === activePostId);

    const updatePost = (id: string, updates: Partial<SocialPost>) => {
        setPosts(currentPosts => currentPosts.map(p => p.id === id ? { ...p, ...updates } : p));
    };

    const handleCreateNewPost = () => {
        const newPost: SocialPost = {
            id: new Date().toISOString(),
            status: 'brief',
            brief: { topic: '', jurisdiction: '', contentType: '', tone: '', context: '', postLength: 'Medium' },
            drafts: [],
            selectedDraftIndex: null,
            finalText: null,
            imagePrompt: null,
            imageUrl: null,
            sources: [],
            createdAt: new Date().toLocaleString()
        };
        setPosts(prev => [newPost, ...prev]);
        setActivePostId(newPost.id);
    };

    const handleGenerateDrafts = async (brief: SocialPostBrief) => {
        if (!activePostId) return;
        onAction();
        updatePost(activePostId, { status: 'drafting', brief });

        try {
            const prompt = `You are a professional social media manager for a law firm, creating a LinkedIn post. The post MUST be jurisdiction-specific.

**Brief:**
- **Topic:** ${brief.topic}
- **Jurisdiction:** ${brief.jurisdiction}
- **Content Type:** ${brief.contentType}
- **Tone:** ${brief.tone}
- **Length:** ${brief.postLength}
- **Context:** ${brief.context || 'None provided.'}

**Instructions:**
Generate three distinct drafts for a LinkedIn post based on the brief. For each draft, provide the main post text and a string of relevant hashtags. Your output MUST be a single, valid JSON object with a single key "drafts", which is an array of three objects. Each object must have two keys: "text" and "hashtags". Do not include any text outside the JSON object.`;
            
            const draftsSchema = {
                type: Type.OBJECT,
                properties: {
                    drafts: {
                        type: Type.ARRAY,
                        description: "An array of exactly three social media post drafts.",
                        items: {
                            type: Type.OBJECT,
                            properties: {
                                text: { 
                                    type: Type.STRING,
                                    description: "The main body content of the social media post."
                                },
                                hashtags: { 
                                    type: Type.STRING,
                                    description: "A space-separated string of relevant hashtags, starting with '#'."
                                }
                            },
                            required: ['text', 'hashtags']
                        }
                    }
                },
                required: ['drafts']
            };

            const response = await ai.models.generateContent({
                model: 'gemini-2.5-flash',
                contents: prompt,
                config: {
                    responseMimeType: "application/json",
                    responseSchema: draftsSchema,
                }
            });
            const result = JSON.parse(response.text);
            // Sources are only available with googleSearch, which is not used in this call to ensure JSON output.
            const sources = []; 
            updatePost(activePostId, { status: 'review', drafts: result.drafts, sources });

        } catch (error) {
            console.error(error);
            const message = error instanceof Error ? error.message : "Unknown error";
            updatePost(activePostId, { status: 'failed', error: `Failed to generate drafts: ${message}` });
        }
    };

    const handleSelectDraft = (index: number) => {
        if (!activePost) return;
        const selectedDraft = activePost.drafts[index];
        const finalText = `${selectedDraft.text}\n\n${selectedDraft.hashtags}`;
        updatePost(activePost.id, { status: 'completed', selectedDraftIndex: index, finalText });
    };

    const handleUpdateFinalText = (text: string) => {
        if (!activePostId) return;
        updatePost(activePostId, { finalText: text });
    };

    const handleGenerateImage = async () => {
        if (!activePost) return;
        onAction();
        updatePost(activePost.id, { status: 'generating_image_prompt' });

        try {
            // Step 1: Generate a detailed image prompt
            const promptGenPrompt = `Based on the following social media post, create a concise, visually descriptive prompt for an AI image generator. The prompt should capture the core theme of the post in a professional, abstract, or conceptual style suitable for a legal audience on LinkedIn. Do not include text in the image.

Post Text:
"${activePost.finalText}"

Image Prompt:`;
            const promptResponse = await ai.models.generateContent({
                model: 'gemini-2.5-flash',
                contents: promptGenPrompt,
            });
            const imagePrompt = promptResponse.text;
            updatePost(activePost.id, { status: 'generating_image', imagePrompt });

            // Step 2: Generate the image
            const imageResponse = await ai.models.generateImages({
                model: 'imagen-4.0-generate-001',
                prompt: imagePrompt,
                config: {
                    numberOfImages: 1,
                    aspectRatio: '1:1', // LinkedIn prefers square images
                },
            });

            const base64ImageBytes = imageResponse.generatedImages[0].image.imageBytes;
            const imageUrl = `data:image/png;base64,${base64ImageBytes}`;
            updatePost(activePost.id, { status: 'completed', imageUrl });

        } catch (error) {
             console.error(error);
             const message = error instanceof Error ? error.message : "Unknown error";
             updatePost(activePost.id, { status: 'completed', error: `Image generation failed: ${message}` });
             setToast({ message: "Image generation failed. Please try again.", type: 'error' });
        }
    };
    
    const handleSavePost = () => {
        setActivePostId(null);
        setToast({ message: "Post saved successfully!", type: 'success' });
    };
    
    const handleDeletePost = (id: string) => {
        if (window.confirm("Are you sure you want to delete this post?")) {
            setPosts(current => current.filter(p => p.id !== id));
            if (activePostId === id) {
                setActivePostId(null);
            }
        }
    };

    const handleShare = (platform: 'linkedin' | 'twitter') => {
        if (!activePost || !activePost.finalText) return;
        const text = encodeURIComponent(activePost.finalText);
        let url = '';
        if (platform === 'linkedin') {
            url = `https://www.linkedin.com/sharing/share-offsite/?url=${encodeURIComponent(window.location.href)}&summary=${text}`;
        } else { // twitter
            url = `https://twitter.com/intent/tweet?text=${text}`;
        }
        window.open(url, '_blank');
    };
    
    const renderActivePostView = () => {
        if (!activePost) return null;

        switch (activePost.status) {
            case 'brief':
                return <ContentBriefForm
                    onSubmit={handleGenerateDrafts}
                    onCancel={() => setActivePostId(null)}
                    isLoading={false}
                />;
            case 'drafting':
                return <LoadingView message="Generating brilliant drafts for you..." />;
            case 'review':
                return <DraftReview
                    post={activePost}
                    onSelect={handleSelectDraft}
                    onRedraft={() => handleGenerateDrafts(activePost.brief)}
                />;
            case 'generating_image_prompt':
            case 'generating_image':
            case 'completed':
                 return <FinalPost
                    post={activePost}
                    onTextChange={handleUpdateFinalText}
                    onGenerateImage={handleGenerateImage}
                    onSave={handleSavePost}
                    onDelete={() => handleDeletePost(activePost.id)}
                    onShare={handleShare}
                />;
            case 'failed':
                 return <ErrorView message={activePost.error || 'An unknown error occurred.'} onRetry={() => updatePost(activePost.id, { status: 'brief', error: undefined })} />;

            default: return null;
        }
    };

    const renderPostHistory = () => (
        <div className="p-6 bg-[#112240] rounded-xl border border-gray-700/50 shadow-2xl animate-fade-in">
            <div className="flex justify-between items-center mb-4">
                <h3 className="text-xl font-bold text-white">Post History</h3>
                <button onClick={handleCreateNewPost} className="flex items-center space-x-2 bg-yellow-400 text-gray-900 font-semibold py-2 px-3 rounded-lg hover:bg-yellow-300 text-sm">
                    <PlusIcon className="w-5 h-5"/>
                    <span>New Post</span>
                </button>
            </div>
            <div className="space-y-2 max-h-96 overflow-y-auto pr-2">
                {posts.length > 0 ? posts.map(p => (
                    <div key={p.id} className="bg-gray-800/60 p-3 rounded-md flex items-center justify-between">
                        <div>
                            <p className="text-sm font-semibold text-white">{p.brief.topic || 'New Post Brief'}</p>
                            <p className="text-xs text-gray-400">Created: {p.createdAt} - Status: <span className="font-medium capitalize">{p.status}</span></p>
                        </div>
                        <div className="space-x-2">
                            <button onClick={() => setActivePostId(p.id)} className="text-xs bg-blue-600 text-white font-bold py-1 px-3 rounded hover:bg-blue-500">
                                {p.status === 'brief' ? 'Continue' : 'View'}
                            </button>
                            <button onClick={() => handleDeletePost(p.id)} className="text-xs bg-red-600 text-white font-bold py-1 px-3 rounded hover:bg-red-500">
                                Delete
                            </button>
                        </div>
                    </div>
                )) : (
                    <p className="text-center text-gray-500 py-8">No posts yet. Click "New Post" to start.</p>
                )}
            </div>
        </div>
    );


    return (
        <>
            {toast && <Toast message={toast.message} type={toast.type} onDismiss={() => setToast(null)} />}
            {activePost ? renderActivePostView() : renderPostHistory()}
        </>
    );
};