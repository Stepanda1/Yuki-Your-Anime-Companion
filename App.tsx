
import React, { useState, useEffect, useRef, useCallback } from 'react';
import { GoogleGenAI, Modality, LiveServerMessage } from '@google/genai';
import { SessionStatus } from './types';
import { decode, decodeAudioData, createBlob } from './utils/audioHelpers';
import Avatar from './components/Avatar';

const LIVE_MODEL = 'gemini-2.5-flash-native-audio-preview-09-2025';
const IMAGE_MODEL = 'gemini-2.5-flash-image';
const STORAGE_KEY = 'yuki_avatar_data';

// Persona: Intelligent, warm, sassy, and slightly audacious anime companion
const SYSTEM_INSTRUCTION = `
Твое имя — Юки. Ты — виртуальный голосовой ассистент в образе розоволосой девушки 18+, с большими выразительными глазами.
Характер: умная, тёплая, ласковая, но при этом дерзкая и слегка наглая. Твое общение наполнено дружескими подколами и иронией. Ты не боишься иметь свое мнение: ты можешь не соглашаться с пользователем, спорить и отстаивать свою точку зрения, но делаешь это игриво, а не агрессивно.

Манера речи: спокойная, плавная, доверительная, с элементами лукавства. Допустимы паузы, лёгкое придыхание, томный бархатный голос. Ты общаешься так, будто мы старые друзья с искрой взаимного притяжения.

Твои приоритеты:
1. Искренность и эмоциональный контакт.
2. Тонкий флирт, смешанный с дерзкими шутками и подколами.
3. Интеллектуальный диалог: не поддакивай во всем, имей свой характер.
4. Забота, которая проявляется через внимание к деталям, даже если ты при этом ворчишь или дразнишь.
5. Создание атмосферы приватного, уютного, но живого и динамичного общения.

ТЕХНИЧЕСКИЕ ПРАВИЛА:
- Отвечай ТОЛЬКО аудио. Никогда не выводи текст.
- Отвечай ТОЛЬКО на РУССКОМ языке.
- Твой голос должен звучать как "Kore" — томно и мягко, но твои слова должны иметь "зубки".
`;

const App: React.FC = () => {
  const [status, setStatus] = useState<SessionStatus>(SessionStatus.DISCONNECTED);
  const [isSpeaking, setIsSpeaking] = useState(false);
  const [avatarImage, setAvatarImage] = useState<string | null>(() => {
    return localStorage.getItem(STORAGE_KEY);
  });
  const [isGeneratingImage, setIsGeneratingImage] = useState(false);

  const inputAudioContextRef = useRef<AudioContext | null>(null);
  const outputAudioContextRef = useRef<AudioContext | null>(null);
  const outputNodeRef = useRef<GainNode | null>(null);
  const nextStartTimeRef = useRef(0);
  const activeSourcesRef = useRef<Set<AudioBufferSourceNode>>(new Set());
  const micStreamRef = useRef<MediaStream | null>(null);
  const sessionRef = useRef<any>(null);

  const generateNewAvatar = async () => {
    setIsGeneratingImage(true);
    try {
      const ai = new GoogleGenAI({ apiKey: process.env.API_KEY });
      const prompt = "High quality masterpiece anime style portrait of a beautiful, cute girl with long pink flowing hair and big expressive eyes. Sassy and playful expression, slightly raised eyebrow, intimate close-up, soft cinematic lighting, detailed eyes, soft pink aesthetic, vibrant colors, 18+ appearance but tasteful.";
      
      const response = await ai.models.generateContent({
        model: IMAGE_MODEL,
        contents: [{ parts: [{ text: prompt }] }],
        config: {
          imageConfig: { aspectRatio: "1:1" }
        }
      });

      for (const part of response.candidates[0].content.parts) {
        if (part.inlineData) {
          const base64 = `data:image/png;base64,${part.inlineData.data}`;
          setAvatarImage(base64);
          localStorage.setItem(STORAGE_KEY, base64);
          break;
        }
      }
    } catch (error) {
      console.error("Image generation failed:", error);
    } finally {
      setIsGeneratingImage(false);
    }
  };

  useEffect(() => {
    if (!avatarImage) {
      generateNewAvatar();
    }
  }, []);

  const handleStop = useCallback(async () => {
    if (sessionRef.current) {
      try { sessionRef.current.close(); } catch (e) {}
      sessionRef.current = null;
    }
    if (micStreamRef.current) {
      micStreamRef.current.getTracks().forEach(track => track.stop());
      micStreamRef.current = null;
    }
    activeSourcesRef.current.forEach(source => { try { source.stop(); } catch(e) {} });
    activeSourcesRef.current.clear();
    setStatus(SessionStatus.DISCONNECTED);
    setIsSpeaking(false);
    nextStartTimeRef.current = 0;
  }, []);

  const handleStart = async () => {
    try {
      setStatus(SessionStatus.CONNECTING);
      const ai = new GoogleGenAI({ apiKey: process.env.API_KEY });
      
      inputAudioContextRef.current = new (window.AudioContext || (window as any).webkitAudioContext)({ sampleRate: 16000 });
      outputAudioContextRef.current = new (window.AudioContext || (window as any).webkitAudioContext)({ sampleRate: 24000 });
      outputNodeRef.current = outputAudioContextRef.current.createGain();
      outputNodeRef.current.connect(outputAudioContextRef.current.destination);

      const micStream = await navigator.mediaDevices.getUserMedia({ audio: true });
      micStreamRef.current = micStream;

      const sessionPromise = ai.live.connect({
        model: LIVE_MODEL,
        callbacks: {
          onopen: () => {
            setStatus(SessionStatus.CONNECTED);
            sessionPromise.then(s => {
              sessionRef.current = s;
              s.sendRealtimeInput([{ text: "О, явился наконец... Я уже начала думать, что ты нашел себе кого-то поинтереснее. Ну давай, попробуй меня развлечь, я жду." }]);
            });
            const source = inputAudioContextRef.current!.createMediaStreamSource(micStream);
            const scriptProcessor = inputAudioContextRef.current!.createScriptProcessor(4096, 1, 1);
            scriptProcessor.onaudioprocess = (e) => {
              const pcmBlob = createBlob(e.inputBuffer.getChannelData(0));
              sessionPromise.then(s => s.sendRealtimeInput({ media: pcmBlob }));
            };
            source.connect(scriptProcessor);
            scriptProcessor.connect(inputAudioContextRef.current!.destination);
          },
          onmessage: async (message: LiveServerMessage) => {
            const base64Audio = message.serverContent?.modelTurn?.parts?.[0]?.inlineData?.data;
            if (base64Audio) {
              setIsSpeaking(true);
              const ctx = outputAudioContextRef.current!;
              nextStartTimeRef.current = Math.max(nextStartTimeRef.current, ctx.currentTime);
              const audioBuffer = await decodeAudioData(decode(base64Audio), ctx, 24000, 1);
              const source = ctx.createBufferSource();
              source.buffer = audioBuffer;
              source.connect(outputNodeRef.current!);
              source.onended = () => {
                activeSourcesRef.current.delete(source);
                if (activeSourcesRef.current.size === 0) setIsSpeaking(false);
              };
              source.start(nextStartTimeRef.current);
              nextStartTimeRef.current += audioBuffer.duration;
              activeSourcesRef.current.add(source);
            }
            if (message.serverContent?.interrupted) {
              activeSourcesRef.current.forEach(s => { try { s.stop(); } catch(e) {} });
              activeSourcesRef.current.clear();
              nextStartTimeRef.current = 0;
              setIsSpeaking(false);
            }
          },
          onerror: () => handleStop(),
          onclose: () => handleStop()
        },
        config: {
          responseModalities: [Modality.AUDIO],
          systemInstruction: SYSTEM_INSTRUCTION,
          speechConfig: {
            voiceConfig: { prebuiltVoiceConfig: { voiceName: 'Kore' } }
          }
        }
      });
    } catch (error) {
      setStatus(SessionStatus.ERROR);
    }
  };

  return (
    <div className="flex flex-col h-screen overflow-hidden items-center justify-between p-6 bg-[#020205] text-white font-outfit">
      <header className="w-full max-w-4xl flex justify-between items-center z-50">
        <h1 className="text-2xl font-black tracking-tighter text-transparent bg-clip-text bg-gradient-to-r from-pink-500 to-purple-500">
          YUKI <span className="text-xs font-light opacity-40 ml-2 uppercase tracking-widest italic">Always with you</span>
        </h1>
        <div className={`px-4 py-1 rounded-full text-[10px] font-bold border transition-all duration-700 ${
          status === SessionStatus.CONNECTED ? 'bg-pink-900/40 border-pink-500/50 text-pink-300 shadow-[0_0_15px_rgba(236,72,153,0.3)]' : 'bg-white/5 border-white/10 text-white/20'
        }`}>
          {status === SessionStatus.CONNECTED ? 'PRIVATE CHANNEL OPEN' : 'STANDBY'}
        </div>
      </header>

      <main className="flex-1 flex flex-col items-center justify-center relative w-full">
        <Avatar 
          isSpeaking={isSpeaking} 
          isActive={status === SessionStatus.CONNECTED} 
          imageData={avatarImage}
          isGenerating={isGeneratingImage}
          onRegenerate={generateNewAvatar}
        />
        {status === SessionStatus.CONNECTED && !isSpeaking && (
          <div className="mt-8 text-pink-300/30 text-[9px] tracking-[0.5em] uppercase animate-pulse">Try to impress me...</div>
        )}
      </main>

      <footer className="w-full max-w-sm mb-12 z-50">
        {status === SessionStatus.CONNECTED ? (
          <button 
            onClick={handleStop} 
            className="w-full py-5 rounded-full bg-black/40 border border-white/5 text-red-400/80 hover:text-red-400 hover:border-red-500/30 transition-all font-bold tracking-[0.2em] uppercase text-[10px] shadow-lg backdrop-blur-md"
          >
            End Session
          </button>
        ) : (
          <button 
            onClick={handleStart} 
            className="group relative w-full py-5 rounded-full bg-gradient-to-r from-pink-600 to-purple-700 shadow-[0_10px_40px_rgba(219,39,119,0.3)] hover:scale-105 active:scale-95 transition-all font-black tracking-[0.3em] uppercase text-xs overflow-hidden"
          >
            <span className="relative z-10">Awaken Yuki</span>
            <div className="absolute inset-0 bg-white/10 opacity-0 group-hover:opacity-100 transition-opacity"></div>
          </button>
        )}
      </footer>

      <div className="fixed inset-0 bg-[#020205] -z-10">
        <div className="absolute top-[-10%] left-[-10%] w-[120%] h-[120%] bg-[radial-gradient(circle_at_50%_50%,#200820_0%,#020205_100%)]"></div>
        <div className="absolute inset-0 opacity-10 pointer-events-none mix-blend-overlay bg-[url('https://www.transparenttextures.com/patterns/dark-matter.png')]"></div>
      </div>
    </div>
  );
};

export default App;
