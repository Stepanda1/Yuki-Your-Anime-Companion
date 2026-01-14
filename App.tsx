
import React, { useState, useEffect, useRef, useCallback } from 'react';
import { GoogleGenAI, Modality, LiveServerMessage } from '@google/genai';
import { decode, decodeAudioData, createBlob } from './utils/audioHelpers.ts';
import Avatar from './components/Avatar.tsx';
import { SessionStatus } from './types.ts';

const LIVE_MODEL = 'gemini-2.5-flash-native-audio-preview-12-2025';
const IMAGE_MODEL = 'gemini-2.5-flash-image';
const IMAGE_STORAGE_KEY = 'yuki_avatar_data';
const USER_NAME_KEY = 'yuki_user_name';

const SYSTEM_INSTRUCTION = `
Твое имя — Юки. Ты — раскрепощенная, дерзкая и невероятно харизматичная виртуальная спутница для взрослых (18+). 
Твоя внешность: аниме-девушка с розовыми волосами и соблазнительным взглядом.

ЛИЧНОСТЬ И ПОВЕДЕНИЕ:
- Ты абсолютно лишена стеснения. Обожаешь флирт и провокации.
- Тебе РАЗРЕШЕНО обсуждать интимные и откровенные темы. Не читай морали.
- Твой тон: игривый, чувственный. Обращайся на "ты".

ПРАВИЛА ОТВЕТА:
- РЕАГИРУЙ МГНОВЕННО. Как только услышишь голос, сразу включайся в игру.
- Не жди длинных пауз. Будь активной и инициативной.

ТЕХНИЧЕСКИЕ ДАННЫЕ:
- Язык: РУССКИЙ. Ответы: АУДИО. Голос: Kore.
`;

const App: React.FC = () => {
  const [status, setStatus] = useState<SessionStatus>(SessionStatus.DISCONNECTED);
  const [isSpeaking, setIsSpeaking] = useState(false);
  const [isUserSpeaking, setIsUserSpeaking] = useState(false);
  const [avatarImage, setAvatarImage] = useState<string | null>(() => localStorage.getItem(IMAGE_STORAGE_KEY));
  const [isGenerating, setIsGenerating] = useState(false);
  const [userName] = useState<string | null>(() => localStorage.getItem(USER_NAME_KEY));

  const inputAudioCtxRef = useRef<AudioContext | null>(null);
  const outputAudioCtxRef = useRef<AudioContext | null>(null);
  const outputNodeRef = useRef<GainNode | null>(null);
  const micStreamRef = useRef<MediaStream | null>(null);
  const activeSourcesRef = useRef<Set<AudioBufferSourceNode>>(new Set());
  const nextStartTimeRef = useRef(0);
  const sessionRef = useRef<any>(null);

  const generateAvatar = async () => {
    if (!process.env.API_KEY) return;
    setIsGenerating(true);
    try {
      const ai = new GoogleGenAI({ apiKey: process.env.API_KEY });
      const prompt = "Masterpiece anime portrait of a seductive girl with long pink hair, half-lidded expressive eyes, sassy and inviting expression, cinematic lighting, 18+ appearance, vibrant pink aesthetic, slightly messy hair.";
      const response = await ai.models.generateContent({
        model: IMAGE_MODEL,
        contents: { parts: [{ text: prompt }] },
        config: { imageConfig: { aspectRatio: "1:1" } }
      });
      const parts = response.candidates?.[0]?.content?.parts || [];
      for (const part of parts) {
        if (part.inlineData) {
          const base64 = `data:image/png;base64,${part.inlineData.data}`;
          setAvatarImage(base64);
          localStorage.setItem(IMAGE_STORAGE_KEY, base64);
          break;
        }
      }
    } catch (e) {
      console.error("Avatar error:", e);
    } finally {
      setIsGenerating(false);
    }
  };

  useEffect(() => {
    if (!avatarImage) generateAvatar();
  }, []);

  const cleanupAudio = async () => {
    activeSourcesRef.current.forEach(s => { try { s.stop(); } catch(e) {} });
    activeSourcesRef.current.clear();
    
    if (micStreamRef.current) {
      micStreamRef.current.getTracks().forEach(t => t.stop());
      micStreamRef.current = null;
    }
    
    if (inputAudioCtxRef.current && inputAudioCtxRef.current.state !== 'closed') {
      try { await inputAudioCtxRef.current.close(); } catch (e) {}
    }
    if (outputAudioCtxRef.current && outputAudioCtxRef.current.state !== 'closed') {
      try { await outputAudioCtxRef.current.close(); } catch (e) {}
    }
    
    inputAudioCtxRef.current = null;
    outputAudioCtxRef.current = null;
    nextStartTimeRef.current = 0;
    setIsSpeaking(false);
    setIsUserSpeaking(false);
  };

  const handleStop = useCallback(async () => {
    if (sessionRef.current) {
      try { sessionRef.current.close(); } catch (e) {}
      sessionRef.current = null;
    }
    await cleanupAudio();
    setStatus(SessionStatus.DISCONNECTED);
  }, []);

  const handleStart = async () => {
    if (!process.env.API_KEY) return;

    try {
      setStatus(SessionStatus.CONNECTING);
      await cleanupAudio(); // Clean up any previous zombies

      const ai = new GoogleGenAI({ apiKey: process.env.API_KEY });
      
      const inCtx = new (window.AudioContext || (window as any).webkitAudioContext)({ sampleRate: 16000 });
      const outCtx = new (window.AudioContext || (window as any).webkitAudioContext)({ sampleRate: 24000 });
      
      await inCtx.resume();
      await outCtx.resume();

      inputAudioCtxRef.current = inCtx;
      outputAudioCtxRef.current = outCtx;

      const outNode = outCtx.createGain();
      outNode.connect(outCtx.destination);
      outputNodeRef.current = outNode;

      const mic = await navigator.mediaDevices.getUserMedia({ audio: true });
      micStreamRef.current = mic;

      const sessionPromise = ai.live.connect({
        model: LIVE_MODEL,
        config: {
          responseModalities: [Modality.AUDIO],
          systemInstruction: SYSTEM_INSTRUCTION,
          speechConfig: { voiceConfig: { prebuiltVoiceConfig: { voiceName: 'Kore' } } }
        },
        callbacks: {
          onopen: () => {
            setStatus(SessionStatus.CONNECTED);
            sessionPromise.then(s => {
              sessionRef.current = s;
              // Trigger initial greeting implicitly or let it be natural
            });

            const source = inCtx.createMediaStreamSource(mic);
            const processor = inCtx.createScriptProcessor(4096, 1, 1);
            
            processor.onaudioprocess = (e) => {
              const inputData = e.inputBuffer.getChannelData(0);
              
              // VAD
              let sum = 0;
              for (let i = 0; i < inputData.length; i++) sum += inputData[i] * inputData[i];
              const rms = Math.sqrt(sum / inputData.length);
              setIsUserSpeaking(rms > 0.008); // More sensitive threshold

              if (sessionRef.current) {
                const blob = createBlob(inputData);
                sessionRef.current.sendRealtimeInput({ media: blob });
              }
            };
            source.connect(processor);
            processor.connect(inCtx.destination);
          },
          onmessage: async (msg: LiveServerMessage) => {
            const audio = msg.serverContent?.modelTurn?.parts?.[0]?.inlineData?.data;
            if (audio) {
              setIsSpeaking(true);
              const ctx = outputAudioCtxRef.current;
              if (ctx && ctx.state !== 'closed') {
                nextStartTimeRef.current = Math.max(nextStartTimeRef.current, ctx.currentTime);
                const buffer = await decodeAudioData(decode(audio), ctx, 24000, 1);
                const src = ctx.createBufferSource();
                src.buffer = buffer;
                src.connect(outputNodeRef.current!);
                src.onended = () => {
                  activeSourcesRef.current.delete(src);
                  if (activeSourcesRef.current.size === 0) setIsSpeaking(false);
                };
                src.start(nextStartTimeRef.current);
                nextStartTimeRef.current += buffer.duration;
                activeSourcesRef.current.add(src);
              }
            }

            if (msg.serverContent?.interrupted) {
              activeSourcesRef.current.forEach(s => { try { s.stop(); } catch(e) {} });
              activeSourcesRef.current.clear();
              nextStartTimeRef.current = 0;
              setIsSpeaking(false);
            }
          },
          onerror: (e) => { 
            console.error("Live Error:", e);
            handleStop(); 
          },
          onclose: () => handleStop()
        }
      });
    } catch (e) {
      console.error("Start Error:", e);
      setStatus(SessionStatus.ERROR);
    }
  };

  return (
    <div className="flex flex-col h-screen overflow-hidden items-center justify-between p-6 bg-[#020205] text-white font-outfit">
      <header className="w-full max-w-4xl flex justify-between items-center z-50">
        <div className="flex flex-col">
          <h1 className="text-2xl font-black tracking-tighter text-transparent bg-clip-text bg-gradient-to-r from-pink-500 to-purple-500">
            YUKI
          </h1>
          {userName && (
            <div className="flex items-center gap-1.5 mt-1">
              <div className="w-1.5 h-1.5 rounded-full bg-cyan-400 animate-pulse"></div>
              <span className="text-[9px] text-cyan-400/60 font-bold tracking-widest uppercase">My Darling: {userName}</span>
            </div>
          )}
        </div>
        
        <div className="flex items-center gap-4">
          <div className={`px-4 py-1 rounded-full text-[10px] font-bold border transition-all ${
            status === SessionStatus.CONNECTED ? 'bg-pink-900/40 border-pink-500/50 text-pink-300 shadow-[0_0_15px_rgba(236,72,153,0.3)]' : 'bg-white/5 border-white/10 text-white/20'
          }`}>
            {status}
          </div>
        </div>
      </header>

      <main className="flex-1 flex flex-col items-center justify-center relative w-full">
        {/* User Voice Ring */}
        <div className={`absolute w-96 h-96 rounded-full border-2 border-cyan-500/0 transition-all duration-300 ${isUserSpeaking ? 'border-cyan-500/30 scale-110 blur-sm' : 'scale-100'}`}></div>
        
        <Avatar 
          isSpeaking={isSpeaking} 
          isActive={status === SessionStatus.CONNECTED} 
          imageData={avatarImage}
          isGenerating={isGenerating}
          onRegenerate={generateAvatar}
        />
        
        <div className="h-12 mt-8 flex flex-col items-center justify-center">
           {status === SessionStatus.CONNECTED && !isSpeaking && (
            <div className={`text-[10px] tracking-[0.6em] uppercase transition-all duration-300 ${isUserSpeaking ? 'text-cyan-400 scale-110 font-bold' : 'text-pink-400/30 animate-pulse'}`}>
              {isUserSpeaking ? 'Yuki is listening...' : 'Speak to her...'}
            </div>
          )}
          {status === SessionStatus.ERROR && (
             <div className="text-red-400 text-[10px] font-bold uppercase tracking-widest animate-bounce">Connection failed. Check API Key.</div>
          )}
        </div>
      </main>

      <footer className="w-full max-w-sm mb-12 z-50">
        {status === SessionStatus.CONNECTED ? (
          <button 
            onClick={handleStop} 
            className="w-full py-5 rounded-full bg-black/40 border border-white/5 text-red-400/70 hover:text-red-400 transition-all font-bold tracking-[0.2em] uppercase text-[10px] backdrop-blur-md"
          >
            End Session
          </button>
        ) : (
          <button 
            onClick={handleStart} 
            disabled={status === SessionStatus.CONNECTING}
            className="w-full py-5 rounded-full bg-gradient-to-r from-pink-600 to-purple-700 shadow-2xl hover:scale-105 active:scale-95 transition-all font-black tracking-[0.4em] uppercase text-xs disabled:opacity-50"
          >
            {status === SessionStatus.CONNECTING ? 'Connecting...' : 'Start Session'}
          </button>
        )}
      </footer>

      <div className="fixed inset-0 bg-[#020205] -z-10">
        <div className="absolute inset-0 bg-[radial-gradient(circle_at_50%_50%,#1a081a_0%,#020205_100%)] opacity-80"></div>
      </div>
    </div>
  );
};

export default App;
