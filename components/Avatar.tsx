
import React, { useMemo } from 'react';

interface AvatarProps {
  isSpeaking: boolean;
  isActive: boolean;
  imageData: string | null;
  onRegenerate: () => void;
  isGenerating: boolean;
}

const Avatar: React.FC<AvatarProps> = ({ isSpeaking, isActive, imageData, onRegenerate, isGenerating }) => {
  const particles = useMemo(() => {
    return Array.from({ length: 20 }).map((_, i) => ({
      id: i,
      delay: Math.random() * 5,
      duration: 2 + Math.random() * 2,
      angle: Math.random() * 360,
      distance: 140 + Math.random() * 100,
      size: 14 + Math.random() * 18
    }));
  }, []);

  return (
    <div className="relative flex flex-col items-center justify-center w-full">
      {/* Small Regenerate Button in Top Right */}
      <div className="absolute top-0 right-0 lg:-mr-8 -mt-8 z-40">
        <button 
          onClick={(e) => { e.stopPropagation(); onRegenerate(); }}
          disabled={isGenerating}
          title="Generate new look"
          className="w-10 h-10 rounded-full bg-pink-500/10 hover:bg-pink-500/30 border border-pink-500/30 text-pink-400 flex items-center justify-center transition-all hover:scale-110 active:scale-90 backdrop-blur-md disabled:opacity-30 group"
        >
          <i className={`fa-solid ${isGenerating ? 'fa-spinner animate-spin' : 'fa-wand-magic-sparkles group-hover:rotate-12'} text-sm`}></i>
        </button>
      </div>

      <div className="relative flex items-center justify-center w-80 h-80">
        {/* Background Glow */}
        <div className={`absolute inset-0 rounded-full blur-[100px] transition-all duration-1000 ${
          isActive ? (isSpeaking ? 'bg-pink-500/60 scale-150' : 'bg-pink-400/40 scale-110') : 'bg-pink-900/10'
        }`}></div>
        
        {/* Heart Particles */}
        {isActive && isSpeaking && (
          <div className="absolute inset-0 pointer-events-none z-0 overflow-visible">
            {particles.map((p) => (
              <div
                key={p.id}
                className="absolute left-1/2 top-1/2 text-pink-400/80 animate-particle-float"
                style={{
                  fontSize: `${p.size}px`,
                  animationDelay: `${p.delay}s`,
                  animationDuration: `${p.duration}s`,
                  '--angle': `${p.angle}deg`,
                  '--dist': `${p.distance}px`
                } as React.CSSProperties}
              >
                <i className="fa-solid fa-heart drop-shadow-[0_0_10px_rgba(244,114,182,0.8)]"></i>
              </div>
            ))}
          </div>
        )}

        {/* Main Avatar Circle */}
        <div className={`relative z-10 w-72 h-72 rounded-full border-[6px] overflow-hidden transition-all duration-1000 shadow-[0_0_80px_rgba(236,72,153,0.4)] bg-[#0a0a12] ${
          isActive 
            ? 'border-pink-400 shadow-[0_0_50px_rgba(236,72,153,0.7)] animate-gentle-float' 
            : 'border-pink-200/20'
        }`}>
          {isGenerating ? (
            <div className="absolute inset-0 flex flex-col items-center justify-center bg-black/60 z-20 backdrop-blur-sm">
              <div className="w-12 h-12 border-4 border-pink-500/20 border-t-pink-500 rounded-full animate-spin mb-4 shadow-[0_0_20px_rgba(236,72,153,0.5)]"></div>
              <span className="text-[10px] font-bold text-pink-400 tracking-[0.3em] animate-pulse uppercase">Drawing...</span>
            </div>
          ) : imageData ? (
            <img 
              src={imageData} 
              alt="Yuki AI"
              className={`w-full h-full object-cover object-top transition-all duration-[3000ms] ${isSpeaking ? 'scale-110 brightness-110' : 'scale-100'}`}
            />
          ) : (
            <div className="absolute inset-0 flex items-center justify-center">
               <i className="fa-solid fa-sparkles text-pink-500/10 text-6xl animate-pulse"></i>
            </div>
          )}
          
          <div className="absolute inset-0 bg-gradient-to-t from-pink-900/10 to-transparent mix-blend-overlay pointer-events-none"></div>

          {isSpeaking && (
            <div className="absolute inset-0 rounded-full border-[10px] border-pink-300/20 animate-avatar-pulse"></div>
          )}
        </div>

        {/* Audio Visualizer Overlay */}
        {isSpeaking && (
          <div className="absolute bottom-10 left-1/2 -translate-x-1/2 flex items-end gap-1.5 h-12 z-30">
            {[0.7, 1.4, 0.9, 1.8, 1.1, 1.5, 0.7].map((val, i) => (
              <div 
                key={i} 
                className="w-1.5 bg-white/90 rounded-full shadow-[0_0_15px_white]"
                style={{
                  height: '100%',
                  animation: `sound-pulse ${0.2 + i * 0.1}s ease-in-out infinite alternate`,
                  transform: `scaleY(${val})`
                }}
              ></div>
            ))}
          </div>
        )}
      </div>

      <style>{`
        @keyframes particle-float {
          0% { transform: translate(-50%, -50%) scale(0); opacity: 0; }
          20% { opacity: 1; transform: translate(-50%, -50%) scale(1); }
          100% { 
            transform: translate(
              calc(-50% + cos(var(--angle)) * var(--dist)), 
              calc(-50% + sin(var(--angle)) * var(--dist))
            ) scale(0.3); 
            opacity: 0; 
          }
        }
        .animate-particle-float { animation: particle-float linear infinite; }
        @keyframes gentle-float {
          0%, 100% { transform: translateY(0px); }
          50% { transform: translateY(-15px); }
        }
        .animate-gentle-float { animation: gentle-float 4s ease-in-out infinite; }
        @keyframes avatar-pulse {
          0% { transform: scale(1); opacity: 0.8; }
          100% { transform: scale(1.4); opacity: 0; }
        }
        .animate-avatar-pulse { animation: avatar-pulse 1.2s ease-out infinite; }
        @keyframes sound-pulse {
          from { transform: scaleY(0.1); }
          to { transform: scaleY(1.3); }
        }
      `}</style>
    </div>
  );
};

export default Avatar;
