import React, { useEffect, useRef } from 'react';
import type { SVGProps } from 'react';
import { AGENTS } from '../constants';

import { 
  SelectAgentIcon, 
  InstructionsIcon,
  GetResultsIcon,
} from './IconComponents';
import { useScrollFadeIn } from '../hooks/useScrollFadeIn';


interface LandingPageProps {
  onSignInClick: () => void;
  onSignUpClick: () => void;
}

const Header: React.FC<LandingPageProps> = ({ onSignInClick }) => (
    <header className="absolute top-0 left-0 right-0 z-20 py-6 px-4 sm:px-8 md:px-12">
        <div className="container mx-auto flex justify-between items-center">
             <h1 className="text-3xl font-bold text-white tracking-wider">Mavericks<span className="text-yellow-400">AI</span></h1>
             <button onClick={onSignInClick} className="font-semibold text-white bg-white/10 backdrop-blur-sm border border-white/20 px-6 py-2 rounded-lg hover:bg-white/20 transition-colors">
                 Sign In
             </button>
        </div>
    </header>
);

const HeroAnimation: React.FC = () => {
    const canvasRef = useRef<HTMLCanvasElement>(null);

    useEffect(() => {
        const canvas = canvasRef.current;
        if (!canvas) return;
        const ctx = canvas.getContext('2d');
        if (!ctx) return;

        let animationFrameId: number;
        const STAR_COUNT = 1500;
        const SPEED = 0.05;

        let stars: Star[] = [];

        const mouse = {
            x: window.innerWidth / 2,
            y: window.innerHeight / 2,
        };

        const mouseMoveHandler = (event: MouseEvent) => {
            mouse.x = event.clientX;
            mouse.y = event.clientY;
        };
        window.addEventListener('mousemove', mouseMoveHandler);

        class Star {
            x: number;
            y: number;
            z: number;
            px: number; // projected x
            py: number; // projected y
            radius: number;

            constructor() {
                this.reset();
            }

            reset() {
                this.x = (Math.random() - 0.5) * canvas.width;
                this.y = (Math.random() - 0.5) * canvas.height;
                // Initialize z further away to start
                this.z = Math.random() * canvas.width;
            }

            update() {
                this.z -= SPEED;
                if (this.z <= 0) {
                    this.reset();
                }

                // The vanishing point gently follows the mouse for a smooth steering effect
                const centerX = canvas.width / 2 + (mouse.x - canvas.width / 2) * 0.2;
                const centerY = canvas.height / 2 + (mouse.y - canvas.height / 2) * 0.2;
                
                const fov = canvas.width * 0.8;
                
                this.px = (this.x * fov) / this.z + centerX;
                this.py = (this.y * fov) / this.z + centerY;
                this.radius = (1 - this.z / canvas.width) * 2;
            }

            draw() {
                // Only draw if the star is within the canvas bounds
                if (this.px > 0 && this.px < canvas.width && this.py > 0 && this.py < canvas.height) {
                    ctx.beginPath();
                    ctx.arc(this.px, this.py, this.radius, 0, Math.PI * 2);
                    // Stars get brighter as they get closer (z decreases)
                    const brightness = (1 - this.z / canvas.width) * 100;
                    ctx.fillStyle = `hsl(200, 100%, ${brightness}%)`; // Brilliant blue-white
                    ctx.fill();
                }
            }
        }
        
        // --- Poetic Text Animation State ---
        const poeticText = '"Look at the stars, Look how they shine for you"';
        let textAnimationState = {
            phase: 'fadingIn' as 'fadingIn' | 'holding' | 'fadingOut' | 'waiting',
            startTime: Date.now(),
            charOpacities: new Array(poeticText.length).fill(0),
        };

        const FADE_IN_DURATION_PER_CHAR = 80;
        const HOLD_DURATION = 5000;
        const FADE_OUT_DURATION = 2000;
        const WAIT_DURATION = 8000;

        const init = () => {
            canvas.width = window.innerWidth;
            canvas.height = window.innerHeight;
            stars = [];
            for (let i = 0; i < STAR_COUNT; i++) {
                stars.push(new Star());
            }
        };

        const animate = () => {
            // Use a low-alpha fill to create motion trails
            ctx.fillStyle = 'rgba(10, 25, 47, 0.4)';
            ctx.fillRect(0, 0, canvas.width, canvas.height);

            stars.forEach(s => {
                s.update();
                s.draw();
            });

            // --- Text Animation Logic ---
            const now = Date.now();
            const elapsed = now - textAnimationState.startTime;

            ctx.font = `italic ${Math.min(22, canvas.width * 0.018)}px Georgia, serif`;
            ctx.textAlign = 'center';
            ctx.textBaseline = 'middle';

            if (textAnimationState.phase === 'fadingIn') {
                let allFadedIn = true;
                for (let i = 0; i < poeticText.length; i++) {
                    const charStartTime = i * FADE_IN_DURATION_PER_CHAR;
                    if (elapsed > charStartTime) {
                        const charElapsed = elapsed - charStartTime;
                        textAnimationState.charOpacities[i] = Math.min(1, charElapsed / 500);
                    }
                    if (textAnimationState.charOpacities[i] < 1) {
                        allFadedIn = false;
                    }
                }
                if (allFadedIn) {
                    textAnimationState.phase = 'holding';
                    textAnimationState.startTime = now;
                }
            } else if (textAnimationState.phase === 'holding') {
                if (elapsed > HOLD_DURATION) {
                    textAnimationState.phase = 'fadingOut';
                    textAnimationState.startTime = now;
                }
            } else if (textAnimationState.phase === 'fadingOut') {
                if (elapsed > FADE_OUT_DURATION) {
                    textAnimationState.phase = 'waiting';
                    textAnimationState.startTime = now;
                }
            } else if (textAnimationState.phase === 'waiting') {
                if (elapsed > WAIT_DURATION) {
                    textAnimationState.phase = 'fadingIn';
                    textAnimationState.startTime = now;
                    textAnimationState.charOpacities.fill(0);
                }
            }
            
            // --- Text Drawing Logic ---
            const totalTextWidth = ctx.measureText(poeticText).width;
            let currentX = (canvas.width - totalTextWidth) / 2;

            for (let i = 0; i < poeticText.length; i++) {
                let opacity = 0;
                if (textAnimationState.phase === 'fadingIn') {
                    opacity = textAnimationState.charOpacities[i];
                } else if (textAnimationState.phase === 'holding') {
                    const baseOpacity = 0.8;
                    const twinkle = Math.sin(now / 300 + i * 0.5) * 0.2;
                    opacity = baseOpacity + twinkle;
                } else if (textAnimationState.phase === 'fadingOut') {
                    const fadeProgress = elapsed / FADE_OUT_DURATION;
                    opacity = 1 - fadeProgress;
                }

                ctx.fillStyle = `rgba(255, 215, 0, ${Math.max(0, opacity)})`;
                const char = poeticText[i];
                const charWidth = ctx.measureText(char).width;
                ctx.fillText(char, currentX + charWidth / 2, canvas.height / 2 - (canvas.height * 0.35));
                currentX += charWidth;
            }

            animationFrameId = requestAnimationFrame(animate);
        };

        init();
        animate();
        const handleResize = () => init();
        window.addEventListener('resize', handleResize);
        
        return () => {
            cancelAnimationFrame(animationFrameId);
            window.removeEventListener('resize', handleResize);
            window.removeEventListener('mousemove', mouseMoveHandler);
        };
    }, []);

    return <canvas ref={canvasRef} className="absolute top-0 left-0 w-full h-full" />;
};


const HeroSection: React.FC<LandingPageProps> = ({ onSignUpClick }) => (
    <section className="relative min-h-screen flex items-center justify-center text-center text-white bg-[#0a192f] overflow-hidden">
        <HeroAnimation />
        <div className="absolute inset-0 bg-gradient-to-b from-transparent via-[#0a192f] to-[#0a192f] z-0"></div>
        <div className="relative z-10 p-4">
            <h2 className="text-5xl md:text-7xl font-bold tracking-tight bg-clip-text text-transparent bg-gradient-to-br from-white to-gray-400 animate-[fade-in-up_1s_ease-out]">
                Elevate Your Legal Practice
            </h2>
            <p className="mt-6 max-w-3xl mx-auto text-lg md:text-xl text-gray-300 animate-[fade-in-up_1s_ease-out_0.2s]">
                Mavericks<span className="text-yellow-400">AI</span> is an integrated suite of specialized AI agents designed to automate every facet of your legal work. Seamlessly transition from drafting intricate court documents and analyzing contracts to managing cases, monitoring regulatory changes, and even crafting your firm's professional social media presence—all from a single, intelligent platform.
            </p>
            <div className="mt-10 flex flex-col sm:flex-row items-center justify-center gap-4 animate-[fade-in-up_1s_ease-out_0.4s]">
                <button 
                    onClick={onSignUpClick} 
                    className="w-full sm:w-auto bg-yellow-400 text-gray-900 font-bold text-lg px-8 py-4 rounded-lg shadow-lg hover:bg-yellow-300 transform hover:scale-105 transition-all duration-300"
                >
                    Get Started for Free
                </button>
            </div>
            <p className="mt-4 text-sm text-gray-500 animate-[fade-in-up_1s_ease-out_0.6s]">3-day unlimited free trial. No credit card required.</p>
        </div>
    </section>
);

const FeaturesSection: React.FC = () => {
    const sectionRef = useScrollFadeIn<HTMLDivElement>();
    return (
        <section ref={sectionRef} className="py-20 md:py-28 bg-[#112240] scroll-fade-in">
            <div className="container mx-auto px-4 text-center">
                 <h2 className="text-4xl md:text-5xl font-bold text-white">Meet Your AI-Powered Legal Team</h2>
                 <p className="mt-4 max-w-2xl mx-auto text-lg text-yellow-400 font-semibold">One platform, a suite of Special Agents, each one an expert in its field, is ready at your command to obliterate your most demanding tasks.</p>
                 <div className="mt-16 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-8">
                    {AGENTS.map((agent) => (
                        <div key={agent.name} className="bg-white/5 backdrop-blur-lg p-8 rounded-xl border border-white/10 text-center transform transition-all duration-300 hover:-translate-y-2 hover:scale-105 hover:shadow-2xl hover:shadow-yellow-400/10">
                            <div className="mx-auto w-16 h-16 mb-6 flex items-center justify-center bg-yellow-400/10 rounded-full border border-yellow-400/20">
                                <agent.icon className="w-8 h-8 text-yellow-400"/>
                            </div>
                            <h3 className="text-2xl font-bold text-white">{agent.name}</h3>
                            <p className="mt-2 text-gray-400 text-sm">{agent.description}</p>
                        </div>
                    ))}
                 </div>
            </div>
        </section>
    );
};

const HowItWorksSection: React.FC = () => {
    const sectionRef = useScrollFadeIn<HTMLDivElement>();
    const steps = [
        { icon: SelectAgentIcon, title: 'Select Your Agent', description: 'Choose the right specialist for your task, from drafting to case management.' },
        { icon: InstructionsIcon, title: 'Provide Instructions', description: 'Upload your documents, templates, or simply type your request.' },
        { icon: GetResultsIcon, title: 'Get Instant Results', description: 'Receive professionally formatted documents and reports in seconds.' },
    ];
    return(
        <section ref={sectionRef} className="py-20 md:py-28 bg-[#0a192f] scroll-fade-in">
            <div className="container mx-auto px-4 text-center">
                <h2 className="text-4xl md:text-5xl font-bold text-white">Get Started in Seconds</h2>
                <p className="mt-4 max-w-2xl mx-auto text-lg text-gray-400">Our intuitive workflow makes powerful AI accessible to everyone.</p>
                <div className="mt-16 grid grid-cols-1 md:grid-cols-3 gap-8 md:gap-12 relative">
                    {/* Dashed line connecting steps on larger screens */}
                    <div className="hidden md:block absolute top-1/2 left-0 w-full h-px -translate-y-12">
                        <svg width="100%" height="2">
                          <line x1="0" y1="1" x2="100%" y2="1" stroke="#374151" strokeWidth="2" strokeDasharray="8 8" />
                        </svg>
                    </div>
                    {steps.map((step, index) => (
                        <div key={step.title} className="relative z-10 flex flex-col items-center">
                            <div className="w-24 h-24 mb-6 flex items-center justify-center bg-[#112240] rounded-full border-2 border-yellow-400 text-yellow-400">
                                <step.icon className="w-12 h-12" />
                            </div>
                            <h3 className="text-2xl font-bold text-white">{step.title}</h3>
                            <p className="mt-2 text-gray-400">{step.description}</p>
                        </div>
                    ))}
                </div>
            </div>
        </section>
    );
};

const TestimonialSection: React.FC = () => {
    const sectionRef = useScrollFadeIn<HTMLDivElement>();
    return (
        <section ref={sectionRef} className="py-20 md:py-28 bg-[#112240] scroll-fade-in">
            <div className="container mx-auto px-4 max-w-4xl text-center">
                <p className="text-2xl md:text-3xl font-medium text-white leading-relaxed">
                    "Mavericks<span className="text-yellow-400">AI</span> has revolutionized our firm's productivity. What used to take hours of manual drafting now takes minutes. It's an indispensable part of our toolkit."
                </p>
                <p className="mt-6 text-xl font-bold text-yellow-400">Sarah Chen</p>
                <p className="text-gray-400">Managing Partner, Innovate Legal LLP</p>
            </div>
        </section>
    );
};

const CTASection: React.FC<{ onSignUpClick: () => void }> = ({ onSignUpClick }) => {
    const sectionRef = useScrollFadeIn<HTMLDivElement>();
    return (
        <section ref={sectionRef} className="py-20 md:py-28 bg-[#0a192f] scroll-fade-in">
             <div className="container mx-auto px-4 text-center">
                <h2 className="text-4xl md:text-5xl font-bold text-white">Ready to Transform Your Practice?</h2>
                <p className="mt-4 max-w-2xl mx-auto text-lg text-gray-400">Join the growing number of legal professionals leveraging AI to achieve unprecedented efficiency and focus on what truly matters.</p>
                <div className="mt-10">
                    <button 
                        onClick={onSignUpClick} 
                        className="bg-yellow-400 text-gray-900 font-bold text-lg px-8 py-4 rounded-lg shadow-lg hover:bg-yellow-300 transform hover:scale-105 transition-all duration-300"
                    >
                        Start Your Free Trial Today
                    </button>
                </div>
             </div>
        </section>
    );
};

const Footer: React.FC = () => (
    <footer className="py-8 bg-[#112240] border-t border-gray-700/50">
        <div className="container mx-auto px-4 text-center text-gray-500 text-sm">
            <p>&copy; {new Date().getFullYear()} Mavericks<span className="text-yellow-400">AI</span>. All Rights Reserved.</p>
            {/* In a real app, these would link to policy pages */}
            <p className="mt-2">
                <a href="#" className="hover:text-yellow-400 transition-colors">Terms of Service</a>
                <span className="mx-2">&bull;</span>
                <a href="#" className="hover:text-yellow-400 transition-colors">Privacy Policy</a>
            </p>
        </div>
    </footer>
);


export const LandingPage: React.FC<LandingPageProps> = ({ onSignInClick, onSignUpClick }) => {
    return (
        <div className="bg-[#0a192f] min-h-screen">
            <Header onSignInClick={onSignInClick} onSignUpClick={onSignUpClick} />
            <main>
                <HeroSection onSignInClick={onSignInClick} onSignUpClick={onSignUpClick} />
                <FeaturesSection />
                <HowItWorksSection />
                <TestimonialSection />
                <CTASection onSignUpClick={onSignUpClick} />
            </main>
            <Footer />
        </div>
    );
};
